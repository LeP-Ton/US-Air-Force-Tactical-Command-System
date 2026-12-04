import { useEffect, useRef, useState } from "react";
import type { Dispatch, ReactNode, SetStateAction } from "react";
import type { Caption, Point } from "@usaf/sim-core";

const languageKey = "usaf-terminal:language";
export type Language = "zh" | "en";

function readLocal<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) as T : fallback;
  } catch {
    return fallback;
  }
}

function writeLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 存储不可用时，终端仍继续运行。
  }
}

export function useTerminalLanguage() {
  const [language, setLanguage] = useState<Language>(() => readLocal<string>(languageKey, "zh") === "en" ? "en" : "zh");
  useEffect(() => {
    document.documentElement.lang = language === "zh" ? "zh-CN" : "en";
    writeLocal(languageKey, language);
  }, [language]);
  const t = (zh: string, en: string) => language === "zh" ? zh : en;
  const caption = (label: Caption) => t(...label);
  return { language, setLanguage, t, caption };
}

export function useSavedState<T>(
  key: string,
  create: () => T,
  valid: (value: unknown) => value is T,
) {
  const [state, setState] = useState<T>(() => {
    const value = readLocal<{ version?: number; state?: unknown } | null>(key, null);
    return value?.version === 1 && valid(value.state) ? value.state : create();
  });
  useEffect(() => writeLocal(key, { version: 1, state }), [key, state]);
  return [state, setState] as const;
}

export function useClock<T>(
  running: boolean,
  paused: boolean,
  fast: boolean,
  setState: Dispatch<SetStateAction<T>>,
  tick: (state: T) => T,
) {
  useEffect(() => {
    if (!running || paused) return;
    const id = window.setInterval(() => setState(tick), fast ? 220 : 650);
    return () => window.clearInterval(id);
  }, [fast, paused, running, setState, tick]);
}

export function revealCommandPanel(id: string) {
  if (!window.matchMedia("(max-width: 680px)").matches) return;
  requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: "start" }));
}

export function homeHref() {
  if (!import.meta.env.DEV) return "../";
  return window.location.pathname.startsWith("/apps/") ? "../../" : undefined;
}

interface TerminalHeaderProps {
  chapter: string;
  title: string;
  subtitle: string;
  homeLabel: string;
  language: Language;
  setLanguage: (language: Language) => void;
  controls?: ReactNode;
}

export function TerminalHeader({ chapter, title, subtitle, homeLabel, language, setLanguage, controls }: TerminalHeaderProps) {
  const href = homeHref();
  return (
    <header className="terminal-header">
      <div className="terminal-identity">
        <div className="insignia" aria-hidden="true">{chapter}</div>
        <div><h1>{title}</h1><p>{subtitle}</p></div>
      </div>
      <div className="header-actions">
        {controls}
        <div className="button-group" aria-label="Language / 语言">
          <button type="button" aria-pressed={language === "zh"} onClick={() => setLanguage("zh")}>简</button>
          <button type="button" aria-pressed={language === "en"} onClick={() => setLanguage("en")}>EN</button>
        </div>
        {href && <a className="terminal-button" href={href}>{homeLabel} ↗</a>}
      </div>
    </header>
  );
}

export function Panel({ title, children, aside, id }: { title: string; children: ReactNode; aside?: ReactNode; id?: string }) {
  return (
    <section className="terminal-panel" id={id}>
      <div className="panel-heading"><h2>{title}</h2>{aside}</div>
      <div className="panel-body">{children}</div>
    </section>
  );
}

export function Metrics({ items }: { items: { label: string; value: ReactNode; note?: string }[] }) {
  return (
    <dl className="metrics">
      {items.map(({ label, value, note }) => (
        <div className="metric" key={label}><dt>{label}</dt><dd>{value}</dd>{note && <span>{note}</span>}</div>
      ))}
    </dl>
  );
}

export function ClockControls({
  paused, fast, setPaused, setFast, step, t,
}: {
  paused: boolean; fast: boolean; setPaused: (value: boolean) => void; setFast: (value: boolean) => void;
  step: () => void; t: (zh: string, en: string) => string;
}) {
  return (
    <div className="button-group">
      <button type="button" aria-pressed={paused} onClick={() => setPaused(!paused)}>
        {paused ? t("继续", "Resume") : t("暂停", "Pause")}
      </button>
      {!paused && <button type="button" onClick={() => setFast(!fast)} aria-label={t("时间倍率", "Time multiplier")}>{fast ? "3×" : "1×"}</button>}
      {paused && <button type="button" onClick={step}>{t("推进一拍", "Step")}</button>}
    </div>
  );
}

export type Marker = {
  id: string;
  point: Point;
  kind: "base" | "objective" | "frame";
  tone?: "active" | "idle" | "done";
  label?: string;
};

export interface Line {
  from: Point;
  to: Point;
  style: "flight" | "supply";
}

export interface FieldProps {
  name: string;
  markers: readonly Marker[];
  lines?: readonly Line[];
  rings?: readonly { point: Point; radius: number; intensity: number }[];
}

const outline = [
  { x: 0, y: 8 }, { x: 17, y: 11 }, { x: 21, y: 22 }, { x: 40, y: 27 },
  { x: 44, y: 16 }, { x: 62, y: 19 }, { x: 73, y: 10 }, { x: 100, y: 16 },
  { x: 100, y: 71 }, { x: 89, y: 72 }, { x: 84, y: 85 }, { x: 67, y: 88 },
  { x: 59, y: 96 }, { x: 32, y: 94 }, { x: 21, y: 86 }, { x: 0, y: 89 },
] as const;

