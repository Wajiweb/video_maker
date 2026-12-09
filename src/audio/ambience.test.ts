import { describe, expect, it } from 'vitest';
import {
  SCENE_SETTINGS,
  WEATHER_TYPES,
  type SceneSetting,
  type WeatherType,
} from '../types/script';
import type { SyncedScene } from '../types/timeline';
import {
  AMBIENCE_KINDS,
  buildAmbienceSegments,
  inferSceneAmbience,
  type AmbienceSegment,
} from './ambience';

function scene(
  startSec: number,
  endSec: number,
  extra: { setting?: SceneSetting; weather?: WeatherType } = {},
): SyncedScene {
  return { startSec, endSec, ...extra } as unknown as SyncedScene;
}

describe('inferSceneAmbience', () => {
  it('maps every scene setting to a known kind', () => {
    const seen = new Set<string>();
    for (const setting of SCENE_SETTINGS) {
      const kind = inferSceneAmbience({ setting });
      expect(kind, setting).not.toBeNull();
      expect(AMBIENCE_KINDS).toContain(kind);
      seen.add(kind as string);
    }
    expect(seen.size).toBeGreaterThan(10);
  });

  it('lets weather override the setting', () => {
    for (const weather of WEATHER_TYPES) {
      const kind = inferSceneAmbience({ setting: 'forest', weather });
      expect(AMBIENCE_KINDS).toContain(kind);
      if (weather === 'rain') expect(kind).toBe('rain');
      if (weather === 'embers') expect(kind).toBe('fire');
      if (weather === 'none') expect(kind).toBe('forest_birds');
    }
  });

  it('honours the ambience mode', () => {
    expect(inferSceneAmbience({}, 'off')).toBeNull();
    expect(inferSceneAmbience({}, 'auto')).toBeNull();
    expect(inferSceneAmbience({}, 'on')).toBe('room_tone');
    expect(inferSceneAmbience({ setting: 'ocean' }, 'on')).toBe('ocean');
  });
});

describe('buildAmbienceSegments', () => {
  it('merges adjacent identical kinds', () => {
    const segments = buildAmbienceSegments(
      [
        scene(0, 2, { setting: 'city' }),
        scene(2, 4, { setting: 'city' }),
        scene(4, 6, { setting: 'ocean' }),
      ],
      6,
    );
    expect(segments).toEqual([
      { kind: 'city', startSec: 0, endSec: 4 },
      { kind: 'ocean', startSec: 4, endSec: 6 },
    ]);
  });

  it('tiles a contiguous timeline with no gaps', () => {
    const segments = buildAmbienceSegments(
      [
        scene(0, 3, { setting: 'forest' }),
        scene(3, 5, { setting: 'room' }),
        scene(5, 7, { setting: 'stadium' }),
      ],
      7,
    );
    expect(segments[0].startSec).toBe(0);
    expect(segments[segments.length - 1].endSec).toBe(7);
    for (let i = 1; i < segments.length; i += 1) {
      expect(segments[i].startSec).toBe(segments[i - 1].endSec);
    }
  });

  it('runs the final bed to the end of the mix', () => {
    const segments = buildAmbienceSegments(
      [scene(0, 2, { setting: 'market' })],
      9.5,
    );
    expect(segments).toEqual([{ kind: 'market', startSec: 0, endSec: 9.5 }]);
  });

  it('skips scenes without ambience in auto mode and stays ordered', () => {
    const segments: AmbienceSegment[] = buildAmbienceSegments(
      [scene(0, 2), scene(2, 4, { setting: 'office' }), scene(4, 6)],
      6,
    );
    expect(segments).toEqual([{ kind: 'office_hum', startSec: 2, endSec: 6 }]);
  });

  it('returns nothing when ambience is off', () => {
    expect(
      buildAmbienceSegments([scene(0, 3, { setting: 'city' })], 3, 'off'),
    ).toEqual([]);
  });

  it('clamps to the mix duration and drops degenerate scenes', () => {
    expect(
      buildAmbienceSegments(
        [scene(-2, 1, { setting: 'city' }), scene(4, 4, { setting: 'city' })],
        1.5,
      ),
    ).toEqual([{ kind: 'city', startSec: 0, endSec: 1.5 }]);
  });
});
