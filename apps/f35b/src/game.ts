import type { Caption } from "@usaf/sim-core";
import {
  createFleetBattlefield, createFlightPlan, createSortie, editFlightPlan, gameConfig, legacyPosition, sectorPoint, stepFleet, updateRecovery,
} from "@usaf/tactical";
import type { AircraftState, GameAction, MissionSession, RouteState, Sortie, Vector2 } from "@usaf/tactical";

export const baseIds = ["rear", "east", "west"] as const;
export type BaseId = typeof baseIds[number];
export type ForwardId = Exclude<BaseId, "rear">;
export const maxWindows = 6;
const windowLength = 720;
const serviceTime = 24;
const closureThreshold = 3;

export interface BaseSite {
  title: Caption;
  point: Vector2;
  capacity: number;
}

export const sites: Record<BaseId, BaseSite> = {
  rear: { title: ["后方主基地", "Main base"], point: sectorPoint(14, 70), capacity: 4 },
  east: { title: ["东部前进基地", "East forward base"], point: sectorPoint(74, 74), capacity: 2 },
  west: { title: ["西部前进基地", "West forward base"], point: sectorPoint(39, 25), capacity: 2 },
};

interface Base {
  active: boolean;
  linked: boolean;
  stock: number;
  bays: number;
  activity: number;
}

interface Objective {
  id: string;
  title: Caption;
  point: Vector2;
  strength: number;
  area: ForwardId;
}

export type MissionId = "east-open" | "west-open" | "east-link" | "west-link" | "east-survey" | "west-service" | "reserve" | "final" | "redeploy";
type Reward =
  | { kind: "open" | "link" | "survey" | "service"; base: ForwardId }
  | { kind: "reserve" | "final" | "none" };

interface Mission {
  id: MissionId;
  title: Caption;
  brief: Caption;
  benefit: Caption;
  reward: Reward;
  objectives: readonly Objective[];
}

const objective = (id: string, title: Caption, x: number, y: number, strength: number, area: ForwardId): Objective =>
  ({ id, title, point: sectorPoint(x, y), strength, area });

export const missions: readonly Mission[] = [
  {
    id: "east-open", title: ["东区启用", "Open east base"],
    brief: ["核实东区接管点，开放靠近东部任务区的回收基地。", "Verify the eastern handover site to open recovery near the east sector."],
    benefit: ["东基地启用，配发 2 包保障", "Open East with 2 service packs"],
    reward: { kind: "open", base: "east" },
    objectives: [objective("E1", ["东区接管点", "East handover site"], 62, 61, 1, "east")],
  },
  {
    id: "west-open", title: ["西区启用", "Open west base"],
    brief: ["核实西区接管点，建立独立的西部回收选择。", "Verify the western handover site to establish a second recovery option."],
    benefit: ["西基地启用，配发 2 包保障", "Open West with 2 service packs"],
    reward: { kind: "open", base: "west" },
    objectives: [objective("W1", ["西区接管点", "West handover site"], 47, 37, 1, "west")],
  },
  {
    id: "east-link", title: ["东线保障", "East supply link"],
    brief: ["恢复东区保障节点。之后可从后方预拨当地库存。", "Restore the east logistics node to dispatch supplies from the main base."],
    benefit: ["开通后方 → 东基地补给线", "Connect main base → East"],
    reward: { kind: "link", base: "east" },
    objectives: [objective("E2", ["东线保障节点", "East logistics node"], 85, 55, 2, "east")],
  },
  {
    id: "west-link", title: ["西线保障", "West supply link"],
    brief: ["恢复西区保障节点。之后可从后方预拨当地库存。", "Restore the west logistics node to dispatch supplies from the main base."],
    benefit: ["开通后方 → 西基地补给线", "Connect main base → West"],
    reward: { kind: "link", base: "west" },
    objectives: [objective("W2", ["西线保障节点", "West logistics node"], 56, 21, 2, "west")],
  },
  {
    id: "east-survey", title: ["东区侦察", "Survey east sector"],
    brief: ["派机核实东区异常点并回收，更新东区报告。", "Survey the eastern anomaly and recover the aircraft with its report."],
    benefit: ["核实东区态势，活动报告另有有效期", "Verify East, with time-limited activity reports"],
    reward: { kind: "survey", base: "east" },
    objectives: [objective("E3", ["东区观测点", "East survey point"], 86, 23, 1, "east")],
  },
  {
    id: "west-service", title: ["西区整备扩建", "Expand west service"],
    brief: ["完成西区设施行动，为当地增加整备能力。", "Complete the west facility operation to expand local service capacity."],
    benefit: ["西基地额外获得 1 个整备席位", "Add 1 service bay at West"],
    reward: { kind: "service", base: "west" },
    objectives: [objective("W3", ["西区设施", "West facility"], 67, 28, 1, "west")],
  },
  {
    id: "reserve", title: ["保障补充", "Reserve supplies"],
    brief: ["核实后方备用节点，恢复一批可调拨物资。", "Verify the reserve node to unlock supplies at the main base."],
    benefit: ["后方主基地获得 3 包保障", "Add 3 service packs at the main base"],
    reward: { kind: "reserve" },
    objectives: [objective("R1", ["保障储备点", "Supply cache"], 35, 64, 1, "west")],
  },
  {
    id: "final", title: ["终局行动", "Final operation"],
    brief: ["至少开通一条前进保障线。完成东西两区目标后回收机群。", "Establish at least one forward supply link. Complete both sectors and recover the fleet."],
    benefit: ["完成本次行动序列", "Complete the campaign"],
    reward: { kind: "final" },
    objectives: [
      objective("F1", ["西区中继", "West relay"], 56, 30, 2, "west"),
      objective("F2", ["东区节点", "East node"], 87, 44, 2, "east"),
      objective("F3", ["南区设施", "South facility"], 62, 83, 1, "east"),
    ],
  },
  {
    id: "redeploy", title: ["部署调整", "Redeploy"],
    brief: ["使用一个行动时段转移驻机或接收预拨物资。", "Spend one window to move aircraft or receive scheduled supplies."],
    benefit: ["保留已完成的驻机转移和补给", "Keep redeployment and delivered supplies"],
    reward: { kind: "none" },
    objectives: [],
  },
];

