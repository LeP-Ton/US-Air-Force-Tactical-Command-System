import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { position } from "@usaf/sim-core";
import type { Caption } from "@usaf/sim-core";
import {
  ClockControls, Feed, Metrics, OperationsField, Panel, revealCommandPanel, TerminalHeader, useClock, useSavedState, useTerminalLanguage,
} from "@usaf/terminal";
import type { Line, Marker } from "@usaf/terminal";
import "@usaf/terminal/style.css";
import {
  available, baseIds, campaignStatus, capacityUsed, dispatch, endAction, freshCampaign, healthOf, maxWindows, missionFor,
  missions, reassignRecovery, recoveryAvailable, scheduleDelivery, sites, start, tick, ticksLeft,
} from "./game";
import type { Airframe, BaseId, MissionId, State } from "./game";

const saveKey = "usaf:f35b:campaign";
const phases: Record<Airframe["phase"], Caption> = {
  ready: ["待命", "Ready"], outbound: ["出动中", "Outbound"], returning: ["回收中", "Recovering"],
  waiting: ["等待整备", "Queued"], servicing: ["整备中", "Servicing"], lost: ["损失", "Lost"],
};
const requirements: Partial<Record<MissionId, Caption>> = {
  "east-link": ["需启用东基地", "Requires East base"],
  "west-link": ["需启用西基地", "Requires West base"],
  "east-survey": ["需启用东基地", "Requires East base"],
  "west-service": ["需启用西基地", "Requires West base"],
  final: ["需开通至少一条前进保障线", "Requires one forward supply connection"],
  redeploy: ["需启用至少一个前进基地", "Requires one forward base"],
};

function valid(value: unknown): value is State {
  if (!value || typeof value !== "object") return false;
  const state = value as Partial<State>;
  return typeof state.seed === "string" && typeof state.used === "number" && Array.isArray(state.frames) &&
    Array.isArray(state.completed) && Array.isArray(state.log) && !!state.integrity && !!state.deliveries &&
    !!state.reports && baseIds.every((id) => !!state.bases?.[id]) &&
    (state.action === null || (!!state.action && Array.isArray(state.action.restricted) &&
      missions.some((item) => item.id === state.action?.mission)));
}

type Translator = (zh: string, en: string) => string;

function SortieOrder({
  state, frame, t, caption, onDispatch, onReassign,
}: {
  state: State;
  frame: Airframe;
  t: Translator;
  caption: (label: Caption) => string;
  onDispatch: (objective: string, recovery: BaseId) => void;
  onReassign: (recovery: BaseId) => void;
}) {
  const [assigned, setAssigned] = useState<string>();
  const [destination, setDestination] = useState<BaseId>();
  const action = state.action!;
  const mission = missionFor(action.mission);
  const remaining = mission.objectives.filter((spec) => healthOf(state, mission.id, spec) > 0);
  const verification = !remaining.length && action.returned === 0 ? mission.objectives[0] : undefined;
  const targets = verification ? [verification] : remaining;
  const preferred = mission.reward.kind === "open" ? mission.reward.base : frame.base;
  const target = assigned !== undefined && (!assigned || targets.some((spec) => spec.id === assigned))
    ? assigned : targets[0]?.id ?? "";
  const validBase = (id: BaseId) => recoveryAvailable(state, frame, id) &&
    (Boolean(target) || (id !== frame.base && state.bases[id].active));
  const recovery = [destination, preferred, ...baseIds].find((id): id is BaseId => !!id && validBase(id));
  const flight = frame.flight;

  if (flight) {
    return (
      <div className="row-controls">
        <span className="muted">{t("起飞基地", "Departure")} · {caption(sites[flight.origin].title)}</span>
        <label>{t("改派回收基地", "Change recovery")}
          <select value={flight.recovery} onChange={(event) => onReassign(event.currentTarget.value as BaseId)}>
            {baseIds.map((id) => <option key={id} value={id}
              disabled={id !== flight.recovery && (!state.bases[id].active || !recoveryAvailable(state, frame, id))}>
              {caption(sites[id].title)}
            </option>)}
          </select>
        </label>
      </div>
    );
  }

  if (frame.phase !== "ready") {
    const base = state.bases[frame.base];
    return <p className="muted">
      {frame.phase === "lost" ? t("飞机已从机队中移除。", "The aircraft has been removed from the fleet.") :
        action.restricted.includes(frame.base) ? t("当前基地整备受限。", "Service is restricted at this base.") :
        frame.phase === "waiting" && base.stock === 0 ? t("当地缺少保障包。", "No local service packs remain.") :
        t("等待当地整备完成。", "Awaiting local service.")}
    </p>;
  }

  return (
    <div className="row-controls">
      <label>{t("行动目标", "Objective")}
        <select value={target} onChange={(event) => setAssigned(event.currentTarget.value)} disabled={action.ending}>
          {targets.map((spec) => <option value={spec.id} key={spec.id}>{caption(spec.title)}{verification ? t("（复核）", " (verify)") : ""}</option>)}
          <option value="">{t("仅转场", "Transfer only")}</option>
        </select>
      </label>
      <label>{t("回收基地", "Recovery base")}
        <select value={recovery ?? ""} onChange={(event) => setDestination(event.currentTarget.value as BaseId)} disabled={action.ending}>
          {!recovery && <option value="">{t("无可用回收位", "No available recovery slot")}</option>}
          {baseIds.map((id) => <option key={id} value={id} disabled={!validBase(id)}>
            {caption(sites[id].title)}{!state.bases[id].active && validBase(id) ? t("（待启用）", " (conditional)") : ""}
          </option>)}
        </select>
      </label>
      <button className="primary" type="button" disabled={!recovery || action.ending}
        onClick={() => recovery && onDispatch(target, recovery)}>
        {t("派遣 " + frame.id, "Dispatch " + frame.id)}
      </button>
    </div>
  );
}

