import { describe, expect, it } from "vitest";
import { available, frameIds, freshCampaign, recall, restoreCampaign, start, tick, updateOrder } from "./game";
import type { State } from "./game";

function settle(initial: State): State {
  let state = initial;
  for (let i = 0; i < 14000 && state.operation; i += 1) state = tick(state, 0.25);
  expect(state.operation).toBeNull();
  return state;
}

describe("F-35A 机队战役", () => {
  it("自动从同一基地再次出动，完成多耐久目标后回收并发放一次奖励", () => {
    const initial = start(freshCampaign(), "survey", ["A-01"]);
    let state = initial;
    let observedSecondSortie = false;
    for (let i = 0; i < 12000 && state.operation; i += 1) {
      const operation = state.operation;
      expect(operation.frames.slice(1).every((frame) => frame.phase === "ready")).toBe(true);
      observedSecondSortie ||= operation.frames[0].sorties > 1;
      state = tick(state, 0.25);
    }
    expect(observedSecondSortie).toBe(true);
    expect(state.result).toMatchObject({ success: true, recoveries: 4, losses: 0 });
    expect(state.quality).toBe(70);
    expect(available(state, "survey")).toBe(false);
    expect(initial.operation?.frames[0].sorties).toBe(0);
  });

  it("默认双机在真实时间步分配不同目标并完成首关", () => {
    let state = tick(start(freshCampaign(), "survey", ["A-01", "A-02"]));
    expect(state.operation?.frames.slice(0, 2).map(({ target }) => target)).toEqual(["S1", "S2"]);
    for (let i = 0; i < 35000 && state.operation; i += 1) state = tick(state);
    expect(state.result).toMatchObject({ success: true, recoveries: 4, losses: 0 });
  });

  it("侦察到达 100% 后自动开启全景，并能验证另一条保障奖励与终局", () => {
    const survey = settle(start(freshCampaign(), "survey", frameIds));
    const intel = settle(start(survey, "fusion", frameIds));
    expect(intel).toMatchObject({ quality: 100, fullView: true });
    const service = settle(start(intel, "service", frameIds));
    expect(service.bays).toBe(2);
    expect(settle(start(service, "final", frameIds)).completed).toContain("final");
  });

  it("召回取消后续自动出动，等在空飞机落地再结算", () => {
    const initial = tick(start(freshCampaign(), "survey", ["A-01", "A-02"]));
    const assigned = updateOrder(initial, "A-03", { repeat: true, target: "S2" });
    const returning = recall(assigned);
    expect(returning.operation?.frames.map((frame) => frame.phase)).toEqual(["returning", "returning", "ready", "ready"]);
    expect(settle(returning).result).toMatchObject({ success: false, recoveries: 2 });
  });

  it("全部飞机损失时结束任务，保留同一节点的重试机会", () => {
    const initial = start(freshCampaign(), "survey", frameIds);
    const lost: State = { ...initial, operation: {
      ...initial.operation!, frames: initial.operation!.frames.map((frame) => ({ ...frame, phase: "lost" })),
    } };
    const finished = tick(lost, 0.25);
    expect(finished.result).toMatchObject({ success: false, losses: 4 });
    expect(available(finished, "survey")).toBe(true);
  });

  it("旧版在空存档保留目标进度，转换当前坐标与回收点", () => {
    const state = start(freshCampaign(), "survey", ["A-01"]);
    const { battlefield: _battlefield, frames, ...operation } = state.operation!;
    const legacy = { ...state, operation: {
      ...operation, integrity: { S1: 1, S2: 2 },
      frames: frames.map((frame) => frame.id === "A-01" ? {
        ...frame, phase: "returning", leg: { from: { x: 50, y: 20 }, to: { x: 15, y: 73 }, duration: 4, elapsed: 2 },
      } : frame),
    } };
    const restored = restoreCampaign(legacy, 1)?.operation;
    expect(restored?.integrity).toEqual({ S1: 1, S2: 2 });
    expect(restored?.frames[0].flight?.aircraft.position).toEqual({ x: 325, y: 465 });
    expect(restored?.frames[0].flight?.route.waypoints.at(-1)?.kind).toBe("RECOVERY");
  });
});