type Phase = "ready" | "outbound" | "returning" | "waiting" | "servicing" | "lost";

export interface Flight {
  sortie: Sortie;
  origin: BaseId;
  recovery: BaseId;
  fallback?: BaseId;
  objective?: string;
}

export interface Airframe {
  id: string;
  phase: Phase;
  base: BaseId;
  flight?: Flight;
  parked?: AircraftState;
  lastRoute?: RouteState;
  sorties: number;
  remaining: number;
  queuedAt: number;
}

export interface Action {
  mission: MissionId;
  tick: number;
  ending: boolean;
  battlefield: MissionSession;
  returned: number;
  launches: Record<BaseId, number>;
  restricted: BaseId[];
}

export interface DeploymentDraft {
  target: string;
  recovery?: BaseId;
  route?: RouteState;
}

interface Deployment {
  mission: MissionId;
  aircraftId: string;
  drafts: Partial<Record<string, DeploymentDraft>>;
}

export interface State {
  seed: string;
  used: number;
  bases: Record<BaseId, Base>;
  frames: Airframe[];
  completed: MissionId[];
  integrity: Partial<Record<MissionId, Record<string, number>>>;
  deliveries: Record<ForwardId, number>;
  reports: Partial<Record<ForwardId, number>>;
  action: Action | null;
  deployment?: Deployment;
  result: { mission: MissionId; success: boolean; returned: number; snapshot?: Action; dismissed?: boolean } | null;
  log: Caption[];
}

export function freshCampaign(seed = "CROSSWIND"): State {
  return {
    seed,
    used: 0,
    bases: {
      rear: { active: true, linked: false, stock: 7, bays: 2, activity: 0 },
      east: { active: false, linked: false, stock: 0, bays: 1, activity: 0 },
      west: { active: false, linked: false, stock: 0, bays: 1, activity: 0 },
    },
    frames: ["B-01", "B-02", "B-03", "B-04"].map((id) => ({
      id, phase: "ready", base: "rear", sorties: 0, remaining: 0, queuedAt: 0,
    })),
    completed: [],
    integrity: {},
    deliveries: { east: 0, west: 0 },
    reports: {},
    action: null,
    result: null,
    log: [],
  };
}

