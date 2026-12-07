import { gameConfig } from "../config/gameConfig";
import { advanceBattlefield, advanceFlight } from "./battlefield";
import { advanceEngagement, createEngagementState } from "./engagementSystem";
import { createGameEvent, createMission } from "./factories";
import { distanceBetween } from "./missionRules";
import { clampToWorld, moveWaypoint, removeWaypoint, reorderWaypoint } from "./route";
import type { AircraftState, EngagementState, GameEvent, MissionSession, MissionTarget, RadarState, RouteState, Vector2, Waypoint } from "./types";
import type { GameAction } from "../game/gameReducer";

export interface Sortie {
  aircraft: AircraftState;
  route: RouteState;
  engagement: EngagementState;
  fired: boolean;
  elapsedMs?: number;
}

interface SortieInput {
  id: string;
  sortie: Sortie;
  target?: MissionTarget;
}

export interface SortieUpdate extends SortieInput {
  hit: boolean;
  recovered: boolean;
  lost: boolean;
}

export const sectorPoint = (x: number, y: number): Vector2 => ({
  x: x * gameConfig.world.width / 100,
  y: y * gameConfig.world.height / 100,
});

export function createFleetBattlefield(seed: string): MissionSession {
  const field = createMission(seed);
  // 机队反复飞越同一区域；首版按较低扫描强度校准连续出动的容错。
  return { ...field, radarScanRateModifier: 0.7 };
}

export function createFlightPlan(origin: Vector2, objective: Vector2 | undefined, recovery: Vector2): RouteState {
  const start: Waypoint = { id: "insertion", kind: "INSERTION", status: "LOCKED", position: { ...origin } };
  const end: Waypoint = { id: "recovery", kind: "RECOVERY", status: "LOCKED", position: { ...recovery } };
  const waypoints: Waypoint[] = objective
    ? [start, { id: "objective", kind: "NAVIGATION", status: "PENDING", position: { ...objective } }, end]
    : [start, end];
  return { activeWaypointIndex: 1, waypoints };
}

export function createSortie(route: RouteState, position = route.waypoints[0].position): Sortie {
  return {
    aircraft: {
      position: { ...position }, headingDegrees: 0, speed: gameConfig.aircraft.speed,
      fuelRemaining: gameConfig.aircraft.fuelCapacityDistance, fuelCapacity: gameConfig.aircraft.fuelCapacityDistance,
    },
    route,
    engagement: createEngagementState(),
    fired: false,
    elapsedMs: 0,
  };
}

export function updateRecovery(sortie: Sortie, position: Vector2, recall = false): Sortie {
  const lastIndex = sortie.route.waypoints.length - 1;
  if (recall || sortie.route.activeWaypointIndex >= lastIndex) {
    return { ...sortie, route: createFlightPlan(sortie.aircraft.position, undefined, position) };
  }
  return {
    ...sortie,
    route: {
      ...sortie.route,
      waypoints: sortie.route.waypoints.map((waypoint) =>
        waypoint.kind === "RECOVERY" ? { ...waypoint, position } : waypoint,
      ),
    },
  };
}

export function editFlightPlan(route: RouteState, action: GameAction, running: boolean): RouteState {
  const mode = running ? "RUNNING" : "PLANNING";
  switch (action.type) {
    case "ADD_WAYPOINT": {
      const endIndex = route.waypoints.length - 1;
      if (running && route.activeWaypointIndex >= endIndex) return route;
      let id = route.waypoints.length;
      while (route.waypoints.some((point) => point.id === "nav-" + id)) id += 1;
      const waypoint: Waypoint = {
        id: "nav-" + id, kind: "NAVIGATION", status: "PENDING", position: clampToWorld(action.position),
      };
      return { ...route, waypoints: [...route.waypoints.slice(0, endIndex), waypoint, route.waypoints[endIndex]] };
    }
    case "MOVE_WAYPOINT": return moveWaypoint(route, action.index, action.position, mode);
    case "REMOVE_WAYPOINT": return removeWaypoint(route, action.index, mode);
    case "REORDER_WAYPOINT": return reorderWaypoint(route, action.fromIndex, action.toIndex, mode);
    default: return route;
  }
}

