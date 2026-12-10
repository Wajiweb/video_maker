import type { AmbienceMode, SceneSetting, WeatherType } from '../types/script';
import type { SyncedScene } from '../types/timeline';

export const AMBIENCE_KINDS = [
  'rain',
  'wind',
  'city',
  'forest_birds',
  'room_tone',
  'ocean',
  'fire',
  'crowd',
  'night_crickets',
  'market',
  'office_hum',
  'hospital',
  'classroom',
  'stadium',
  'traffic',
  'machine',
  // Beds added for the environment-kit locations.
  'river',
  'waterfall',
  'drip',
  'lava',
  'arctic_wind',
  'sci_fi',
  'void_drone',
  'hall',
  'temple',
  'neon_city',
  'battlefield',
  'jungle',
] as const;

export type AmbienceKind = (typeof AMBIENCE_KINDS)[number];

const SETTING_AMBIENCE: Record<SceneSetting, AmbienceKind> = {
  city: 'city',
  forest: 'forest_birds',
  room: 'room_tone',
  night_sky: 'night_crickets',
  ocean: 'ocean',
  desert: 'wind',
  office: 'office_hum',
  stage: 'crowd',
  abstract: 'machine',
  beach: 'ocean',
  mountain: 'wind',
  stadium: 'stadium',
  market: 'market',
  classroom: 'classroom',
  night_rooftop: 'traffic',
  hospital: 'hospital',
  // Interiors
  kitchen: 'office_hum',
  library: 'room_tone',
  laboratory: 'hospital',
  factory: 'machine',
  garage: 'machine',
  cafe: 'crowd',
  courtroom: 'hall',
  temple: 'temple',
  // Urban & transit
  alley: 'city',
  construction: 'machine',
  highway: 'traffic',
  airport: 'crowd',
  train_station: 'crowd',
  subway: 'machine',
  bridge: 'traffic',
  harbor: 'ocean',
  cyber_city: 'neon_city',
  // Nature
  park: 'forest_birds',
  jungle: 'jungle',
  cave: 'drip',
  waterfall: 'waterfall',
  farm: 'wind',
  village: 'forest_birds',
  river: 'river',
  tundra: 'arctic_wind',
  volcano: 'lava',
  canyon: 'wind',
  swamp: 'night_crickets',
  // History & fantasy
  palace: 'hall',
  battlefield: 'battlefield',
  castle: 'hall',
  ruins: 'wind',
  pyramid: 'wind',
  graveyard: 'night_crickets',
  dungeon: 'drip',
  // Sci-fi & abstract
  spaceship: 'sci_fi',
  space: 'void_drone',
  moon_surface: 'void_drone',
  vr_grid: 'sci_fi',
  abyss: 'void_drone',
};

const WEATHER_AMBIENCE: Record<Exclude<WeatherType, 'none'>, AmbienceKind> = {
  rain: 'rain',
  snow: 'wind',
  embers: 'fire',
  stars: 'night_crickets',
  fog: 'wind',
};

export interface AmbienceSegment {
  kind: AmbienceKind;
  startSec: number;
  endSec: number;
}

/**
 * Picks the ambience bed for a scene. Weather wins over the scene setting.
 * `auto` returns null when the scene describes no place, `on` falls back to a
 * neutral room tone so every scene gets a bed.
 */
export function inferSceneAmbience(
  scene: { setting?: SceneSetting; weather?: WeatherType },
  mode: AmbienceMode = 'auto',
): AmbienceKind | null {
  if (mode === 'off') {
    return null;
  }
  const weather = scene.weather;
  const fromWeather =
    weather && weather !== 'none' ? WEATHER_AMBIENCE[weather] : undefined;
  const kind = fromWeather ?? (scene.setting ? SETTING_AMBIENCE[scene.setting] : undefined);
  if (kind) {
    return kind;
  }
  return mode === 'on' ? 'room_tone' : null;
}

/**
 * Turns scenes into merged ambience segments. Adjacent scenes with the same
 * kind collapse into one segment and the final segment runs to the mix end.
 */
export function buildAmbienceSegments(
  scenes: readonly SyncedScene[],
  totalDurationSec: number,
  mode: AmbienceMode = 'auto',
): AmbienceSegment[] {
  const total = Math.max(0, totalDurationSec);
  const segments: AmbienceSegment[] = [];

  for (const scene of scenes) {
    const kind = inferSceneAmbience(scene, mode);
    if (!kind) {
      continue;
    }
    const startSec = Math.max(0, Math.min(total, scene.startSec));
    const endSec = Math.max(startSec, Math.min(total, scene.endSec));
    if (endSec - startSec < 0.01) {
      continue;
    }
    const last = segments[segments.length - 1];
    if (last && last.kind === kind) {
      last.endSec = endSec;
      continue;
    }
    segments.push({ kind, startSec, endSec });
  }

  const last = segments[segments.length - 1];
  if (last && total > 0) {
    last.endSec = Math.max(last.endSec, total);
  }

  return segments;
}
