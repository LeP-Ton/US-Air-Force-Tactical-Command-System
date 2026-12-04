import { describe, expect, it } from "vitest";
import {
  available, campaignStatus, capacityUsed, dispatch, endAction, freshCampaign, healthOf, missionFor,
  scheduleDelivery, start, tick,
} from "./game";
import type { State } from "./game";

function advance(initial: State, until: (state: State) => boolean): State {
  let state = initial;
  for (let i = 0; i < 90 && !until(state); i += 1) state = tick(state);
  expect(until(state)).toBe(true);
  return state;
}

const settle = (state: State) => advance(state, (next) => next.action === null);

function openEast() {
  return settle(dispatch(start(freshCampaign(), "east-open"), "B-01", "E1", "east"));
}

function linkEast() {
  const opening = start(openEast(), "east-link");
  const ready = advance(opening, (state) => state.frames[0].phase === "ready");
  const first = dispatch(ready, "B-01", "E2", "east");
  return settle(dispatch(first, "B-02", "E2", "rear"));
}

describe("F-35B 前进基地战役", () => {
  it("在基地启用行动中即可预约回收，并把驻机位置带进下一行动", () => {
    const initial = start(freshCampaign(), "east-open");
    const outbound = dispatch(initial, "B-01", "E1", "east");
    const nextOutbound = dispatch(outbound, "B-02", "E1", "east");
    expect(capacityUsed(nextOutbound, "east")).toBe(2);
    expect(dispatch(nextOutbound, "B-03", "E1", "east")).toBe(nextOutbound);
    const next = settle(nextOutbound);
    expect(next.bases.east).toMatchObject({ active: true, linked: false });
    expect(next.frames[0]).toMatchObject({ base: "east", phase: "waiting" });
    expect(capacityUsed(next, "east")).toBe(2);
    expect(available(next, "west-open")).toBe(true);
  });

  it("在行动中按当地库存整备，并在下次行动结算后兑现运输", () => {
    const linked = linkEast();
    expect(linked.completed).toEqual(["east-open", "east-link"]);
    expect(linked.bases.east).toMatchObject({ active: true, linked: true, stock: 0 });
    expect(available(linked, "final")).toBe(true);
    const pending = scheduleDelivery(scheduleDelivery(linked, "east"), "east");
    expect(pending.bases.rear.stock).toBe(linked.bases.rear.stock - 2);
    expect(pending.bases.east.stock).toBe(0);
    expect(scheduleDelivery(pending, "east")).toBe(pending);
    const finished = settle(endAction(start(pending, "redeploy")));
    expect(finished.bases.east.stock).toBe(2);
    expect(finished.deliveries.east).toBe(0);
    expect(finished.used).toBe(3);
  });

  it("保留中止前的目标进度，并拒绝回收至尚未开放的基地", () => {
    const plan = start(openEast(), "east-link");
    expect(dispatch(plan, "B-02", "E2", "west")).toBe(plan);
    const [target] = missionFor("east-link").objectives;
    const launched = dispatch(plan, "B-02", "E2", "rear");
    const halfway = advance(launched, (state) => healthOf(state, "east-link", target) === 1);
    const aborted = settle(endAction(halfway));
    expect(aborted.result?.success).toBe(false);
    expect(healthOf(aborted, "east-link", target)).toBe(1);
    expect(available(aborted, "east-link")).toBe(true);
    expect(available(aborted, "final")).toBe(false);
  });

  it("基于同一条前进保障线完成两区终局目标", () => {
    let state = start(linkEast(), "final");
    for (let i = 0; i < 36 && state.action; i += 1) {
      const mission = missionFor("final");
      for (const frame of state.frames) {
        if (frame.phase !== "ready") continue;
        const spec = mission.objectives.find((target) => healthOf(state, "final", target) >
          state.frames.filter((plane) => plane.flight?.objective === target.id).length);
        if (spec) state = dispatch(state, frame.id, spec.id, frame.base);
      }
      state = tick(state);
    }
    expect(campaignStatus(state)).toBe("won");
    expect(state.result).toMatchObject({ mission: "final", success: true });
  });
});