export function projectIntel(mission: MissionSession, quality: (radar: RadarState) => number): MissionSession["radarIntel"] {
  return mission.radarIntel.map((report, index) => {
    const radar = mission.radars[index]?.id === report.radarId
      ? mission.radars[index] : mission.radars.find(({ id }) => id === report.radarId);
    if (!radar) return report;
    const score = Math.min(100, Math.max(40, quality(radar)));
    if (score === 40) return report;
    const progress = (score - 40) / 60;
    const estimate = report.estimatedPosition;
    if (!estimate && score < 100) return report;
    return {
      ...report,
      level: score === 100 ? "CONFIRMED" : report.level,
      estimatedPosition: estimate ? {
        x: estimate.x + (radar.position.x - estimate.x) * progress,
        y: estimate.y + (radar.position.y - estimate.y) * progress,
      } : radar.position,
      positionErrorRadius: report.positionErrorRadius * (1 - progress),
      estimatedRange: score === 100 ? radar.range : report.estimatedRange,
    };
  });
}

/** 飞机按自己的航线飞行和承受告警，天气、雷达扫描及敌方态势整拍只更新一次。 */
export function stepFleet(field: MissionSession, inputs: readonly SortieInput[], dt: number) {
  const motions = inputs.map((input) => {
    const { aircraft, route } = advanceFlight(input.sortie.aircraft, input.sortie.route, field.weather, dt);
    const target = input.target;
    const hit = Boolean(target && !target.destroyed && !input.sortie.fired &&
      distanceBetween(aircraft.position, target.position) <= target.attackRadius);
    const elapsedMs = input.sortie.elapsedMs;
    return {
      ...input,
      // 旧版在空存档缺少单机出动时刻，保留未知直到下一轮出动。
      sortie: { ...input.sortie, aircraft, route, elapsedMs: elapsedMs === undefined ? undefined : elapsedMs + dt * 1000 },
      hit,
    };
  });
  const battlefield = advanceBattlefield(
    field, motions.map(({ id, sortie }) => ({ aircraft: sortie.aircraft, aircraftId: id })),
    motions.filter((motion) => motion.hit).length, dt,
  );
  const events: GameEvent[] = [];
  const event = (type: GameEvent["type"], aircraftId: string, data = {}) => {
    events.push(createGameEvent(battlefield.mission, type, data, aircraftId));
  };
  const sorties = motions.map((motion): SortieUpdate => {
    const { id, sortie, hit, target } = motion;
    const evidence = battlefield.contacts.filter(({ aircraftId }) => aircraftId === id);
    const engagement = advanceEngagement(sortie.engagement, evidence, dt, field.commanderCoordinationModifier);
    const atRecovery = Boolean(sortie.route.waypoints.at(-1)?.kind === "RECOVERY" &&
      sortie.route.activeWaypointIndex === sortie.route.waypoints.length);
    const exhausted = sortie.aircraft.fuelRemaining <= 0 && !atRecovery;
    if (hit) event("ATTACK", id, { targetId: target?.id });
    if (engagement.state.stage !== sortie.engagement.stage) event("THREAT_STAGE_CHANGED", id, { to: engagement.state.stage });
    if (engagement.missileLaunched) event("MISSILE_LAUNCHED", id);
    if (engagement.missileDefeated) event("MISSILE_DEFEATED", id);
    if (engagement.aircraftHit) event("AIRCRAFT_DESTROYED", id);
    if (exhausted) event("FUEL_EXHAUSTED", id);
    return {
      ...motion, recovered: atRecovery && !engagement.aircraftHit, lost: exhausted || engagement.aircraftHit,
      sortie: { ...sortie, fired: sortie.fired || hit, engagement: engagement.state },
    };
  });
  return {
    field: { ...battlefield.mission, events: events.length ? [...field.events, ...events].slice(-200) : field.events },
    sorties,
  };
}

export function legacyPosition(leg: { from: Vector2; to: Vector2; elapsed: number; duration: number }): Vector2 {
  const progress = Math.max(0, Math.min(1, leg.elapsed / Math.max(1, leg.duration)));
  return sectorPoint(leg.from.x + (leg.to.x - leg.from.x) * progress, leg.from.y + (leg.to.y - leg.from.y) * progress);
}