function drawField(canvas: HTMLCanvasElement, fields: FieldProps) {
  const { width, height } = canvas.getBoundingClientRect();
  if (width === 0 || height === 0) return;
  const scale = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(scale * width);
  canvas.height = Math.round(scale * height);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.scale(scale, scale);
  const margin = Math.min(25, width / 12);
  const mapWidth = width - 2 * margin;
  const mapHeight = height - 2 * margin;
  const x = (point: Point) => margin + point.x / 100 * mapWidth;
  const y = (point: Point) => margin + point.y / 100 * mapHeight;

  const glow = ctx.createRadialGradient(width * 0.56, height * 0.44, 0, width * 0.52, height * 0.57, width * 0.72);
  glow.addColorStop(0, "#172e32");
  glow.addColorStop(1, "#0b1519");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.beginPath();
  for (const point of outline) ctx.lineTo(x(point), y(point));
  ctx.closePath();
  ctx.fillStyle = "#203438";
  ctx.strokeStyle = "#4a6263";
  ctx.lineWidth = 1;
  ctx.fill();
  ctx.stroke();
  ctx.clip();
  for (let i = 0; i < 10; i += 1) {
    ctx.beginPath();
    ctx.moveTo(0, i * 33 + 8);
    ctx.bezierCurveTo(width * 0.34, i * 32 - 65, width * 0.61, i * 32 + 95, width, i * 34 - 15);
    ctx.strokeStyle = "#345055";
    ctx.stroke();
  }
  ctx.restore();

  ctx.strokeStyle = "#7faaa829";
  ctx.fillStyle = "#78989a";
  ctx.font = "9px monospace";
  for (let fraction = 0; fraction <= 100; fraction += 10) {
    ctx.beginPath();
    ctx.moveTo(x({ x: fraction, y: 0 }), margin);
    ctx.lineTo(x({ x: fraction, y: 0 }), height - margin);
    ctx.moveTo(margin, y({ x: 0, y: fraction }));
    ctx.lineTo(width - margin, y({ x: 0, y: fraction }));
    ctx.stroke();
    if (fraction % 20 === 0) {
      ctx.fillText(String(fraction).padStart(2, "0"), x({ x: fraction, y: 0 }) - 5, 14);
      ctx.fillText(String(100 - fraction).padStart(2, "0"), 3, y({ x: 0, y: fraction }) + 3);
    }
  }
  for (const ring of fields.rings ?? []) {
    ctx.beginPath();
    ctx.arc(x(ring.point), y(ring.point), ring.radius * mapWidth / 100, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(227, 169, 105, " + (0.025 * ring.intensity) + ")";
    ctx.strokeStyle = "rgba(227, 169, 105, " + (0.15 * ring.intensity) + ")";
    ctx.fill();
    ctx.stroke();
  }

  for (const line of fields.lines ?? []) {
    ctx.beginPath();
    ctx.lineWidth = line.style === "supply" ? 2 : 1;
    ctx.setLineDash(line.style === "supply" ? [3, 5] : [7, 5]);
    ctx.strokeStyle = line.style === "supply" ? "#69ddae9c" : "#b8f2e281";
    ctx.moveTo(x(line.from), y(line.from));
    ctx.lineTo(x(line.to), y(line.to));
    ctx.stroke();
  }
  ctx.lineWidth = 1;
  ctx.setLineDash([]);

  // 停场标记与航线分开绘制，飞机始终显示在其他标记上层。
  const markers = [...fields.markers].sort((a, b) => Number(a.kind === "frame") - Number(b.kind === "frame"));
  for (const marker of markers) {
    const color = marker.tone === "idle" || marker.tone === "done" ? "#8aa2a1" :
      marker.kind === "objective" ? "#f7bc7a" : "#8de4ce";
    const mx = x(marker.point);
    const my = y(marker.point);
    const half = marker.kind === "frame" ? 5 : 8;
    ctx.beginPath();
    if (marker.kind === "base") ctx.rect(mx - half, my - half, 2 * half, 2 * half);
    else if (marker.kind === "objective") {
      ctx.moveTo(mx, my - half);
      ctx.lineTo(mx + half, my);
      ctx.lineTo(mx, my + half);
      ctx.lineTo(mx - half, my);
      ctx.closePath();
    } else {
      ctx.moveTo(mx, my - half - 2);
      ctx.lineTo(mx + half + 2, my + half);
      ctx.lineTo(mx, my + half - 2);
      ctx.lineTo(mx - half - 2, my + half);
      ctx.closePath();
    }
    ctx.fillStyle = marker.kind === "frame" ? color : "#102126";
    ctx.strokeStyle = color;
    ctx.fill();
    ctx.stroke();
    const label = marker.label ?? marker.id;
    ctx.font = "600 11px monospace";
    ctx.textAlign = mx > width * 0.81 ? "right" : "left";
    ctx.strokeStyle = "#0a1518";
    ctx.lineWidth = 4;
    const labelX = mx > width * 0.81 ? mx - half - 5 : mx + half + 5;
    ctx.strokeText(label, labelX, my + 4);
    ctx.fillStyle = color;
    ctx.fillText(label, labelX, my + 4);
    ctx.lineWidth = 1;
  }
}

export function OperationsField(props: FieldProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const frame = useRef(props);
  useEffect(() => {
    frame.current = props;
    if (canvas.current) drawField(canvas.current, props);
  }, [props]);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const observer = new ResizeObserver(() => drawField(element, frame.current));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return <canvas className="operations-field" ref={canvas} role="img" aria-label={props.name} />;
}

export function Feed({ title, entries, empty }: { title: string; entries: readonly string[]; empty: string }) {
  return (
    <section className="event-feed">
      <h3>{title}</h3>
      {entries.length ? <ol>{entries.map((entry, index) => <li key={entry + index}>{entry}</li>)}</ol> : <p>{empty}</p>}
    </section>
  );
}
