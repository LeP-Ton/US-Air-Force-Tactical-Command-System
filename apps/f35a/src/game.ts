import type { Caption } from "@usaf/sim-core";
import {
  createFleetBattlefield, createFlightPlan, createSortie, editFlightPlan, gameConfig, legacyPosition, sectorPoint, stepFleet, updateRecovery,
} from "@usaf/tactical";
import type { AircraftState, GameAction, MissionSession, RouteState, Sortie, Vector2 } from "@usaf/tactical";

export const home = sectorPoint(15, 73);
export const frameIds = ["A-01", "A-02", "A-03", "A-04"] as const;
export type FrameId = typeof frameIds[number];
const serviceTime = 20;

interface Objective {
  id: string;
  title: Caption;
  point: Vector2;
  integrity: number;
}

export type MissionId = "survey" | "fusion" | "service" | "final";

export interface Mission {
  id: MissionId;
  title: Caption;
  brief: Caption;
  reward: Caption;
  objectives: readonly Objective[];
}

const objective = (id: string, title: Caption, x: number, y: number, integrity: number): Objective =>
  ({ id, title, point: sectorPoint(x, y), integrity });

export const missions: readonly Mission[] = [
  {
    id: "survey",
    title: ["信号调查", "Signal survey"],
    brief: ["核实绿区的两处设施。首批报告可改善后续研判。", "Verify two facilities in Sector Green to improve subsequent reports."],
    reward: ["情报准确度 +30%", "Intel quality +30%"],
    objectives: [
      objective("S1", ["松林信号站", "Pine signal station"], 53, 32, 2),
      objective("S2", ["绿区中继", "Green relay"], 76, 64, 2),
    ],
  },
  {
    id: "fusion",
    title: ["全域核实", "Picture verification"],
    brief: ["完善边区报告。已完成的信号调查提供前置研判。", "Complete the border picture using the initial survey."],
    reward: ["情报准确度 +30%，达到 100% 时自动开启全景", "Intel quality +30%. At 100%, the full view opens automatically."],
    objectives: [
      objective("V1", ["边区信号站", "Boundary signal station"], 58, 27, 2),
      objective("V2", ["北岸数据站", "North data site"], 82, 50, 2),
    ],
  },
  {
    id: "service",
    title: ["整备支援", "Service support"],
    brief: ["完成保障区行动，为主基地腾出额外整备席位。", "Complete the support operation to expand service capacity at home."],
    reward: ["主基地整备席位 +1", "Home service bay +1"],
    objectives: [
      objective("L1", ["北区保障点", "North support site"], 46, 42, 2),
      objective("L2", ["东区保障点", "East support site"], 71, 68, 2),
    ],
  },
  {
    id: "final",
    title: ["终局行动", "Final operation"],
    brief: ["分配多个目标并轮换出动，最后回收所有幸存升空飞机。", "Assign multiple objectives, rotate sorties, and recover every surviving aircraft."],
    reward: ["完成本次行动序列", "Complete the campaign"],
    objectives: [
      objective("F1", ["北区核心", "North complex"], 57, 25, 3),
      objective("F2", ["东部节点", "East node"], 81, 42, 2),
      objective("F3", ["南部节点", "South node"], 65, 77, 2),
    ],
  },
];

type Phase = "ready" | "outbound" | "returning" | "waiting" | "servicing" | "lost";
export interface Order {
  target: string;
  repeat: boolean;
}

export interface Frame {
  id: FrameId;
  phase: Phase;
  order: Order;
  flight?: Sortie;
  parked?: AircraftState;
  lastRoute?: RouteState;
  plan?: { objectiveId: string; route: RouteState };
  target?: string;
  remaining: number;
  queuedAt: number;
  sorties: number;
}

export interface Operation {
  mission: MissionId;
  tick: number;
  frames: Frame[];
  integrity: Record<string, number>;
  recoveries: number;
  status: "planning" | "running" | "recalling";
  battlefield: MissionSession;
  log: Caption[];
}

