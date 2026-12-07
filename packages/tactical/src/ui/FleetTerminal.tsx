import { useState, type ReactNode } from "react";
import { useGameAudio } from "../audio/useGameAudio";
import type { MissionSession, Vector2 } from "../domain/types";
import type { GameAction } from "../game/gameReducer";
import { useI18n } from "../i18n/I18n";
import { TerminalTopbar } from "./TerminalTopbar";
import type { MapOverlay } from "./mapOverlay";
import type { MapElementSelection } from "./mapSelection";
import { MissionWorkspace, type FlightTelemetry } from "./workspaces/MissionWorkspace";

export interface FleetTacticalView {
  mission: MissionSession;
  overlay: MapOverlay;
  controls: ReactNode;
  telemetry?: ReactNode;
  flightTelemetry: FlightTelemetry;
  dispatch: (action: GameAction) => void;
  showBelief?: boolean;
  canUseAiDebug?: boolean;
  toggleBelief?: () => void;
  readOnly?: boolean;
  selectAircraft: (id: string) => void;
}

export function FleetTerminal({ chapter, subtitle, seed, onReset, running, speed, onSpeed, view, network }: {
  chapter: string;
  subtitle: string;
  seed: string;
  onReset: (seed: string) => void;
  running: boolean;
  speed: number;
  onSpeed: (speed: number) => void;
  view?: FleetTacticalView;
  network: ReactNode;
}) {
  const { language } = useI18n();
  const t = (zh: string, en: string) => language === "zh" ? zh : en;
  const [seedInput, setSeedInput] = useState(seed);
  const { volume, setVolume } = useGameAudio(view?.mission);
  const home = import.meta.env.DEV ? (location.pathname.startsWith("/apps/") ? "../../" : undefined) : "../";
  return <main className="app-shell">
    <TerminalTopbar title={chapter + t(" 战术指挥系统", " TACTICAL COMMAND SYSTEM")} subtitle={subtitle}
      mark={<div className="brand-mark fleet-brand" aria-hidden="true">{chapter}</div>}
      seedInput={seedInput} onSeedInput={setSeedInput} volume={volume} onVolume={setVolume}
      disableInitialize={running} onInitialize={() => onReset(seedInput.trim().slice(0, 36))}
      extraControls={<>
        {home && !running && <a className="fleet-home" href={home}>{t("系列入口", "SERIES HOME")}</a>}
        {running && <select className="fleet-speed" aria-label={t("模拟速度", "Simulation speed")} value={speed}
          onChange={(event) => onSpeed(Number(event.currentTarget.value))}>
          {[1, 4, 8, 16, 32].map((rate) => <option key={rate} value={rate}>{rate}×</option>)}
        </select>}
      </>}
    />
    {view ? <FleetWorkspace key={view.mission.id + view.overlay.selectedAircraftId} view={view} /> : network}
  </main>;
}

function FleetWorkspace({ view }: { view: FleetTacticalView }) {
  const [selectedIndex, onSelect] = useState<number | null>(null);
  const [mapSelection, setMapSelection] = useState<MapElementSelection | null>(null);
  const dispatch = (action: GameAction) => {
    if (view.readOnly && action.type !== "RETURN_CAMPAIGN") return;
    view.dispatch(action);
  };
  return <MissionWorkspace
    mission={view.mission} overlay={view.overlay} chapterControls={view.controls} chapterTelemetry={view.telemetry} flightTelemetry={view.flightTelemetry}
    showBelief={Boolean(view.showBelief)} canUseAiDebug={Boolean(view.canUseAiDebug)} onToggleBelief={() => view.toggleBelief?.()}
    onOpenCampaign={() => view.dispatch({ type: "RETURN_CAMPAIGN" })} onReturnCampaign={() => undefined}
    mapSelection={mapSelection} onMapSelectionChange={(selection) => {
      if (selection?.kind === "AIRCRAFT" && selection.id && selection.id !== view.overlay.selectedAircraftId) {
        view.selectAircraft(selection.id);
      }
      setMapSelection(selection);
    }}
    dispatch={dispatch} selectedIndex={selectedIndex} onSelect={onSelect} readOnly={view.readOnly}
  />;
}

export function baseArea(point: Vector2, size = 72) {
  return { x: point.x - size / 2, y: point.y - size / 2, width: size, height: size };
}
