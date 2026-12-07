import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Caption } from "@usaf/sim-core";
import {
  CampaignNetwork, CollapsibleSection, FleetTerminal, I18nProvider, ViewportScaler, baseArea, createSortie,
  projectIntel, useBattleClock, useFleetCampaign, useI18n,
} from "@usaf/tactical";
import type { FleetTacticalView, NetworkNode, Vector2 } from "@usaf/tactical";
import "@usaf/tactical/styles.css";
import {
  available, editRoute, freshCampaign, home, missionFor, missions, objectiveView, planFor, prepare, recall,
  restoreCampaign, selectedObjective, start, tick, updateOrder,
} from "./game";
import type { Frame, FrameId, MissionId } from "./game";

const chapterTitle: Caption = ["F-35A 战术指挥系统", "F-35A Tactical Command System"];
const saveKey = "usaf:f35a:campaign";
const phases: Record<Frame["phase"], Caption> = {
  ready: ["待命", "Ready"], outbound: ["出动", "Outbound"], returning: ["返航", "Returning"],
  waiting: ["待整备", "Queued"], servicing: ["整备", "Servicing"], lost: ["损失", "Lost"],
};
const locations: Record<MissionId, Vector2> = {
  survey: { x: 170, y: 180 }, service: { x: 170, y: 410 }, fusion: { x: 485, y: 180 }, final: { x: 825, y: 300 },
};
const edges = [
  { from: "survey", to: "fusion" }, { from: "survey", to: "final" },
  { from: "fusion", to: "final" }, { from: "service", to: "final" },
];