export function missionFor(id: MissionId): Mission {
  return missions.find((mission) => mission.id === id)!;
}

export function campaignStatus(state: State): "won" | "lost" | "running" {
  if (state.completed.includes("final")) return "won";
  const wipedOut = state.frames.every((frame) => frame.phase === "lost");
  return wipedOut || (!state.action && state.used >= maxWindows) ? "lost" : "running";
}

export function available(state: State, id: MissionId): boolean {
  if (state.action || campaignStatus(state) !== "running" || state.completed.includes(id)) return false;
  if (id === "east-link" || id === "east-survey") return state.bases.east.active;
  if (id === "west-link" || id === "west-service") return state.bases.west.active;
  if (id === "final") return state.bases.east.linked || state.bases.west.linked;
  if (id === "redeploy") return state.bases.east.active || state.bases.west.active;
  return true;
}

export function healthOf(state: State, mission: MissionId, objective: Objective): number {
  return state.integrity[mission]?.[objective.id] ?? objective.strength;
}

function report(state: State, caption: Caption): State {
  return { ...state, log: [caption, ...state.log].slice(0, 6) };
}

function clearObjectives(state: State, mission: Mission): boolean {
  return mission.objectives.every((spec) => healthOf(state, mission.id, spec) <= 0);
}

export function battlefieldFor(seed: string, id: MissionId) {
  return createFleetBattlefield([seed, "B", id].join(":"));
}

export function objectiveView(state: State, mission: MissionId) {
  return missionFor(mission).objectives.map((spec) => ({
    ...spec, position: spec.point, attackRadius: gameConfig.mission.attackRadius, destroyed: healthOf(state, mission, spec) <= 0,
  }));
}

function deploymentFor(state: State, id: MissionId): Deployment {
  if (state.deployment?.mission === id) return state.deployment;
  const aircraft = state.frames.find((frame) => frame.phase === "ready") ?? state.frames[0];
  return { mission: id, aircraftId: aircraft.id, drafts: {} };
}

export function prepare(state: State, id: MissionId): State {
  if (!available(state, id)) return state;
  return { ...state, deployment: deploymentFor(state, id), result: null };
}

export function updateDraft(state: State, id: string, draft: DeploymentDraft): State {
  const { deployment } = state;
  if (!deployment || state.action?.ending || !state.frames.some((frame) => frame.id === id && frame.phase === "ready")) return state;
  return { ...state, deployment: { ...deployment, drafts: { ...deployment.drafts, [id]: draft } } };
}

export function start(state: State, id: MissionId): State {
  if (!available(state, id)) return state;
  return report({
    ...state,
    used: state.used + 1,
    deployment: deploymentFor(state, id),
    result: null,
    action: {
      mission: id, tick: 0, ending: false, returned: 0,
      battlefield: battlefieldFor(state.seed, id),
      launches: { rear: 0, east: 0, west: 0 },
      restricted: baseIds.filter((site) => site !== "rear" && state.bases[site].activity >= closureThreshold),
    },
  }, ["行动时段已启用", "Operation window opened"]);
}

export function capacityUsed(state: State, base: BaseId, ignoredFrame?: string): number {
  return state.frames.filter((frame) => {
    if (frame.id === ignoredFrame || frame.phase === "lost") return false;
    if (frame.flight) return frame.flight.recovery === base || frame.flight.fallback === base;
    return frame.base === base;
  }).length;
}

function pendingActivation(state: State, base: BaseId): boolean {
  if (!state.action || state.action.ending) return false;
  const { reward } = missionFor(state.action.mission);
  return reward.kind === "open" && reward.base === base;
}

export function recoveryAvailable(state: State, frame: Airframe, base: BaseId): boolean {
  if (!state.bases[base].active && !pendingActivation(state, base)) return false;
  return capacityUsed(state, base, frame.id) < sites[base].capacity;
}

function applyFlight(state: State, id: string, patch: Partial<Airframe>): State {
  return { ...state, frames: state.frames.map((frame) => frame.id === id ? { ...frame, ...patch } : frame) };
}

