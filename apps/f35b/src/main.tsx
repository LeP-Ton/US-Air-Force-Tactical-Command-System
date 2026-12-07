import { StrictMode, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Caption } from "@usaf/sim-core";
import {
  CampaignNetwork, CollapsibleSection, FleetTerminal, I18nProvider, ViewportScaler, baseArea, createFlightPlan, createSortie,
  editFlightPlan, projectIntel, useBattleClock, useFleetCampaign, useI18n,
} from "@usaf/tactical";
import type { FleetTacticalView, NetworkNode, Vector2 } from "@usaf/tactical";
import "@usaf/tactical/styles.css";
import {
  available, baseIds, campaignStatus, capacityUsed, dispatch, editAirborneRoute, endAction,
  freshCampaign, healthOf, maxWindows, missionFor, missions, objectiveView, prepare, reassignRecovery, recoveryAvailable,
  restoreCampaign, scheduleDelivery, secondsLeft, sites, start, tick, updateDraft,
} from "./game";
import type { Airframe, BaseId, DeploymentDraft, MissionId } from "./game";

const chapterTitle: Caption = ["F-35B 战术指挥系统", "F-35B Tactical Command System"];
const saveKey = "usaf:f35b:campaign";
const phases: Record<Airframe["phase"], Caption> = {
  ready: ["待命", "Ready"], outbound: ["出动", "Outbound"], returning: ["回收", "Recovering"],
  waiting: ["待整备", "Queued"], servicing: ["整备", "Servicing"], lost: ["损失", "Lost"],
};
const locations: Record<MissionId, Vector2> = {
  "east-open": { x: 115, y: 145 }, "west-open": { x: 115, y: 450 },
  "east-link": { x: 355, y: 120 }, "west-link": { x: 355, y: 475 },
  "east-survey": { x: 575, y: 110 }, "west-service": { x: 575, y: 490 },
  reserve: { x: 120, y: 300 }, redeploy: { x: 430, y: 300 }, final: { x: 855, y: 300 },
};
const edges = [
  { from: "east-open", to: "east-link" }, { from: "west-open", to: "west-link" },
  { from: "east-open", to: "east-survey" }, { from: "west-open", to: "west-service" },
  { from: "east-link", to: "final" }, { from: "west-link", to: "final" },
];