export interface State {
  completed: MissionId[];
  quality: number;
  fullView: boolean;
  bays: number;
  seed: string;
  operation: Operation | null;
  result: { mission: MissionId; success: boolean; recoveries: number; losses: number; snapshot?: Operation; dismissed?: boolean } | null;
}

export function freshCampaign(seed = "LIGHTNING"): State {
  return { completed: [], quality: 40, fullView: false, bays: 1, seed, operation: null, result: null };
}

export function missionFor(id: MissionId): Mission {
  return missions.find((mission) => mission.id === id)!;
}

export function available(state: State, id: MissionId): boolean {
  if (state.completed.includes("final") || state.completed.includes(id)) return false;
  if (id === "fusion") return state.completed.includes("survey");
  if (id === "final") return state.completed.length > 0;
  return true;
}

function battlefieldFor(seed: string, id: MissionId) {
  const field = createFleetBattlefield([seed, "A", id].join(":"));
  return id === "survey" ? { ...field, radarScanRateModifier: 0.55 } : field;
}

export function prepare(state: State, id: MissionId, assigned: readonly FrameId[] = ["A-01", "A-02"]): State {
  if (state.operation || !available(state, id)) return state;
  const mission = missionFor(id);
  return {
    ...state,
    result: null,
    operation: {
      mission: id,
      status: "planning",
      battlefield: battlefieldFor(state.seed, id),
      tick: 0,
      frames: frameIds.map((frameId): Frame => ({
        id: frameId,
        phase: "ready",
        order: { target: "", repeat: assigned.includes(frameId) },
        sorties: 0,
        remaining: 0,
        queuedAt: 0,
      })),
      integrity: Object.fromEntries(mission.objectives.map((spec) => [spec.id, spec.integrity])),
      recoveries: 0,
      log: [],
    },
  };
}

export function start(state: State, id: MissionId, assigned?: readonly FrameId[]): State {
  if (state.operation && (state.operation.status !== "planning" || state.operation.mission !== id)) return state;
  const planned = state.operation ? state : prepare(state, id, assigned);
  const op = planned.operation;
  if (!op || !op.frames.some((frame) => frame.order.repeat)) return planned;
  return { ...planned, operation: { ...op, status: "running", log: [["出动计划已接收", "Sortie plan received"]] } };
}

export function updateOrder(state: State, id: FrameId, changes: Partial<Order>): State {
  const current = state.operation;
  if (!current || current.status === "recalling") return state;
  const frames = current.frames.map((frame) => {
    if (frame.id !== id || frame.phase === "lost") return frame;
    return { ...frame, order: { ...frame.order, ...changes }, plan: changes.target === undefined ? frame.plan : undefined };
  });
  return { ...state, operation: { ...current, frames } };
}

export function objectiveView(op: Operation) {
  return missionFor(op.mission).objectives.map((spec) => ({
    ...spec, position: spec.point, attackRadius: gameConfig.mission.attackRadius, destroyed: op.integrity[spec.id] <= 0,
  }));
}

export function planFor(op: Operation, frame: Frame, objective = selectedObjective(op, frame)) {
  if (frame.flight) return frame.flight.route;
  if (objective && frame.plan?.objectiveId === objective.id) return frame.plan.route;
  return createFlightPlan(home, objective?.point, home);
}

export function editRoute(state: State, frameId: FrameId, action: GameAction): State {
  const op = state.operation;
  const frame = op?.frames.find(({ id }) => id === frameId);
  if (!op || !frame || op.status === "recalling" || frame.phase === "lost") return state;
  const route = planFor(op, frame);
  const edited = action.type === "RESET" && !frame.flight
    ? createFlightPlan(home, selectedObjective(op, frame)?.point, home)
    : editFlightPlan(route, action, Boolean(frame.flight));
  if (route === edited) return state;
  const objective = selectedObjective(op, frame);
  if (!frame.flight && !objective) return state;
  const frames = op.frames.map((item) => item.id !== frameId ? item : item.flight
    ? { ...item, flight: { ...item.flight, route: edited } }
    : { ...item, plan: { objectiveId: objective!.id, route: edited } });
  return { ...state, operation: { ...op, frames } };
}

