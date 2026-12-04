import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { position } from "@usaf/sim-core";
import type { Caption } from "@usaf/sim-core";
import {
  ClockControls, Feed, Metrics, OperationsField, Panel, revealCommandPanel, TerminalHeader, useClock, useSavedState, useTerminalLanguage,
} from "@usaf/terminal";
import type { Line, Marker } from "@usaf/terminal";
import "@usaf/terminal/style.css";
import { available, frameIds, freshCampaign, home, missionFor, missions, recall, start, tick, updateOrder } from "./game";
import type { Frame, FrameId, MissionId, State } from "./game";

const saveKey = "usaf:f35a:campaign";
const phases: Record<Frame["phase"], Caption> = {
  ready: ["待命", "Ready"], outbound: ["出动中", "Outbound"], returning: ["返航中", "Returning"],
  waiting: ["等待整备", "Queued"], servicing: ["整备中", "Servicing"], lost: ["损失", "Lost"],
};

function valid(value: unknown): value is State {
  if (!value || typeof value !== "object") return false;
  const state = value as Partial<State>;
  return Array.isArray(state.completed) && typeof state.seed === "string" && typeof state.bays === "number" &&
    typeof state.quality === "number" && typeof state.fullView === "boolean" &&
    (state.operation === null || (!!state.operation && Array.isArray(state.operation.frames) &&
      Array.isArray(state.operation.log) && missions.some((item) => item.id === state.operation?.mission)));
}

