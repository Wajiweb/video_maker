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