function App() {
  const { copy, language } = useI18n();
  const t = (zh: string, en: string) => language === "zh" ? zh : en;
  const label = (caption: Caption) => t(...caption);
  const [state, setState] = useFleetCampaign(saveKey, freshCampaign, restoreCampaign);
  const [selected, setSelected] = useState<MissionId>(state.operation?.mission ?? state.result?.mission ?? "survey");
  const [aircraftId, setAircraftId] = useState<FrameId>("A-01");
  const [speed, setSpeed] = useState(8);
  const active = state.operation;
  const result = !active && state.result?.snapshot && !state.result.dismissed ? state.result : null;
  const op = active ?? result?.snapshot;
  const running = Boolean(active && active.status !== "planning");
  useBattleClock(running, speed, setState, tick);

  const mission = missionFor(op?.mission ?? selected);
  const nodes: NetworkNode[] = missions.map(({ id, title }, index) => ({
    id, label: label(title), position: locations[id], code: "A-" + String(index + 1).padStart(2, "0"),
    status: state.completed.includes(id) ? "COMPLETED" : available(state, id) ? "AVAILABLE" : "LOCKED",
  }));
  let view: FleetTacticalView | undefined;
  if (op) {
    const frame = op.frames.find(({ id }) => id === aircraftId) ?? op.frames[0];
    const tactical = frame.flight ?? createSortie(planFor(op, frame));
    const targets = objectiveView(op);
    const target = targets.find(({ id }) => id === (frame.target ?? selectedObjective(op, frame)?.id)) ?? targets[0];
    const recovery = baseArea(home);
    const selectedMode = frame.flight ? "RUNNING" : "PLANNING";
    view = {
      mission: {
        ...op.battlefield,
        status: result ? result.success ? "SUCCESS" : "FAILED" : selectedMode,
        aircraft: frame.parked ?? tactical.aircraft, engagement: tactical.engagement, route: result ? frame.lastRoute ?? tactical.route : tactical.route,
        radarIntel: projectIntel(op.battlefield, () => state.quality),
        target, extractionArea: recovery,
      },
      overlay: {
        aircraftLabel: "F-35A", baseLabel: t("回收基地", "RECOVERY BASE"), selectedAircraftId: frame.id,
        aircraft: op.frames.filter(({ phase }) => phase !== "lost").map((item) => ({
          id: item.id, active: Boolean(item.flight), state: item.flight?.aircraft ?? item.parked ?? createSortie(planFor(op, item)).aircraft,
        })),
        targets: targets.map((item) => ({ ...item, label: item.id + " · " + op.integrity[item.id] + "/" + item.integrity })),
        bases: [{ id: "home", label: t("主基地", "HOME BASE"), area: recovery, available: true }],
      },
      selectAircraft: (id) => setAircraftId(id as FrameId),
      flightTelemetry: { airborne: Boolean(frame.flight), elapsedMs: frame.flight?.elapsedMs },
      showBelief: state.quality === 100 && state.fullView,
      canUseAiDebug: state.quality === 100,
      toggleBelief: () => setState((current) => ({ ...current, fullView: !current.fullView })),
      readOnly: Boolean(result || active?.status === "recalling" || frame.phase === "lost"),
      dispatch: (action) => setState((current) => editRoute(current, frame.id, action)),
      controls: <>
        <section className="panel-section mission-status">
          <span className="section-kicker">{copy.control.kicker}</span>
          <h2>{label(mission.title)}</h2>
          {result && <p role="status" className="fleet-result">{result.success ? t("任务完成", "Mission complete") : t("任务失败", "Mission failed")}
            {" · "}{t("回收", "Recoveries")} {result.recoveries}{" · "}{t("损失", "Losses")} {result.losses}</p>}
          <div className="button-row">
            {!running && <button className="primary-button return-network-button" type="button"
              onClick={() => setState((current) => {
                if (current.operation && current.operation.status !== "planning") return current;
                return { ...current, operation: null, result: current.result && { ...current.result, dismissed: true } };
              })}>{copy.control.returnNetwork}</button>}
            {!running && !result && <button className="primary-button" type="button" disabled={!op.frames.some((item) => item.order.repeat)}
              onClick={() => setState((current) => start(current, mission.id))}>{copy.control.confirmRoute}</button>}
            {!running && !result && <button className="secondary-button" type="button"
              onClick={() => setState((current) => editRoute(current, frame.id, { type: "RESET" }))}>{copy.control.resetRoute}</button>}
            {running && <button className="secondary-button" type="button" disabled={op.status === "recalling"}
              onClick={() => setState(recall)}>{t("停止出动并回收", "STOP SORTIES AND RECOVER")}</button>}
          </div>
        </section>
        <CollapsibleSection title={t("出动编组", "FLIGHT ASSIGNMENT")} meta={op.frames.filter(({ flight }) => flight).length + "/4"}>
          <div className="fleet-pick">
            {op.frames.map((item) => <button key={item.id} type="button" aria-pressed={frame.id === item.id}
              onClick={() => setAircraftId(item.id)}>{item.id} · {label(phases[item.phase])}</button>)}
          </div>
          {!result && frame.phase !== "lost" && <div className="fleet-form">
            <label className="fleet-check"><input type="checkbox" checked={frame.order.repeat} disabled={op.status === "recalling"}
              onChange={(event) => {
                const repeat = event.currentTarget.checked;
                setState((current) => updateOrder(current, frame.id, { repeat }));
              }} />{running ? t("整备后继续出动", "RELAUNCH AFTER SERVICE") : t("编入出动机群", "INCLUDE IN FLIGHT")}</label>
            <label>{t("下一轮目标", "NEXT OBJECTIVE")}<select value={frame.order.target} disabled={op.status === "recalling"}
              onChange={(event) => {
                const targetId = event.currentTarget.value;
                setState((current) => updateOrder(current, frame.id, { target: targetId }));
              }}>
              <option value="">{t("分配剩余目标", "ASSIGN REMAINING")}</option>
              {targets.map((item) => <option key={item.id} value={item.id} disabled={item.destroyed}>{item.id} · {label(item.title)}</option>)}
            </select></label>
          </div>}
          {running && op.status === "running" && !op.frames.some((item) => item.flight || (item.phase === "servicing" && item.order.repeat)) &&
            <p className="hint">{t("等待出动指令。可以重新分配目标或启用待命飞机。", "Awaiting orders. Assign a new objective or activate a standby aircraft.")}</p>}
          <p className="hint">{t("整备席位", "SERVICE BAYS")} {op.frames.filter(({ phase }) => phase === "servicing").length}/{state.bays}</p>
        </CollapsibleSection>
      </>,
      telemetry: <CollapsibleSection title={t("目标进度", "OBJECTIVES")}>
        {targets.map((item) => <div className="fleet-objective" key={item.id}>
          <strong>{item.id} · {label(item.title)}</strong><span>{t("剩余耐久", "INTEGRITY")} {op.integrity[item.id]}/{item.integrity}</span>
        </div>)}
      </CollapsibleSection>,
    };
  }

  return <FleetTerminal chapter="F-35A" subtitle={t("美国空军 · 机群出动指挥", "U.S. AIR FORCE · SORTIE COMMAND")}
    seed={state.seed} running={running} speed={speed} onSpeed={setSpeed} view={view} onReset={(seed) => {
      if ((state.completed.length || state.result) && !window.confirm(t("开始新的行动序列？", "Start a new campaign?"))) return;
      setState(freshCampaign(seed || "LIGHTNING"));
      setSelected("survey");
    }} network={<CampaignNetwork nodes={nodes} edges={edges} selectedId={selected} onSelect={(id) => setSelected(id as MissionId)}
      resources={<>
        <span>{t("情报准确度", "INTEL QUALITY")} <strong>{state.quality}%</strong></span>
        <span>{t("整备席位", "SERVICE BAYS")} <strong>{state.bays}</strong></span>
      </>}
      preview={<>
        <span className="section-kicker">{copy.campaign.previewKicker}</span>
        <h3>{label(mission.title)}</h3>
        <p>{label(mission.brief)}</p><p>{label(mission.reward)}</p>
        <button className="primary-button" type="button" disabled={!available(state, selected)} onClick={() => {
          setAircraftId("A-01");
          setState((current) => prepare(current, selected));
        }}>{copy.campaign.planMission}</button>
      </>}
    />} />;
}

createRoot(document.getElementById("root")!).render(<StrictMode><I18nProvider chapterTitle={chapterTitle}><ViewportScaler responsive><App /></ViewportScaler></I18nProvider></StrictMode>);