function App() {
  const { language, setLanguage, t, caption } = useTerminalLanguage();
  const [state, setState] = useSavedState(saveKey, freshCampaign, valid);
  const [selected, setSelected] = useState<MissionId>(state.operation?.mission ?? state.result?.mission ?? "survey");
  const [assigned, setAssigned] = useState<FrameId[]>(["A-01", "A-02"]);
  const [seedInput, setSeedInput] = useState(state.seed);
  const [paused, setPaused] = useState(false);
  const [fast, setFast] = useState(false);

  const op = state.operation;
  const mission = missionFor(op?.mission ?? selected);
  const won = state.completed.includes("final");
  const fullView = state.quality === 100 && state.fullView;

  useClock(Boolean(op), paused, fast, setState, tick);
  useEffect(() => {
    document.title = language === "zh" ? "F-35A 战术指挥系统" : "F-35A Tactical Command System";
  }, [language]);

  const markers: Marker[] = [
    { id: "BASE", point: home, kind: "base", label: t("主基地", "HOME") },
    ...mission.objectives.map((spec): Marker => ({
      id: spec.id, point: spec.point, kind: "objective",
      tone: op?.integrity[spec.id] === 0 ? "done" : "active",
    })),
  ];
  const lines: Line[] = [];
  for (const [index, frame] of (op?.frames ?? []).entries()) {
    if (!frame.leg) continue;
    const current = position(frame.leg);
    markers.push({ id: frame.id, point: { ...current, y: current.y + index * 1.2 }, kind: "frame" });
    lines.push({ from: current, to: frame.leg.to, style: "flight" });
  }
  const rings = fullView
    ? mission.objectives.map((spec) => ({ point: spec.point, radius: 5 + spec.pressure * 3, intensity: spec.pressure }))
    : [];
  const activeFrames = op?.frames.filter((frame) => frame.leg).length ?? 0;
  const service = op?.frames.filter((frame) => frame.phase === "servicing").length ?? 0;

  function openMission() {
    revealCommandPanel("sortie-orders");
    setState((current) => start(current, mission.id, assigned));
    setPaused(false);
  }

  function newCampaign() {
    if ((state.completed.length || state.result) && !window.confirm(t("开始新的行动序列？当前进度将被替换。", "Start a new campaign and replace current progress?"))) return;
    setState(freshCampaign(seedInput.trim().slice(0, 36) || "LIGHTNING"));
    setSelected("survey");
    setAssigned(["A-01", "A-02"]);
  }

  return (
    <main className="terminal-shell">
      <TerminalHeader chapter="F-35A" title={t("F-35A 战术指挥系统", "F-35A Tactical Command System")}
        subtitle={t("美国空军 · 机群出动指挥", "U.S. Air Force · Fleet sortie command")}
        homeLabel={t("系列入口", "Series home")} language={language} setLanguage={setLanguage}
        controls={op && <ClockControls paused={paused} fast={fast} setPaused={setPaused} setFast={setFast} step={() => setState(tick)} t={t} />}
      />
      <Metrics items={[
        { label: t("情报准确度", "Intel quality"), value: state.quality + "%", note: fullView ? t("全景已开启", "Full view active") : undefined },
        { label: t("在空飞机", "Airborne"), value: activeFrames + " / " + frameIds.length },
        { label: t("整备席位", "Service bays"), value: service + " / " + state.bays },
        { label: t("行动状态", "Status"), value: won ? t("战役完成", "Campaign complete") :
          op?.status === "recalling" ? t("回收中", "Recovering") : op ? t("执行中", "In progress") : t("任务规划", "Planning") },
      ]} />

      {state.result && !op && (
        <p role="status" className={"result" + (state.result.success ? "" : " warning")}>
          {caption(missionFor(state.result.mission).title)} · {state.result.success ? t("行动完成", "Operation complete") : t("行动未完成", "Operation incomplete")}
          {" · "}{t("回收次数", "Recoveries")} {state.result.recoveries}{" · "}{t("损失", "Losses")} {state.result.losses}
        </p>
      )}

      <div className="workspace" data-active={Boolean(op)}>
        <div className="stack">
          <Panel title={t("任务网络", "Mission network")}>
            <div className="mission-list">
              {missions.map((node) => {
                const done = state.completed.includes(node.id);
                const ready = available(state, node.id);
                const running = op?.mission === node.id;
                return (
                  <button type="button" className="mission-button" key={node.id} disabled={Boolean(op)}
                    aria-pressed={mission.id === node.id} onClick={() => setSelected(node.id)}>
                    <strong>{caption(node.title)}</strong><span>{done ? t("完成", "Done") : running ? t("执行中", "Active")
                      : ready ? t("可选", "Ready") : t("锁定", "Locked")}</span>
                  </button>
                );
              })}
            </div>
            <div className="mission-brief">
              <p>{caption(mission.brief)}</p>
              <p className="reward">{caption(mission.reward)}</p>
              {op ? (
                <button className="danger" type="button" disabled={op.status === "recalling"} onClick={() => setState(recall)}>
                  {t("停止出动并回收", "Stop sorties and recover")}
                </button>
              ) : (
                <button className="primary" type="button" disabled={!available(state, selected) || assigned.length === 0} onClick={openMission}>
                  {t("按编组出动", "Launch assigned flight")}
                </button>
              )}
            </div>
          </Panel>
          <Panel title={t("态势权限", "Intel display")}>
            <p className="muted">{state.quality < 100 ? t("情报任务可核实任务区报告。", "Intel operations refine sector reports.") :
              t("已获全景权限，可关闭威胁图层。", "Full intel granted. The threat layer is optional.")}</p>
            {state.quality === 100 && <label className="check">
              <input type="checkbox" checked={state.fullView}
                onChange={(event) => { const checked = event.currentTarget.checked; setState((current) => ({ ...current, fullView: checked })); }} />
              {t("显示全景图层", "Show full intel layer")}
            </label>}
          </Panel>
        </div>

        <section className="terminal-panel map-panel" aria-label={t("行动态势", "Operation picture")}>
          <div className="panel-heading"><h2>{caption(mission.title)}</h2><span>{op ? "T+" + String(op.tick).padStart(2, "0") : t("部署预览", "Preview")}</span></div>
          <div className="panel-body">
            <OperationsField name={t("出动航段、目标及主基地", "Sorties, objectives and the main base")} markers={markers} lines={lines} rings={rings} />
            <div className="map-caption"><span>{t("□ 主基地 · ◇ 目标 · ▲ 飞机", "□ Home · ◇ Objective · ▲ Aircraft")}</span>
              <span>{fullView ? t("全景态势", "Full intel") : t("估计态势", "Estimated picture")}</span>
            </div>
            <Feed title={t("行动记录", "Activity")} entries={(op?.log ?? []).map(caption)} empty={t("等待出动计划", "Awaiting sortie plan")} />
          </div>
        </section>

        <div className="stack commands">
          <Panel id="sortie-orders" title={op ? t("下一轮指令", "Next sortie orders") : t("出动编组", "Flight assignment")}>
            {op ? (
              <div className="rows">
                {op.frames.map((frame) => (
                  <article className="frame-row" key={frame.id}>
                    <div className="row-heading"><h3>{frame.id}</h3><span>{caption(phases[frame.phase])} · {frame.condition}/3</span></div>
                    {frame.phase !== "lost" && <div className="row-controls">
                      <label className="check"><input type="checkbox" disabled={op.status === "recalling"} checked={frame.order.repeat}
                        onChange={(event) => { const repeat = event.currentTarget.checked; setState((current) => updateOrder(current, frame.id, { repeat })); }} />
                        {t("整备后再次出动", "Relaunch after service")}
                      </label>
                      <label>{t("目标分配", "Objective")}
                        <select value={frame.order.target} disabled={op.status === "recalling"}
                          onChange={(event) => { const target = event.currentTarget.value; setState((current) => updateOrder(current, frame.id, { target })); }}>
                          <option value="">{t("自动分配剩余目标", "Assign remaining objective")}</option>
                          {mission.objectives.map((spec) => <option key={spec.id} value={spec.id} disabled={op.integrity[spec.id] <= 0}>{caption(spec.title)}</option>)}
                        </select>
                      </label>
                      <label>{t("出动节奏", "Sortie pace")}
                        <select value={frame.order.mode} disabled={op.status === "recalling"}
                          onChange={(event) => { const mode = event.currentTarget.value === "cautious" ? "cautious" : "normal";
                            setState((current) => updateOrder(current, frame.id, { mode })); }}>
                          <option value="normal">{t("标准", "Standard")}</option>
                          <option value="cautious">{t("稳健", "Cautious")}</option>
                        </select>
                      </label>
                    </div>}
                  </article>
                ))}
              </div>
            ) : (
              <div className="mission-brief">
                <div className="checkboxes">
                  {frameIds.map((id) => <label key={id}><input type="checkbox" checked={assigned.includes(id)}
                    onChange={(event) => { const enabled = event.currentTarget.checked;
                      setAssigned((current) => enabled ? [...current, id] : current.filter((value) => value !== id)); }} />{id}</label>)}
                </div>
                <p>{t("已选飞机按计划出动，其他飞机在基地待命。", "Selected aircraft launch on orders. Others remain on standby.")}</p>
              </div>
            )}
          </Panel>
          <Panel title={t("目标进度", "Objectives")}>
            {mission.objectives.map((spec, index) => {
              const remaining = op?.integrity[spec.id] ?? (state.completed.includes(mission.id) ? 0 : spec.integrity);
              const band = [t("低", "Low"), t("中", "Medium"), t("高", "High")][spec.pressure - 1];
              const report = fullView ? String(spec.pressure) : state.quality >= 70 || index === 0 ? band : t("未核", "Unknown");
              return <div className="objective-row" key={spec.id}>
                <div className="objective-name"><b>{spec.id}</b> {caption(spec.title)}<br /><span className="muted">{t("威胁评级", "Threat rating")} · {report}</span></div>
                <span className="objective-status"><progress value={remaining} max={spec.integrity} aria-label={caption(spec.title)} />
                  {remaining}/{spec.integrity}</span>
              </div>;
            })}
          </Panel>
        </div>
      </div>
      {!op && <div className="foot-controls">
        <label htmlFor="operation-code">{t("行动代码", "Operation code")}</label>
        <input id="operation-code" value={seedInput} maxLength={36} onChange={(event) => setSeedInput(event.currentTarget.value)} />
        <button type="button" onClick={newCampaign}>{t("新行动序列", "New campaign")}</button>
      </div>}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