function App() {
  const { language, setLanguage, t, caption } = useTerminalLanguage();
  const [state, setState] = useSavedState(saveKey, freshCampaign, valid);
  const [selected, setSelected] = useState<MissionId>(state.action?.mission ?? state.result?.mission ?? "east-open");
  const [airframeId, setAirframeId] = useState("B-01");
  const [paused, setPaused] = useState(false);
  const [fast, setFast] = useState(false);
  const [seedInput, setSeedInput] = useState(state.seed);
  const action = state.action;
  const mission = missionFor(action?.mission ?? selected);
  const frame = state.frames.find((item) => item.id === airframeId) ?? state.frames[0];
  const status = campaignStatus(state);
  const usableBases = baseIds.filter((id) => state.bases[id].active).length;
  useClock(Boolean(action), paused, fast, setState, tick);
  useEffect(() => {
    document.title = language === "zh" ? "F-35B 战术指挥系统" : "F-35B Tactical Command System";
  }, [language]);

  const markers: Marker[] = [
    ...baseIds.map((id): Marker => ({
      id, point: sites[id].point, kind: "base", tone: state.bases[id].active ? "active" : "idle",
      label: id === "rear" ? t("后方", "MAIN") : id === "east" ? t("东基地", "EAST") : t("西基地", "WEST"),
    })),
    ...mission.objectives.map((spec): Marker => ({
      id: spec.id, point: spec.point, kind: "objective", tone: healthOf(state, mission.id, spec) <= 0 ? "done" : "active",
    })),
  ];
  const lines: Line[] = baseIds.filter((id) => state.bases[id].linked)
    .map((id) => ({ from: sites.rear.point, to: sites[id].point, style: "supply" }));
  for (const [index, aircraft] of state.frames.entries()) {
    if (!aircraft.flight) continue;
    const point = position(aircraft.flight.leg);
    markers.push({ id: aircraft.id, point: { ...point, y: point.y + index * 1.2 }, kind: "frame" });
    lines.push({ from: point, to: aircraft.flight.leg.to, style: "flight" });
  }
  const rings = mission.objectives.flatMap((spec) => {
    const verifiedAt = state.reports[spec.area];
    if (verifiedAt === undefined || state.used - verifiedAt > 2) return [];
    return [{ point: spec.point, radius: 5 + spec.pressure * 2, intensity: spec.pressure }];
  });

  function openWindow() {
    revealCommandPanel("fleet-orders");
    setState((current) => start(current, selected));
    setPaused(false);
    const ready = state.frames.find((item) => item.phase === "ready");
    if (ready) setAirframeId(ready.id);
  }

  function newCampaign() {
    if (state.used && !window.confirm(t("开始新的行动序列？当前进度将被替换。", "Start a new campaign and replace current progress?"))) return;
    setState(freshCampaign(seedInput.trim().slice(0, 36) || "CROSSWIND"));
    setSelected("east-open");
    setAirframeId("B-01");
  }

  return (
    <main className="terminal-shell">
      <TerminalHeader chapter="F-35B" title={t("F-35B 战术指挥系统", "F-35B Tactical Command System")}
        subtitle={t("海军陆战队联合席位 · 分布式基地指挥", "Marine Corps joint station · Forward base command")}
        homeLabel={t("系列入口", "Series home")} language={language} setLanguage={setLanguage}
        controls={action && <ClockControls paused={paused} fast={fast} setPaused={setPaused} setFast={setFast} step={() => setState(tick)} t={t} />}
      />
      <Metrics items={[
        { label: t("可用基地", "Active bases"), value: usableBases + " / " + baseIds.length },
        { label: t("剩余行动时段", "Windows remaining"), value: maxWindows - state.used + " / " + maxWindows,
          note: action ? t("本次剩余 ", "Current window ") + ticksLeft(action) + t(" 拍", " ticks") : undefined },
        { label: t("后方保障包", "Main base packs"), value: state.bases.rear.stock },
        { label: t("行动状态", "Status"), value: status === "won" ? t("战役完成", "Campaign complete") :
          status === "lost" ? t("战役终止", "Campaign ended") : action?.ending ? t("回收中", "Recovering") :
            action ? t("执行中", "In progress") : t("部署规划", "Planning") },
      ]} />
      {state.result && !action && (
        <p role="status" className={"result" + (state.result.success ? "" : " warning")}>
          {caption(missionFor(state.result.mission).title)} · {state.result.success ? t("行动完成", "Operation complete") :
            t("行动未完成，已取得的进展保留", "Operation incomplete. Progress retained.")}
          {" · "}{t("回收次数", "Recoveries")} {state.result.returned}
        </p>
      )}

      <div className="workspace" data-active={Boolean(action)}>
        <div className="stack">
          <Panel title={t("战区任务网络", "Theater mission network")}>
            <div className="mission-list">
              {missions.map((node) => {
                const current = action?.mission === node.id;
                const done = state.completed.includes(node.id);
                return <button className="mission-button" key={node.id} type="button" disabled={!!action}
                  aria-pressed={mission.id === node.id} onClick={() => setSelected(node.id)}>
                  <strong>{caption(node.title)}</strong>
                  <span>{done ? t("完成", "Done") : current ? t("执行中", "Active") :
                    available(state, node.id) ? t("可选", "Ready") : t("锁定", "Locked")}</span>
                </button>;
              })}
            </div>
            <div className="mission-brief">
              <p>{caption(mission.brief)}</p>
              <p className="reward">{caption(mission.benefit)}</p>
              {!action && !available(state, selected) && !state.completed.includes(selected) && requirements[selected] &&
                <p className="notice">{caption(requirements[selected]!)}</p>}
              {action ? <button type="button" className="danger" disabled={action.ending}
                onClick={() => setState(endAction)}>{t("结束行动并回收", "End operation and recover")}</button> :
                <button type="button" className="primary" disabled={!available(state, selected)}
                  onClick={openWindow}>{t("开启行动窗口", "Open operation window")}</button>}
            </div>
          </Panel>
          <Panel title={t("区域情报", "Sector reports")}>
            <div className="command-status">
              {(["east", "west"] as const).map((id) => {
                const verifiedAt = state.reports[id];
                return <span key={id}>{id === "east" ? t("东区", "East") : t("西区", "West")} · {
                  verifiedAt === undefined ? t("未经核实", "Unverified") :
                    state.used - verifiedAt > 2 ? t("活动报告已过期", "Activity report expired") :
                      t("第 " + verifiedAt + " 时段已核实", "Verified in window " + verifiedAt)}</span>;
              })}
            </div>
          </Panel>
        </div>

        <section className="terminal-panel map-panel" aria-label={t("战区态势", "Theater picture")}>
          <div className="panel-heading"><h2>{caption(mission.title)}</h2>
            <span>{action ? "T+" + String(action.tick).padStart(2, "0") : t("部署预览", "Preview")}</span>
          </div>
          <div className="panel-body">
            <OperationsField name={t("基地、前进保障线和飞行状态", "Bases, supply connections and flights")}
              markers={markers} lines={lines} rings={rings} />
            <div className="map-caption">
              <span>{t("□ 基地 · ◇ 目标 · ▲ 飞机", "□ Base · ◇ Objective · ▲ Aircraft")}</span>
              <span>{t("绿色虚线 · 补给线", "Green dotted · Supply")}</span>
            </div>
            <Feed title={t("战区记录", "Theater activity")} entries={state.log.map(caption)} empty={t("等待首个行动窗口", "Awaiting the first operation window")} />
          </div>
        </section>

        <div className="stack commands">
          <Panel id="fleet-orders" title={t("机队部署", "Fleet deployment")}>
            <div className="button-group" aria-label={t("选择飞机", "Select aircraft")}>
              {state.frames.map((item) => <button key={item.id} type="button" aria-pressed={item.id === frame.id}
                onClick={() => setAirframeId(item.id)}>{item.id}</button>)}
            </div>
            <div className="frame-row order-card">
              <div className="row-heading"><h3>{frame.id} · {caption(phases[frame.phase])}</h3><span>{frame.condition}/3</span></div>
              {!frame.flight && frame.phase !== "lost" && <p className="muted">{caption(sites[frame.base].title)}</p>}
              {action && <SortieOrder key={frame.id + action.mission} state={state} frame={frame} t={t} caption={caption}
                onDispatch={(target, recovery) => setState((current) => dispatch(current, frame.id, target, recovery))}
                onReassign={(recovery) => setState((current) => reassignRecovery(current, frame.id, recovery))} />}
            </div>
          </Panel>
          <Panel title={t("基地与保障", "Bases and service")}>
            <div className="rows">
              {baseIds.map((id) => {
                const base = state.bases[id];
                const delivering = id === "rear" ? 0 : state.deliveries[id];
                const restricted = action ? action.restricted.includes(id) : base.activity >= 3;
                return <article className="base-row" key={id}>
                  <div className="row-heading"><h3>{caption(sites[id].title)}</h3>
                    <span>{base.active ? t("可回收", "Recovery open") : t("待启用", "Closed")}</span></div>
                  {base.active && <>
                    <div className="muted">{t("驻机与预约", "Parked + reserved")} {capacityUsed(state, id)}/{sites[id].capacity}
                      {" · "}{t("整备", "Bays")} {base.bays}{" · "}{t("库存", "Stock")} {base.stock}</div>
                    {restricted && <p className="notice">{action ? t("本窗口整备受限", "Service restricted this window") :
                      t("下窗口整备受限", "Service restricted next window")}</p>}
                    {id !== "rear" && base.linked && <div className="row-controls">
                      {delivering > 0 && <span className="row-value">{t("待到货", "Scheduled")} {delivering}</span>}
                      <button type="button" disabled={!!action || status !== "running" || delivering >= 2 || state.bases.rear.stock <= 0}
                        onClick={() => setState((current) => scheduleDelivery(current, id))}>
                        {t("预拨 1 包保障", "Schedule 1 pack")}
                      </button>
                    </div>}
                  </>}
                </article>;
              })}
            </div>
          </Panel>
          {mission.objectives.length > 0 && <Panel title={t("目标进度", "Objectives")}>
            {mission.objectives.map((spec) => {
              const remaining = healthOf(state, mission.id, spec);
              return <div className="objective-row" key={spec.id}>
                <div className="objective-name"><b>{spec.id}</b> {caption(spec.title)}</div>
                <span className="objective-status"><progress value={remaining} max={spec.strength} aria-label={caption(spec.title)} />
                  {remaining}/{spec.strength}</span>
              </div>;
            })}
          </Panel>}
        </div>
      </div>
      {!action && <div className="foot-controls">
        <label htmlFor="operation-code">{t("行动代码", "Operation code")}</label>
        <input id="operation-code" value={seedInput} maxLength={36} onChange={(event) => setSeedInput(event.currentTarget.value)} />
        <button type="button" onClick={newCampaign}>{t("新行动序列", "New campaign")}</button>
      </div>}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
