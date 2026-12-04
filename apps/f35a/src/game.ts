import { SeededRandom, arrived, makeLeg, position, stepLeg } from "@usaf/sim-core";
import type { Caption, Leg, Point } from "@usaf/sim-core";

export const home: Point = { x: 15, y: 73 };
export const frameIds = ["A-01", "A-02", "A-03", "A-04"] as const;
export type FrameId = typeof frameIds[number];
const pace = 19;
const serviceTime = 2;

interface Objective {
  id: string;
  title: Caption;
  point: Point;
  integrity: number;
  pressure: 1 | 2 | 3;
}

export type MissionId = "survey" | "fusion" | "service" | "final";

export interface Mission {
  id: MissionId;
  title: Caption;
  brief: Caption;
  reward: Caption;
  objectives: readonly Objective[];
}

const objective = (id: string, title: Caption, x: number, y: number, integrity: number, pressure: Objective["pressure"]): Objective =>
  ({ id, title, point: { x, y }, integrity, pressure });

export const missions: readonly Mission[] = [
  {
    id: "survey",
    title: ["信号调查", "Signal survey"],
    brief: ["核实绿区的两处设施。首批报告可改善后续研判。", "Verify two facilities in Sector Green to improve subsequent reports."],
    reward: ["情报准确度 +30%", "Intel quality +30%"],
    objectives: [
      objective("S1", ["松林信号站", "Pine signal station"], 53, 32, 2, 1),
      objective("S2", ["绿区中继", "Green relay"], 76, 64, 2, 2),
    ],
  },
  {
    id: "fusion",
    title: ["全域核实", "Picture verification"],
    brief: ["完善边区报告。已完成的信号调查提供前置研判。", "Complete the border picture using the initial survey."],
    reward: ["情报准确度 +30%，达到 100% 时自动开启全景", "Intel quality +30%. At 100%, the full view opens automatically."],
    objectives: [
      objective("V1", ["边区信号站", "Boundary signal station"], 58, 27, 2, 2),
      objective("V2", ["北岸数据站", "North data site"], 82, 50, 2, 2),
    ],
  },
  {
    id: "service",
    title: ["整备支援", "Service support"],
    brief: ["完成保障区行动，为主基地腾出额外整备席位。", "Complete the support operation to expand service capacity at home."],
    reward: ["主基地整备席位 +1", "Home service bay +1"],
    objectives: [
      objective("L1", ["北区保障点", "North support site"], 46, 42, 2, 1),
      objective("L2", ["东区保障点", "East support site"], 71, 68, 2, 2),
    ],
  },
  {
    id: "final",
    title: ["终局行动", "Final operation"],
    brief: ["分配多个目标并轮换出动，最后回收所有幸存升空飞机。", "Assign multiple objectives, rotate sorties, and recover every surviving aircraft."],
    reward: ["完成本次行动序列", "Complete the campaign"],
    objectives: [
      objective("F1", ["北区核心", "North complex"], 57, 25, 3, 3),
      objective("F2", ["东部节点", "East node"], 81, 42, 2, 2),
      objective("F3", ["南部节点", "South node"], 65, 77, 2, 2),
    ],
  },
];

type Phase = "ready" | "outbound" | "returning" | "waiting" | "servicing" | "lost";
export type FlightMode = "normal" | "cautious";

export interface Order {
  target: string;
  mode: FlightMode;
  repeat: boolean;
}

export interface Frame {
  id: FrameId;
  phase: Phase;
  order: Order;
  leg?: Leg;
  target?: string;
  sortieMode?: FlightMode;
  remaining: number;
  queuedAt: number;
  sorties: number;
  condition: number;
}

export interface Operation {
  mission: MissionId;
  tick: number;
  frames: Frame[];
  integrity: Record<string, number>;
  recoveries: number;
  status: "running" | "recalling";
  log: Caption[];
}

