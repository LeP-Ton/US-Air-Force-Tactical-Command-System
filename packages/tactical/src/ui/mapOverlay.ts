import type { AircraftState, ExtractionArea, MissionTarget, Vector2 } from "../domain/types";

export interface MapBase {
  id: string;
  label: string;
  area: ExtractionArea;
  available: boolean;
}

export interface MapOverlay {
  aircraftLabel: string;
  baseLabel: string;
  selectedAircraftId: string;
  aircraft: readonly { id: string; state: AircraftState; active: boolean }[];
  targets: readonly (MissionTarget & { label: string })[];
  bases: readonly MapBase[];
  supplyLines?: readonly { from: Vector2; to: Vector2 }[];
}
