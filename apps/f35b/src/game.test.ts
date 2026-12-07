import { describe, expect, it } from "vitest";
import { createFlightPlan, editFlightPlan } from "@usaf/tactical";
import {
  available, campaignStatus, capacityUsed, dispatch, endAction, freshCampaign, healthOf, missionFor,
  prepare, restoreCampaign, scheduleDelivery, sites, start, tick, updateDraft,
} from "./game";
import type { State } from "./game";

function advance(initial: State, until: (state: State) => boolean): State {
  let state = initial;
  for (let i = 0; i < 4500 && !until(state); i += 1) state = tick(state, 0.25);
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
  it("规划草稿可逐机保存和恢复，派遣只清除本机草稿", () => {
    const prepared = prepare(freshCampaign(), "east-open");
    const objective = missionFor("east-open").objectives[0];
    const route = editFlightPlan(createFlightPlan(sites.rear.point, objective.point, sites.rear.point), {
      type: "ADD_WAYPOINT", position: { x: 270, y: 710 },
    }, false);
    const rearOrder = { target: objective.id, recovery: "rear" as const, route };
    const eastOrder = { target: objective.id, recovery: "east" as const };
    const planned = updateDraft(updateDraft(prepared, "B-01", rearOrder), "B-02", eastOrder);
    const restored = restoreCampaign(JSON.parse(JSON.stringify(planned)), 2)!;
    expect(restored).toMatchObject({ used: 0, action: null, deployment: { drafts: { "B-01": rearOrder, "B-02": eastOrder } } });
    expect(prepare(restored, "west-open").deployment?.drafts).toEqual({});
    const running = start(restored, "east-open");
    expect(dispatch(running, "B-01", objective.id, "west", route)).toBe(running);
    const dispatched = dispatch(running, "B-01", objective.id, "rear", route);
    expect(dispatched.frames[0].flight?.sortie.route).toEqual(route);
    expect(dispatched.deployment?.drafts).toEqual({ "B-02": eastOrder });
    expect(settle(endAction(dispatched)).deployment).toBeUndefined();
  });

  it("在基地启用行动中即可预约回收，并把驻机位置带进下一行动", () => {
    const initial = start(freshCampaign(), "east-open");
    const outbound = dispatch(initial, "B-01", "E1", "east");
    const nextOutbound = dispatch(outbound, "B-02", "E1", "east");
    expect(capacityUsed(nextOutbound, "east")).toBe(2);
    expect(dispatch(nextOutbound, "B-03", "E1", "east")).toBe(nextOutbound);
    const next = settle(nextOutbound);
    expect(next.bases.east).toMatchObject({ active: true, linked: false });
    expect(next.frames[0]).toMatchObject({ base: "east", phase: "waiting" });
    expect(next.frames[0].lastRoute?.waypoints[0].position).toEqual(sites.rear.point);
    expect(next.frames[0].lastRoute?.waypoints.at(-1)?.position).toEqual(sites.east.point);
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
    for (let i = 0; i < 4500 && state.action; i += 1) {
      const mission = missionFor("final");
      for (const frame of state.frames) {
        if (frame.phase !== "ready") continue;
        const spec = mission.objectives.find((target) => healthOf(state, "final", target) >
          state.frames.filter((plane) => plane.flight?.objective === target.id).length);
        if (spec) state = dispatch(state, frame.id, spec.id, frame.base);
      }
      state = tick(state, 0.25);
    }
    expect(campaignStatus(state)).toBe("won");
    expect(state.result).toMatchObject({ mission: "final", success: true });
  });

  it("迁移旧的跨基地回收航段并保留原有库存和预约", () => {
    const state = start(freshCampaign(), "east-open");
    const { battlefield: _battlefield, ...action } = state.action!;
    const legacy = { ...state, deployment: undefined, action, frames: state.frames.map((frame) => frame.id === "B-01" ? {
      ...frame, phase: "outbound", flight: {
        origin: "rear", recovery: "east", fallback: "rear", objective: "E1",
        leg: { from: { x: 14, y: 70 }, to: { x: 62, y: 61 }, duration: 2, elapsed: 1 },
      },
    } : frame) };
    const restored = restoreCampaign(legacy, 1)!;
    expect(restored.bases).toEqual(state.bases);
    expect(capacityUsed(restored, "east")).toBe(1);
    expect(restored.frames[0].flight?.sortie.aircraft.position).toEqual({ x: 380, y: 655 });
    expect(restored.deployment?.mission).toBe("east-open");
  });
});
