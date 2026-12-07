import { describe, expect, it } from "vitest";
import { advanceBattlefield } from "./battlefield";
import { createFleetBattlefield, createFlightPlan, createSortie, editFlightPlan, stepFleet } from "./fleet";

describe("共用战场与编队", () => {
  it("多机使用同一份天气和扫描时钟，航线独立推进", () => {
    const field = createFleetBattlefield("FLEET-TEST");
    const first = createSortie(createFlightPlan({ x: 150, y: 850 }, undefined, { x: 600, y: 850 }));
    const second = createSortie(createFlightPlan({ x: 150, y: 850 }, undefined, { x: 150, y: 450 }));
    const next = stepFleet(field, [{ id: "A-01", sortie: first }, { id: "A-02", sortie: second }], 1);
    const sameStep = advanceBattlefield(field, [{ aircraft: first.aircraft }], 0, 1);
    expect(next.field.elapsedMs).toBe(1000);
    expect(next.field.weather).toEqual(sameStep.mission.weather);
    expect(next.field.radars.map(({ scanCount }) => scanCount)).toEqual(sameStep.mission.radars.map(({ scanCount }) => scanCount));
    expect(next.sorties[0].sortie.aircraft.position.x).toBeGreaterThan(first.aircraft.position.x);
    expect(next.sorties[1].sortie.aircraft.position.y).toBeLessThan(second.aircraft.position.y);
  });

  it("在规划或飞行中插入后续航点，保持回收基地为最终锚点", () => {
    const origin = { x: 150, y: 700 };
    const target = { x: 350, y: 300 };
    const base = { x: 700, y: 500 };
    const planned = createFlightPlan(origin, target, base);
    const added = editFlightPlan(planned, { type: "ADD_WAYPOINT", position: { x: 450, y: 450 } }, true);
    expect(added.waypoints.slice(1).map(({ kind }) => kind)).toEqual(["NAVIGATION", "NAVIGATION", "RECOVERY"]);
    expect(editFlightPlan(added, { type: "MOVE_WAYPOINT", index: 1, position: origin }, true)).toBe(added);
    expect(editFlightPlan(added, { type: "REMOVE_WAYPOINT", index: 3 }, false)).toBe(added);
    expect(added.waypoints.at(-1)?.position).toEqual(base);
  });

  it("分批起飞时各自累计本轮飞行时间", () => {
    const field = createFleetBattlefield("SORTIE-TIME");
    const route = createFlightPlan({ x: 150, y: 850 }, undefined, { x: 600, y: 850 });
    const first = stepFleet(field, [{ id: "A-01", sortie: createSortie(route) }], 1);
    const second = stepFleet(first.field, [
      first.sorties[0],
      { id: "A-02", sortie: createSortie(route) },
      { id: "A-03", sortie: { ...createSortie(route), elapsedMs: undefined } },
    ], 0.25);
    expect(second.field.elapsedMs).toBe(1250);
    expect(second.sorties.map(({ sortie }) => sortie.elapsedMs)).toEqual([1250, 250, undefined]);
  });

  it("同一批回报不会被误用于其他飞机的跟踪", () => {
    const field = createFleetBattlefield("INDEPENDENT-THREAT");
    const radar = {
      ...field.radars[0], type: "ACQUISITION" as const, position: { x: 100, y: 100 }, range: 400,
      sweepAngleDegrees: 90, scanAccumulatorSeconds: 4,
    };
    const atRisk = createSortie(createFlightPlan({ x: 150, y: 100 }, undefined, { x: 150, y: 500 }));
    const outside = createSortie(createFlightPlan({ x: 900, y: 900 }, undefined, { x: 900, y: 600 }));
    const next = stepFleet({ ...field, radars: [radar], terrain: [], weather: [] },
      [{ id: "A-01", sortie: atRisk }, { id: "A-02", sortie: outside }], 0.01);
    expect(next.field.radarContacts.some((contact) => contact.aircraftId === "A-01")).toBe(true);
    expect(next.field.radarContacts.every((contact) => contact.aircraftId !== "A-02")).toBe(true);
    expect(next.sorties[0].sortie.engagement.trackProgress).toBeGreaterThan(0);
    expect(next.sorties[1].sortie.engagement.trackProgress).toBe(0);
  });
});
