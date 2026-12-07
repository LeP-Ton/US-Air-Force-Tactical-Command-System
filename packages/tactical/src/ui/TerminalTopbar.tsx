import type { CSSProperties, ReactNode } from "react";
import { useI18n } from "../i18n/I18n";
import { FullscreenToggle } from "./FullscreenToggle";
import { LanguageSelector } from "./LanguageSelector";

interface TerminalTopbarProps {
  title: string;
  subtitle: string;
  mark: ReactNode;
  seedInput: string;
  onSeedInput: (value: string) => void;
  onInitialize: () => void;
  volume: number;
  onVolume: (volume: number) => void;
  onTutorial?: () => void;
  extraControls?: ReactNode;
  disableInitialize?: boolean;
}

export function TerminalTopbar(props: TerminalTopbarProps) {
  const { copy } = useI18n();
  return <header className="topbar">
    <div className="brand-block">
      {props.mark}
      <div><h1>{props.title}</h1><p>{props.subtitle}</p></div>
    </div>
    <div className="topbar-controls">
      {props.extraControls}
      <LanguageSelector />
      {props.onTutorial && <button type="button" className="tutorial-trigger" onClick={props.onTutorial}>{copy.app.missionGuidance}</button>}
      <FullscreenToggle />
      <div className="audio-control">
        <label htmlFor="master-volume">{copy.app.volume}</label>
        <input id="master-volume" type="range" min="0" max="1" step="0.05" value={props.volume}
          style={{ "--audio-volume": props.volume * 100 + "%" } as CSSProperties}
          onChange={(event) => props.onVolume(Number(event.target.value))} aria-label={copy.app.volumeLabel} />
      </div>
      <form className="seed-control" onSubmit={(event) => {
        event.preventDefault();
        if (!props.disableInitialize) props.onInitialize();
      }}>
        <label htmlFor="run-seed">{copy.app.operationCode}</label>
        <input id="run-seed" value={props.seedInput} disabled={props.disableInitialize} onChange={(event) => props.onSeedInput(event.target.value)} />
        <button type="submit" disabled={props.disableInitialize}>{copy.app.initializeNetwork}</button>
      </form>
    </div>
  </header>;
}