function log(op: Operation, caption: Caption) {
  op.log = [caption, ...op.log].slice(0, 6);
}

export function recall(state: State): State {
  const op = state.operation;
  if (!op || op.status !== "running") return state;
  const next: Operation = {
    ...op,
    status: "recalling",
    frames: op.frames.map((frame) => frame.phase === "outbound" && frame.flight
      ? { ...frame, phase: "returning", flight: updateRecovery(frame.flight, home, true), target: undefined }
      : frame),
  };
  log(next, ["取消后续出动，回收在空机群", "Further sorties cancelled. Recovering airborne aircraft."]);
  return { ...state, operation: next };
}

function clearObjectives(op: Operation): boolean {
  return Object.values(op.integrity).every((integrity) => integrity <= 0);
}

export function selectedObjective(op: Operation, frame: Frame) {
  const remaining = missionFor(op.mission).objectives.filter((target) =>
    op.integrity[target.id] > 0 && (!frame.order.target || frame.order.target === target.id),
  );
  const availableTargets = remaining.map((target) => ({
    target,
    inbound: op.frames.filter((other) => other.phase === "outbound" && other.target === target.id).length,
  })).filter(({ target, inbound }) => inbound < op.integrity[target.id]);
  const planned = availableTargets.find(({ target }) => target.id === frame.plan?.objectiveId);
  if (planned) return planned.target;
  if (op.status === "planning" && !frame.order.target && availableTargets.length) {
    const order = op.frames.filter((item) => item.order.repeat).findIndex(({ id }) => id === frame.id);
    return availableTargets[Math.max(0, order) % availableTargets.length].target;
  }
  return availableTargets.sort((left, right) => left.inbound - right.inbound)[0]?.target;
}

function launch(op: Operation, frame: Frame): Frame {
  const target = selectedObjective(op, frame);
  if (!target) return frame;
  log(op, [frame.id + " 已离场 → " + target.id, frame.id + " airborne → " + target.id]);
  return {
    ...frame,
    phase: "outbound",
    parked: undefined,
    target: target.id,
    flight: createSortie(planFor(op, frame, target)),
    sorties: frame.sorties + 1,
  };
}

function finish(state: State, op: Operation): State {
  const success = clearObjectives(op) && op.recoveries > 0 && op.frames.some((frame) => frame.phase !== "lost");
  const intelligence = success && (op.mission === "survey" || op.mission === "fusion") ? 30 : 0;
  const quality = Math.min(100, state.quality + intelligence);
  return {
    ...state,
    operation: null,
    completed: success ? [...state.completed, op.mission] : state.completed,
    quality,
    fullView: state.fullView || (state.quality < 100 && quality === 100),
    bays: state.bays + (success && op.mission === "service" ? 1 : 0),
    result: {
      mission: op.mission,
      success,
      recoveries: op.recoveries,
      losses: op.frames.filter((frame) => frame.phase === "lost").length,
      snapshot: op,
    },
  };
}