export function dispatch(state: State, id: string, objectiveId: string, recovery: BaseId, route?: RouteState): State {
  const action = state.action;
  const frame = state.frames.find((item) => item.id === id);
  if (!action || action.ending || !frame || frame.phase !== "ready" || !recoveryAvailable(state, frame, recovery)) return state;
  const mission = missionFor(action.mission);
  const target = mission.objectives.find((spec) => spec.id === objectiveId);
  const needsVerification = mission.objectives.length > 0 && clearObjectives(state, mission) && action.returned === 0;
  if (objectiveId && (!target || (healthOf(state, action.mission, target) <= 0 && !needsVerification))) return state;
  if (!target && (recovery === frame.base || !state.bases[recovery].active)) return state;

  const flight: Flight = {
    sortie: createSortie(route ?? createFlightPlan(sites[frame.base].point, target?.point, sites[recovery].point)),
    origin: frame.base,
    recovery,
    fallback: state.bases[recovery].active ? undefined : frame.base,
    objective: target?.id,
  };
  const next = applyFlight(state, id, {
    phase: target ? "outbound" : "returning",
    flight,
    parked: undefined,
    sorties: frame.sorties + 1,
  });
  const deployment = next.deployment;
  const drafts = { ...deployment?.drafts };
  delete drafts[id];
  return report({
    ...next,
    deployment: deployment && { ...deployment, drafts },
    action: { ...action, launches: { ...action.launches, [frame.base]: action.launches[frame.base] + 1 } },
  }, [id + " 已离场 → " + (target?.id ?? sites[recovery].title[0]), id + " departed → " + (target?.id ?? sites[recovery].title[1])]);
}

function returning(flight: Flight, recovery: BaseId = flight.recovery): Flight {
  return {
    ...flight, objective: undefined, recovery,
    sortie: updateRecovery(flight.sortie, sites[recovery].point, true),
  };
}

export function reassignRecovery(state: State, id: string, recovery: BaseId): State {
  const frame = state.frames.find((item) => item.id === id);
  if (!frame?.flight || !state.bases[recovery].active || !recoveryAvailable(state, frame, recovery)) return state;
  const flight = frame.flight;
  return applyFlight(state, id, {
    flight: {
      ...flight, recovery, fallback: undefined,
      sortie: updateRecovery(flight.sortie, sites[recovery].point),
    },
  });
}

export function editAirborneRoute(state: State, id: string, action: GameAction): State {
  const flight = state.frames.find((frame) => frame.id === id)?.flight;
  if (!flight || state.action?.ending) return state;
  const route = editFlightPlan(flight.sortie.route, action, true);
  return route === flight.sortie.route ? state : applyFlight(state, id, { flight: { ...flight, sortie: { ...flight.sortie, route } } });
}

function requestReturn(state: State): State {
  const action = state.action;
  if (!action || action.ending) return state;
  const frames = state.frames.map((frame): Airframe => {
    if (frame.phase !== "outbound" || !frame.flight) return frame;
    const flight = frame.flight;
    const recovery = state.bases[flight.recovery].active ? flight.recovery : flight.fallback ?? flight.origin;
    return { ...frame, phase: "returning", flight: returning(flight, recovery) };
  });
  return report({ ...state, action: { ...action, ending: true }, frames },
    ["行动窗口关闭，等待在空飞机回收", "Window closed. Recovering airborne aircraft."]);
}

export const endAction = requestReturn;

export function scheduleDelivery(state: State, target: ForwardId): State {
  if (state.action || campaignStatus(state) !== "running" || !state.bases[target].linked ||
    state.deliveries[target] >= 2 || state.bases.rear.stock <= 0) return state;
  return report({
    ...state,
    bases: { ...state.bases, rear: { ...state.bases.rear, stock: state.bases.rear.stock - 1 } },
    deliveries: { ...state.deliveries, [target]: state.deliveries[target] + 1 },
  }, ["保障包已预拨，行动后到货", "Service pack scheduled for delivery after the next operation"]);
}

function activateBase(state: State, id: ForwardId): State {
  if (state.bases[id].active) return state;
  const next = { ...state, bases: { ...state.bases, [id]: { ...state.bases[id], active: true, stock: 2 } } };
  return report(next, [sites[id].title[0] + " 开放回收", sites[id].title[1] + " opened for recovery"]);
}

