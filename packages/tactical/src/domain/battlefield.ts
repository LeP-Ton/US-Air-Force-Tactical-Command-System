import { gameConfig } from "../config/gameConfig";
import { advanceCommander } from "./airDefenseCommander";
import { advanceAutopilot } from "./autopilot";
import { advanceAwareness, awarenessStage } from "./awarenessSystem";
import { advanceBeliefMap } from "./beliefMap";
import { advanceRadarOperators } from "./radarOperatorAI";
import { advanceRadarTracks, type RadarTrack } from "./radarSensor";
import type { AircraftState, MissionSession, RouteState, WeatherCell } from "./types";
import { advanceWeather, getWeatherSpeedFactor } from "./weatherSystem";

export function advanceFlight(
  aircraft: AircraftState,
  route: RouteState,
  weather: WeatherCell[],
  deltaSeconds: number,
) {
  const speed = gameConfig.aircraft.speed * getWeatherSpeedFactor(aircraft.position, weather);
  const fuelLimitedSeconds = speed > 0 ? Math.min(deltaSeconds, aircraft.fuelRemaining / speed) : 0;
  const result = advanceAutopilot({ ...aircraft, speed }, route, fuelLimitedSeconds);
  return {
    ...result,
    aircraft: {
      ...result.aircraft,
      fuelRemaining: Math.max(0, aircraft.fuelRemaining - result.distanceTraveled),
    },
  };
}

/** 每拍只推进一份雷达与指挥官状态；每部雷达在同一次扫描中观察在空机群。 */
export function advanceBattlefield(
  mission: MissionSession,
  tracks: readonly RadarTrack[],
  attacks: number,
  deltaSeconds: number,
) {
  const elapsedMs = mission.elapsedMs + deltaSeconds * 1000;
  const weather = advanceWeather(mission.weather, elapsedMs);
  const sensor = advanceRadarTracks(
    mission.seed, mission.radars, tracks, mission.terrain, weather, elapsedMs, deltaSeconds, mission.radarScanRateModifier,
  );
  const radarContacts = [
    ...mission.radarContacts.filter((contact) => elapsedMs - contact.timestamp <= gameConfig.radar.contactLifetimeMs),
    ...sensor.contacts,
  ];
  const beliefMap = advanceBeliefMap(mission.beliefMap, sensor.contacts, elapsedMs, deltaSeconds);
  const detected = advanceAwareness(mission.awareness, sensor.contacts, deltaSeconds);
  const value = attacks > 0 ? Math.min(100, detected.value + attacks * gameConfig.mission.attackAwarenessGain) : detected.value;
  const awareness = { value, stage: awarenessStage(value) };
  const commander = advanceCommander(
    mission.commander, awareness, beliefMap, sensor.radars, elapsedMs, deltaSeconds, mission.commanderCoordinationModifier,
  );
  const operator = advanceRadarOperators(
    commander.radars, radarContacts, elapsedMs, deltaSeconds, mission.commanderCoordinationModifier,
  );
  return {
    mission: {
      ...mission, elapsedMs, weather, radarContacts, beliefMap, awareness, radars: operator.radars, commander: commander.commander,
    },
    contacts: sensor.contacts,
    operatorChanges: operator.changes,
    commanderOrderChanged: commander.orderChanged,
  };
}