export interface State {
  completed: MissionId[];
  quality: number;
  fullView: boolean;
  bays: number;
  seed: string;
  operation: Operation | null;
  result: { mission: MissionId; success: boolean; recoveries: number; losses: number } | null;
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

export function start(state: State, id: MissionId, assigned: readonly FrameId[]): State {
  if (state.operation || !available(state, id) || !frameIds.some((frame) => assigned.includes(frame))) return state;
  const mission = missionFor(id);
  return {
    ...state,
    result: null,
    operation: {
      mission: id,
      status: "running",
      tick: 0,
      frames: frameIds.map((frameId): Frame => ({
        id: frameId,
        phase: "ready",
        order: { target: "", mode: "normal", repeat: assigned.includes(frameId) },
        condition: 3,
        sorties: 0,
        remaining: 0,
        queuedAt: 0,
      })),
      integrity: Object.fromEntries(mission.objectives.map((spec) => [spec.id, spec.integrity])),
      recoveries: 0,
      log: [["出动计划已接收", "Sortie plan received"]],
    },
  };
}

export function updateOrder(state: State, id: FrameId, changes: Partial<Order>): State {
  const current = state.operation;
  if (!current || current.status !== "running") return state;
  const frames = current.frames.map((frame) =>
    frame.id === id && frame.phase !== "lost" ? { ...frame, order: { ...frame.order, ...changes } } : frame,
  );
  return { ...state, operation: { ...current, frames } };
}

function log(op: Operation, caption: Caption) {
  op.log = [caption, ...op.log].slice(0, 6);
}

function returnFrom(frame: Frame, point: Point): Frame {
  return { ...frame, phase: "returning", leg: makeLeg(point, home, pace), target: undefined, sortieMode: undefined };
}

export function recall(state: State): State {
  const op = state.operation;
  if (!op || op.status === "recalling") return state;
  return {
    ...state,
    operation: {
      ...op,
      status: "recalling",
      frames: op.frames.map((frame) => frame.phase === "outbound" && frame.leg ? returnFrom(frame, position(frame.leg)) : frame),
      log: [["取消后续出动，回收在空机群", "Further sorties cancelled. Recovering airborne aircraft."], ...op.log].slice(0, 6) as Caption[],
    },
  };
}

function clearObjectives(op: Operation): boolean {
  return Object.values(op.integrity).every((integrity) => integrity <= 0);
}

function selectObjective(op: Operation, mission: Mission, frame: Frame) {
  const remaining = mission.objectives.filter((target) =>
    op.integrity[target.id] > 0 && (!frame.order.target || frame.order.target === target.id),
  );
  return remaining.find((target) => {
    const assigned = op.frames.filter((other) => other.phase === "outbound" && other.target === target.id).length;
    return assigned < op.integrity[target.id];
  });
}

function launch(op: Operation, mission: Mission, frame: Frame): Frame {
  const target = selectObjective(op, mission, frame);
  if (!target) return frame;
  log(op, [frame.id + " 已离场 → " + target.id, frame.id + " airborne → " + target.id]);
  return {
    ...frame,
    phase: "outbound",
    target: target.id,
    sortieMode: frame.order.mode,
    leg: makeLeg(home, target.point, frame.order.mode === "cautious" ? 14 : pace),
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
    },
  };
}

export function tick(state: State): State {
  const current = state.operation;
  if (!current) return state;
  const op: Operation = { ...current, tick: current.tick + 1, integrity: { ...current.integrity } };
  const mission = missionFor(op.mission);

  op.frames = current.frames.map((frame): Frame => {
    if (frame.phase === "servicing") {
      return { ...frame, phase: frame.remaining <= 1 ? "ready" : "servicing", remaining: frame.remaining - 1 };
    }
    if (!frame.leg) return frame;
    const leg = stepLeg(frame.leg);
    if (!arrived(leg)) return { ...frame, leg };

    if (frame.phase === "returning") {
      op.recoveries += 1;
      log(op, [frame.id + " 已返航，进入整备队列", frame.id + " recovered and queued for service"]);
      return { ...frame, phase: "waiting", leg: undefined, queuedAt: op.tick };
    }

    const target = mission.objectives.find((item) => item.id === frame.target);
    if (!target || op.integrity[target.id] <= 0) return returnFrom(frame, leg.to);

    op.integrity[target.id] -= 1;
    log(op, [target.id + " 剩余耐久 " + op.integrity[target.id], target.id + " integrity " + op.integrity[target.id]]);
    const random = new SeededRandom([state.seed, op.mission, frame.id, frame.sorties].join(":"));
    const wearChance = target.pressure * (frame.sortieMode === "cautious" ? 0.2 : 0.3);
    const roll = random.next();
    const setback = target.pressure === 3 && roll < wearChance / 6 ? frame.condition : Number(roll < wearChance);
    const condition = frame.condition - setback;
    if (condition <= 0) {
      log(op, [frame.id + " 损失", frame.id + " lost"]);
      return { ...frame, phase: "lost", condition: 0, leg: undefined, target: undefined };
    }
    return returnFrom({ ...frame, condition }, leg.to);
  });

  if (op.frames.every((frame) => frame.phase === "lost")) return finish(state, op);

  const airborne = op.frames.some((frame) => frame.leg);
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
      op.frames[index] = launch(op, mission, frame);
    }
  }
  return { ...state, operation: op };
}