function recoverFrame(state: State, frame: Airframe, flight: Flight): State {
  if (!state.bases[flight.recovery].active) {
    return applyFlight(state, frame.id, {
      phase: "returning", flight: returning(flight, flight.fallback ?? flight.origin),
    });
  }
  const action = state.action!;
  const next = applyFlight(state, frame.id, { base: flight.recovery, phase: "waiting", flight: undefined, parked: flight.sortie.aircraft, lastRoute: flight.sortie.route, queuedAt: action.tick });
  return report({
    ...next, action: { ...action, returned: action.returned + 1 },
  }, [frame.id + " 已回收至" + sites[flight.recovery].title[0], frame.id + " recovered at " + sites[flight.recovery].title[1]]);
}

function applyReward(state: State, reward: Reward): State {
  if (reward.kind === "open") return activateBase(state, reward.base);
  if (reward.kind === "survey") return { ...state, reports: { ...state.reports, [reward.base]: state.used } };
  if (reward.kind === "link" || reward.kind === "service") {
    const base = state.bases[reward.base];
    const updated = reward.kind === "link" ? { ...base, linked: true } : { ...base, bays: base.bays + 1 };
    return { ...state, bases: { ...state.bases, [reward.base]: updated } };
  }
  if (reward.kind === "reserve") {
    return { ...state, bases: { ...state.bases, rear: { ...state.bases.rear, stock: state.bases.rear.stock + 3 } } };
  }
  return state;
}

function finish(state: State, action: Action): State {
  const mission = missionFor(action.mission);
  const delivered = state.deliveries.east + state.deliveries.west;
  const success = action.mission === "redeploy"
    ? action.returned > 0 || delivered > 0
    : clearObjectives(state, mission) && action.returned > 0 && state.frames.some((frame) => frame.phase !== "lost");

  const rewarded = success ? applyReward(state, mission.reward) : state;
  const bases = { ...rewarded.bases };
  for (const id of ["east", "west"] as const) {
    const base = bases[id];
    const uses = action.launches[id];
    bases[id] = {
      ...base,
      stock: base.stock + state.deliveries[id],
      activity: uses === 0 ? Math.max(0, base.activity - closureThreshold) : Math.min(closureThreshold, base.activity + uses),
    };
  }
  return report({
    ...rewarded,
    bases,
    deliveries: { east: 0, west: 0 },
    completed: success && action.mission !== "redeploy" ? [...rewarded.completed, action.mission] : rewarded.completed,
    action: null,
    deployment: undefined,
    result: { mission: action.mission, success, returned: action.returned, snapshot: action },
  }, delivered
    ? [delivered + " 包保障已到货", delivered + " service packs delivered"]
    : ["行动已结算", "Operation settled"]);
}

function admitService(state: State): State {
  const action = state.action!;
  const frames = [...state.frames];
  const bases = { ...state.bases };
  for (const id of baseIds) {
    if (!bases[id].active || action.restricted.includes(id)) continue;
    const active = frames.filter((frame) => frame.base === id && frame.phase === "servicing").length;
    const slots = Math.min(bases[id].stock, bases[id].bays - active);
    if (slots <= 0) continue;
    const queue = frames.filter((frame) => frame.base === id && frame.phase === "waiting").sort((a, b) => a.queuedAt - b.queuedAt);
    const admitted = queue.slice(0, slots);
    if (!admitted.length) continue;
    bases[id] = { ...bases[id], stock: bases[id].stock - admitted.length };
    for (const frame of admitted) {
      const index = frames.indexOf(frame);
      frames[index] = { ...frame, phase: "servicing", remaining: serviceTime };
    }
  }
  return { ...state, bases, frames };
}