export function tick(state: State, dt = 0.05): State {
  const current = state.operation;
  if (!current || current.status === "planning") return state;
  const op: Operation = { ...current, tick: current.tick + dt, integrity: { ...current.integrity } };
  const targets = objectiveView(op);
  const battle = stepFleet(current.battlefield, current.frames.flatMap((frame) => {
    if (!frame.flight) return [];
    return [{
      id: frame.id,
      sortie: frame.flight,
      target: targets.find((target) => target.id === frame.target),
    }];
  }), dt);
  op.battlefield = battle.field;
  op.frames = current.frames.map((frame): Frame => {
    if (frame.phase === "servicing") {
      return { ...frame, phase: frame.remaining <= dt ? "ready" : "servicing", remaining: Math.max(0, frame.remaining - dt), parked: frame.remaining <= dt ? undefined : frame.parked };
    }
    const update = battle.sorties.find((item) => item.id === frame.id);
    if (!update) return frame;
    if (update.hit && frame.target && op.integrity[frame.target] > 0) {
      op.integrity[frame.target] -= 1;
      log(op, [frame.target + " 剩余耐久 " + op.integrity[frame.target], frame.target + " integrity " + op.integrity[frame.target]]);
    }
    if (update.lost) {
      log(op, [frame.id + " 损失", frame.id + " lost"]);
      return { ...frame, phase: "lost", flight: undefined, parked: update.sortie.aircraft, lastRoute: update.sortie.route, target: undefined };
    }
    if (update.recovered) {
      op.recoveries += 1;
      log(op, [frame.id + " 已返航，进入整备队列", frame.id + " recovered and queued for service"]);
      const missed = frame.target && op.integrity[frame.target] > 0 && !update.sortie.fired;
      return {
        ...frame, phase: "waiting", flight: undefined, parked: update.sortie.aircraft, lastRoute: update.sortie.route, target: undefined, queuedAt: op.tick,
        order: missed ? { ...frame.order, repeat: false } : frame.order,
      };
    }
    return { ...frame, phase: update.sortie.fired ? "returning" : frame.phase, flight: update.sortie };
  });

  if (op.frames.every((frame) => frame.phase === "lost")) return finish(state, op);
  const airborne = op.frames.some((frame) => frame.flight);
  if (clearObjectives(op) || op.status === "recalling") {
    return airborne ? { ...state, operation: op } : finish(state, op);
  }

  const freeBays = state.bays - op.frames.filter((frame) => frame.phase === "servicing").length;
  const queue = op.frames.filter((frame) => frame.phase === "waiting").sort((a, b) => a.queuedAt - b.queuedAt);
  const admitted = new Set(queue.slice(0, Math.max(0, freeBays)).map((frame) => frame.id));
  for (const [index, frame] of op.frames.entries()) {
    if (admitted.has(frame.id)) {
      op.frames[index] = { ...frame, phase: "servicing", remaining: serviceTime };
    } else if (frame.phase === "ready" && frame.order.repeat) {
      op.frames[index] = launch(op, frame);
    }
  }
  return { ...state, operation: op };
}

type LegacyFrame = Frame & { leg?: Parameters<typeof legacyPosition>[0] };

export function restoreCampaign(value: unknown, version: number): State | undefined {
  if (!value || typeof value !== "object") return undefined;
  const state = value as State;
  if (!Array.isArray(state.completed) || typeof state.seed !== "string" || !Number.isFinite(state.quality) ||
    !Number.isFinite(state.bays) || (state.operation && !Array.isArray(state.operation.frames))) return undefined;
  const op = state.operation;
  if (!op) return { ...state, operation: null };
  if (!missions.some((mission) => mission.id === op.mission)) return undefined;
  if (version === 2 && op.battlefield) return state;
  if (version !== 1) return undefined;
  // 旧版只有航段进度，现役机从该位置接续原任务，之后由共享战场处理。
  return { ...state, operation: {
    ...op, tick: Math.max(0, op.tick) * 10,
    battlefield: battlefieldFor(state.seed, op.mission),
    frames: op.frames.map((frame: LegacyFrame) => {
      const { leg, ...rest } = frame;
      const origin = leg ? legacyPosition(leg) : home;
      const nextTarget = frame.phase === "outbound" ? missionFor(op.mission).objectives.find((spec) => spec.id === frame.target)?.point : undefined;
      return {
        ...rest, remaining: frame.remaining * 10, queuedAt: frame.queuedAt * 10,
        flight: leg ? {
          ...createSortie(createFlightPlan(origin, nextTarget, home)),
          elapsedMs: undefined,
          fired: frame.phase === "returning",
        } : undefined,
      };
    }),
  } };
}