function App() {
  const { copy, language } = useI18n();
  const t = (zh: string, en: string) => language === "zh" ? zh : en;
  const label = (caption: Caption) => t(...caption);
  const [state, setState] = useFleetCampaign(saveKey, freshCampaign, restoreCampaign);
  const [selected, setSelected] = useState<MissionId>(state.action?.mission ?? state.deployment?.mission ?? state.result?.mission ?? "east-open");
  const [aircraftId, setAircraftId] = useState(state.deployment?.aircraftId ?? "B-01");
  const [speed, setSpeed] = useState(8);
  const { action, deployment } = state;
  const result = !action && !deployment && state.result?.snapshot && !state.result.dismissed ? state.result : null;
  const activeScreen = Boolean(action || deployment || result);
  const mission = missionFor(action?.mission ?? deployment?.mission ?? result?.mission ?? selected);
  const status = campaignStatus(state);
  const running = Boolean(action);
  const tacticalState = useMemo(
    () => !action && deployment ? start(state, deployment.mission) : state,
    [action, deployment, state],
  );
  const battlefield = action?.battlefield ?? result?.snapshot?.battlefield ?? tacticalState.action?.battlefield;
  useBattleClock(running, speed, setState, tick);

  function selectAircraft(id: string) {
    setAircraftId(id);
    setState((current) => current.deployment && current.deployment.aircraftId !== id
      ? { ...current, deployment: { ...current.deployment, aircraftId: id } }
      : current);
  }

  const targets = objectiveView(state, mission.id);
  const nodes: NetworkNode[] = missions.map(({ id, title }, index) => ({
    id, label: label(title), position: locations[id], code: "B-" + String(index + 1).padStart(2, "0"),
    status: state.completed.includes(id) ? "COMPLETED" : available(state, id) ? "AVAILABLE" : "LOCKED",
  }));
  const pending = (id: BaseId) => mission.reward.kind === "open" && mission.reward.base === id && !state.bases[id].active;
  const basePanel = <div>
    {baseIds.map((id) => {
      const base = state.bases[id];
      const delivering = id === "rear" ? 0 : state.deliveries[id];
      const restricted = action ? action.restricted.includes(id) : base.activity >= 3;
      return <div key={id} className="fleet-facility">
        <strong>{label(sites[id].title)}</strong>
        <span>{base.active ? t("驻机与预约", "PARKED + RESERVED") + " " + capacityUsed(state, id) + "/" + sites[id].capacity
          + " · " + t("库存", "STOCK") + " " + base.stock + " · " + t("整备位", "BAYS") + " " + base.bays
          : pending(id) ? t("可预约回收", "CONDITIONAL RECOVERY") : t("待启用", "CLOSED")}</span>
        {restricted && <span>{action ? t("当前整备受限", "SERVICE RESTRICTED") : t("下次行动整备受限", "SERVICE RESTRICTED NEXT WINDOW")}</span>}
        {delivering > 0 && <span>{t("待到货", "SCHEDULED")} {delivering}</span>}
        {!activeScreen && id !== "rear" && base.linked && <button type="button"
          disabled={status !== "running" || delivering >= 2 || state.bases.rear.stock === 0}
          onClick={() => setState((current) => scheduleDelivery(current, id))}>{t("预拨 1 包保障", "SCHEDULE 1 SERVICE PACK")}</button>}
      </div>;
    })}
  </div>;

  let view: FleetTacticalView | undefined;
  if (battlefield && activeScreen) {
    const frame = state.frames.find(({ id }) => id === (deployment?.aircraftId ?? aircraftId)) ?? state.frames[0];
    const draft = deployment?.drafts[frame.id];
    const saveDraft = (next: DeploymentDraft) => setState((current) => updateDraft(current, frame.id, next));
    const liveTargets = targets.filter((object) => !object.destroyed);
    const reviewTarget = liveTargets.length === 0 && !action?.returned ? targets[0] : undefined;
    const choices = reviewTarget ? [reviewTarget] : liveTargets;
    const target = draft?.target ?? choices[0]?.id ?? "";
    const targetAvailable = !target || choices.some(({ id }) => id === target);
    const designated = targets.find((item) => item.id === (frame.flight?.objective ?? target));
    const preferred = mission.reward.kind === "open" ? mission.reward.base : frame.base;
    const validBase = (id: BaseId) => recoveryAvailable(tacticalState, frame, id) &&
      (Boolean(target) || (id !== frame.base && state.bases[id].active));
    const recovery = draft?.recovery ?? [preferred, ...baseIds].find(validBase);
    const recoveryAvailableNow = recovery !== undefined && validBase(recovery);
    const destination = frame.flight?.recovery ?? recovery ?? frame.base;
    const defaultRoute = createFlightPlan(sites[frame.base].point, designated?.point, sites[destination].point);
    const planned = draft?.route ?? defaultRoute;
    const sortie = frame.flight?.sortie ?? createSortie(planned);
    const canDispatch = !result && !action?.ending && frame.phase === "ready" && !frame.flight && targetAvailable && recoveryAvailableNow;
    const editable = !result && !action?.ending && (Boolean(frame.flight) || canDispatch);
    const scaleClock = action ? Math.ceil(secondsLeft(action)) : undefined;
    view = {
      mission: {
        ...battlefield, status: result ? result.success ? "SUCCESS" : "FAILED" : frame.flight ? "RUNNING" : "PLANNING",
        aircraft: frame.parked ?? sortie.aircraft, route: result ? frame.lastRoute ?? sortie.route : sortie.route, engagement: sortie.engagement,
        target: designated ?? targets[0] ?? battlefield.target, extractionArea: baseArea(sites[destination].point),
        radarIntel: projectIntel(battlefield, (radar) => {
          const verified = state.reports[radar.position.x >= 500 ? "east" : "west"];
          return verified === undefined ? 40 : state.used - verified > 2 ? 75 : 100;
        }),
      },
      overlay: {
        aircraftLabel: "F-35B", baseLabel: t("起降基地", "AIR BASE"), selectedAircraftId: frame.id,
        aircraft: state.frames.filter(({ phase }) => phase !== "lost").map((item) => ({
          id: item.id, active: Boolean(item.flight),
          state: item.flight?.sortie.aircraft ?? item.parked ?? createSortie(createFlightPlan(sites[item.base].point, undefined, sites[item.base].point)).aircraft,
        })),
        bases: baseIds.map((id) => ({
          id, label: id === "rear" ? t("后方", "MAIN") : id === "east" ? t("东基地", "EAST") : t("西基地", "WEST"),
          area: baseArea(sites[id].point), available: state.bases[id].active || pending(id),
        })),
        targets: targets.map((object) => ({ ...object, label: object.id + " · " + healthOf(state, mission.id, object) + "/" + object.strength })),
        supplyLines: baseIds.filter((id) => state.bases[id].linked).map((id) => ({ from: sites.rear.point, to: sites[id].point })),
      },
      selectAircraft, readOnly: !editable,
      flightTelemetry: { airborne: Boolean(frame.flight), elapsedMs: frame.flight?.sortie.elapsedMs },
      dispatch: (command) => {
        if (!editable) return;
        if (frame.flight) setState((current) => editAirborneRoute(current, frame.id, command));
        else setState((current) => {
          const route = current.deployment?.drafts[frame.id]?.route ?? planned;
          return updateDraft(current, frame.id, {
            target, recovery,
            route: command.type === "RESET" ? undefined : editFlightPlan(route, command, false),
          });
        });
      },
      controls: <>
        <section className="panel-section mission-status">
          <span className="section-kicker">{copy.control.kicker}</span><h2>{label(mission.title)}</h2>
          {result && <p role="status" className="fleet-result">{result.success ? t("行动完成", "Operation complete") : t("行动未完成，进展已保留", "Operation incomplete. Progress retained.")}</p>}
          {scaleClock !== undefined && <p className="hint">{t("剩余行动时间", "WINDOW REMAINING")} {scaleClock} {copy.common.secondsUnit}</p>}
          <div className="button-row">
            {!running && <button className="primary-button return-network-button" type="button"
              onClick={() => setState((current) => current.action ? current : {
                ...current, deployment: undefined, result: current.result && { ...current.result, dismissed: true },
              })}>{copy.control.returnNetwork}</button>}
            {!running && !result && <button className="secondary-button" type="button" onClick={() => setState((current) => start(current, mission.id))}>
              {t("开启行动窗口", "OPEN OPERATION WINDOW")}</button>}
            {running && <button className="secondary-button" type="button" disabled={action?.ending}
              onClick={() => setState(endAction)}>{t("结束行动并回收", "END WINDOW AND RECOVER")}</button>}
          </div>
        </section>
        <CollapsibleSection title={t("机队部署", "FLEET DEPLOYMENT")} meta={state.frames.filter(({ flight }) => flight).length + "/4"}>
          <div className="fleet-pick">
            {state.frames.map((item) => <button key={item.id} type="button" aria-pressed={item.id === frame.id}
              onClick={() => selectAircraft(item.id)}>{item.id} · {label(phases[item.phase])}</button>)}
          </div>
          <p className="hint">{label(sites[frame.flight?.origin ?? frame.base].title)}</p>
          {!result && frame.flight && <div className="fleet-form"><label>{t("改派回收基地", "CHANGE RECOVERY BASE")}
            <select value={frame.flight.recovery} onChange={(event) => {
              const to = event.currentTarget.value as BaseId;
              setState((current) => reassignRecovery(current, frame.id, to));
            }}>
              {baseIds.map((id) => <option key={id} value={id}
                disabled={id !== frame.flight?.recovery && (!state.bases[id].active || !recoveryAvailable(state, frame, id))}>
                {label(sites[id].title)}</option>)}
            </select>
          </label></div>}
          {!result && !frame.flight && frame.phase === "ready" && <div className="fleet-form">
            <label>{t("行动目标", "OBJECTIVE")}<select value={target}
              onChange={(event) => saveDraft({ target: event.currentTarget.value, recovery: draft?.recovery })}>
              {choices.map((object) => <option key={object.id} value={object.id}>{label(object.title)}</option>)}
              {!targetAvailable && <option value={target} disabled>{designated ? label(designated.title) : target}</option>}
              <option value="">{t("仅转场", "TRANSFER ONLY")}</option>
            </select></label>
            {!targetAvailable && <p className="hint" role="status">{t("原定目标已完成，请选择新目标。", "Objective completed. Choose a new assignment.")}</p>}
            <label>{t("回收基地", "RECOVERY BASE")}<select value={recovery ?? ""}
              onChange={(event) => saveDraft({ target, recovery: event.currentTarget.value as BaseId })}>
              {!recovery && <option value="">{t("无可用回收位", "NO RECOVERY SLOT")}</option>}
              {baseIds.map((id) => <option key={id} value={id} disabled={!validBase(id)}>
                {label(sites[id].title)}{pending(id) ? t("（待启用）", " (CONDITIONAL)") : ""}</option>)}
            </select></label>
            {recovery && !recoveryAvailableNow && <p className="hint" role="status">{t("原定回收基地当前不可用。", "Planned recovery base unavailable.")}</p>}
            <button className="primary-button" type="button" disabled={!canDispatch} onClick={() => {
              if (!recovery) return;
              setState((current) => {
                const started = current.action ? current : start(current, mission.id);
                const dispatched = dispatch(started, frame.id, target, recovery, planned);
                return dispatched === started ? current : dispatched;
              });
            }}>{t("派遣 ", "DISPATCH ") + frame.id}</button>
            <button className="secondary-button" type="button" disabled={!editable}
              onClick={() => saveDraft({ target, recovery })}>{copy.control.resetRoute}</button>
          </div>}
          {frame.phase === "waiting" && state.bases[frame.base].stock === 0 && <p className="hint">{t("当地暂无保障包", "NO LOCAL SERVICE PACKS")}</p>}
        </CollapsibleSection>
      </>,
      telemetry: <>
        <CollapsibleSection title={t("基地与保障", "BASES AND SERVICE")}>{basePanel}</CollapsibleSection>
        <CollapsibleSection title={t("区域情报", "SECTOR REPORTS")} defaultExpanded={false}>
          {(["east", "west"] as const).map((id) => {
            const verified = state.reports[id];
            return <p key={id} className="hint">{id === "east" ? t("东区", "EAST") : t("西区", "WEST")} · {
              verified === undefined ? t("未核实", "UNVERIFIED") : state.used - verified > 2 ? t("报告已过期", "REPORT EXPIRED") : t("已核实", "VERIFIED")}</p>;
          })}
        </CollapsibleSection>
      </>,
    };
  }

  return <FleetTerminal chapter="F-35B" subtitle={t("海军陆战队联合席位 · 前进基地指挥", "U.S. MARINE CORPS · FORWARD BASE COMMAND")}
    seed={state.seed} running={running} speed={speed} onSpeed={setSpeed} view={view} onReset={(seed) => {
      if (state.used && !window.confirm(t("开始新的行动序列？", "Start a new campaign?"))) return;
      setState(freshCampaign(seed || "CROSSWIND"));
      setSelected("east-open");
    }} network={<CampaignNetwork nodes={nodes} edges={edges} selectedId={selected} onSelect={(id) => setSelected(id as MissionId)}
      resources={<>
        <span>{t("剩余行动时段", "WINDOWS REMAINING")} <strong>{maxWindows - state.used}/{maxWindows}</strong></span>
        <span>{t("后方保障包", "MAIN BASE PACKS")} <strong>{state.bases.rear.stock}</strong></span>
        {status !== "running" && <span>{status === "won" ? t("战役完成", "CAMPAIGN COMPLETE") : t("战役终止", "CAMPAIGN ENDED")}</span>}
      </>}
      preview={<>
        <span className="section-kicker">{copy.campaign.previewKicker}</span><h3>{label(mission.title)}</h3>
        <p>{label(mission.brief)}</p><p>{label(mission.benefit)}</p>
        <button className="primary-button" type="button" disabled={!available(state, selected)}
          onClick={() => setState((current) => prepare(current, selected))}>{copy.campaign.planMission}</button>
        {basePanel}
      </>}
    />} />;
}

createRoot(document.getElementById("root")!).render(<StrictMode><I18nProvider chapterTitle={chapterTitle}><ViewportScaler responsive><App /></ViewportScaler></I18nProvider></StrictMode>);