export function tick(state: State, dt = 0.05): State {
  if (!state.action) return state;
  let next: State = { ...state, action: { ...state.action, tick: state.action.tick + dt } };
  if (next.action!.tick >= windowLength) next = requestReturn(next);
  const active = next.action!;
  const mission = missionFor(active.mission);
  const objectives = objectiveView(next, mission.id);
  const battle = stepFleet(active.battlefield, next.frames.flatMap((frame) => !frame.flight ? [] : [{
    id: frame.id,
    sortie: frame.flight.sortie,
    target: objectives.find((objective) => objective.id === frame.flight?.objective),
  }]), dt);
  next = { ...next, action: { ...active, battlefield: battle.field } };

  for (const { id, hit, lost, recovered, sortie } of battle.sorties) {
    const frame = next.frames.find((item) => item.id === id)!;
    const flight = { ...frame.flight!, sortie };
    const target = objectives.find((objective) => objective.id === flight.objective);
    if (hit && target) {
      const health = Math.max(0, healthOf(next, mission.id, target) - 1);
      next = report({
        ...next,
        integrity: { ...next.integrity, [mission.id]: { ...next.integrity[mission.id], [target.id]: health } },
      }, [target.id + " 剩余进度 " + health, target.id + " remaining " + health]);
      if (mission.reward.kind === "open" && clearObjectives(next, mission)) next = activateBase(next, mission.reward.base);
    }
    if (lost) {
      next = report(applyFlight(next, id, { phase: "lost", flight: undefined, parked: sortie.aircraft, lastRoute: sortie.route }), [id + " 损失", id + " lost"]);
    } else if (recovered) {
      next = recoverFrame(next, frame, flight);
    } else {
      next = applyFlight(next, id, { flight, phase: sortie.fired ? "returning" : frame.phase });
    }
  }

  next = { ...next, frames: next.frames.map((frame): Airframe => {
    if (frame.phase !== "servicing" || active.restricted.includes(frame.base)) return frame;
    const remaining = Math.max(0, frame.remaining - dt);
    return { ...frame, remaining, phase: remaining <= 0 ? "ready" : "servicing", parked: remaining <= 0 ? undefined : frame.parked };
  }) };
  const action = next.action!;
  const airborne = next.frames.some((frame) => frame.flight);
  const recoveredAndClear = action.mission !== "redeploy" && action.returned > 0 && clearObjectives(next, mission);
  if (!airborne && (action.ending || recoveredAndClear || next.frames.every((frame) => frame.phase === "lost"))) {
    return finish(next, action);
  }
  return action.ending ? next : admitService(next);
}

export function secondsLeft(action: Action): number {
  return Math.max(0, windowLength - action.tick);
}

type LegacyFlight = Omit<Flight, "sortie"> & { leg: Parameters<typeof legacyPosition>[0] };

export function restoreCampaign(value: unknown, version: number): State | undefined {
  if (!value || typeof value !== "object") return undefined;
  const state = value as State;
  if (typeof state.seed !== "string" || !Array.isArray(state.frames) || !state.frames.length || !Array.isArray(state.completed) ||
    !Array.isArray(state.log) || !state.bases || !baseIds.every((id) => Boolean(state.bases[id])) ||
    !state.integrity || !state.reports || !state.deliveries) return undefined;
  const action = state.action;
  if (action && !missions.some((mission) => mission.id === action.mission)) return undefined;
  const savedDeployment = state.deployment;
  const deployment = savedDeployment?.drafts && missions.some((mission) => mission.id === savedDeployment.mission) &&
    state.frames.some((frame) => frame.id === savedDeployment.aircraftId) ? savedDeployment : undefined;
  const restored = { ...state, deployment };
  if (!action) return { ...restored, action: null };
  if (version === 2 && action.battlefield) return { ...restored, deployment: deploymentFor(restored, action.mission) };
  if (version !== 1) return undefined;
  // 保留战果、据点库存和回收预约，旧航段进度转换为共享地图的当前位置。
  return { ...restored,
    deployment: deploymentFor(restored, action.mission),
    action: { ...action, tick: Math.max(0, action.tick) * 20, battlefield: battlefieldFor(state.seed, action.mission) },
    frames: state.frames.map((frame) => {
      const flight = frame.flight as unknown as LegacyFlight | undefined;
      if (!flight?.leg) return { ...frame, remaining: frame.remaining * 8, queuedAt: frame.queuedAt * 20, flight: undefined };
      const { leg, ...order } = flight;
      const target = frame.phase === "outbound" ? missionFor(action.mission).objectives.find(({ id }) => id === order.objective)?.point : undefined;
      return { ...frame, flight: {
        ...order,
        sortie: {
          ...createSortie(createFlightPlan(legacyPosition(leg), target, sites[order.recovery].point)),
          elapsedMs: undefined,
          fired: frame.phase === "returning" && Boolean(order.objective),
        },
      } };
    }),
  };
}
