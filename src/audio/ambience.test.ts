import { describe, expect, it } from 'vitest';
import {
  KIT_SCENE_SETTINGS,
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
import { scheduleProceduralAmbience } from './ambienceSynth';

function scene(
  startSec: number,
  endSec: number,
  extra: { setting?: SceneSetting; weather?: WeatherType } = {},
): SyncedScene {
  return { startSec, endSec, ...extra } as unknown as SyncedScene;
}

interface Stub {
  audio: BaseAudioContext;
  destination: AudioNode;
  ops: string[];
  starts: number[];
}

/** Minimal deterministic Web Audio stub: throws on a zero exponential target. */
function createStub(): Stub {
  const ops: string[] = [];
  const starts: number[] = [];
  let counter = 0;

  const fmt = (value: number): string => {
    if (!Number.isFinite(value)) throw new Error(`non-finite audio value: ${value}`);
    return value.toFixed(6);
  };

  const param = (owner: string, name: string) => ({
    value: 0,
    setValueAtTime: (v: number, t: number) => ops.push(`${owner}.${name}.set(${fmt(v)},${fmt(t)})`),
    linearRampToValueAtTime: (v: number, t: number) =>
      ops.push(`${owner}.${name}.lin(${fmt(v)},${fmt(t)})`),
    exponentialRampToValueAtTime: (v: number, t: number) => {
      if (v === 0) throw new Error(`${owner}.${name} ramps to zero`);
      ops.push(`${owner}.${name}.exp(${fmt(v)},${fmt(t)})`);
    },
    setTargetAtTime: (v: number, t: number, tc: number) =>
      ops.push(`${owner}.${name}.tgt(${fmt(v)},${fmt(t)},${fmt(tc)})`),
  });

  const node = (kind: string) => {
    const owner = `${kind}${(counter += 1)}`;
    const record: Record<string, unknown> = {
      type: '',
      loop: false,
      buffer: null,
      connect: (target: { __owner?: string } | undefined) =>
        ops.push(`${owner}->${target?.__owner ?? 'unknown'}`),
      start: (when = 0) => {
        starts.push(when);
        ops.push(`${owner}.start(${fmt(when)})`);
      },
      stop: (when = 0) => ops.push(`${owner}.stop(${fmt(when)})`),
      __owner: owner,
    };
    record.frequency = param(owner, 'frequency');
    record.Q = param(owner, 'Q');
    record.gain = param(owner, 'gain');
    record.detune = param(owner, 'detune');
    return record;
  };

  const destination = { __owner: 'destination', connect: () => undefined };
  const ctx = {
    sampleRate: 48000,
    destination,
    createOscillator: () => node('osc'),
    createGain: () => node('gain'),
    createBiquadFilter: () => node('filt'),
    createBufferSource: () => node('src'),
    createBuffer: (channels: number, length: number, rate: number) => {
      const samples = new Float32Array(Math.max(1, Math.floor(length)));
      return {
        numberOfChannels: channels,
        length: samples.length,
        sampleRate: rate,
        duration: samples.length / rate,
        getChannelData: () => samples,
      };
    },
  };

  return {
    audio: ctx as unknown as BaseAudioContext,
    destination: destination as unknown as AudioNode,
    ops,
    starts,
  };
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

  it('maps every environment-kit setting to a known kind', () => {
    const seen = new Set<string>();
    for (const setting of KIT_SCENE_SETTINGS) {
      const kind = inferSceneAmbience({ setting });
      expect(kind, setting).not.toBeNull();
      expect(AMBIENCE_KINDS).toContain(kind);
      seen.add(kind as string);
    }
    expect(seen.size).toBeGreaterThan(8);
  });

  it('gives the new locations a bed that suits them', () => {
    expect(inferSceneAmbience({ setting: 'river' })).toBe('river');
    expect(inferSceneAmbience({ setting: 'waterfall' })).toBe('waterfall');
    expect(inferSceneAmbience({ setting: 'cave' })).toBe('drip');
    expect(inferSceneAmbience({ setting: 'dungeon' })).toBe('drip');
    expect(inferSceneAmbience({ setting: 'volcano' })).toBe('lava');
    expect(inferSceneAmbience({ setting: 'tundra' })).toBe('arctic_wind');
    expect(inferSceneAmbience({ setting: 'spaceship' })).toBe('sci_fi');
    expect(inferSceneAmbience({ setting: 'vr_grid' })).toBe('sci_fi');
    expect(inferSceneAmbience({ setting: 'space' })).toBe('void_drone');
    expect(inferSceneAmbience({ setting: 'abyss' })).toBe('void_drone');
    expect(inferSceneAmbience({ setting: 'courtroom' })).toBe('hall');
    expect(inferSceneAmbience({ setting: 'temple' })).toBe('temple');
    expect(inferSceneAmbience({ setting: 'cyber_city' })).toBe('neon_city');
    expect(inferSceneAmbience({ setting: 'battlefield' })).toBe('battlefield');
    expect(inferSceneAmbience({ setting: 'jungle' })).toBe('jungle');
  });

  it('keeps the original sixteen settings on their original beds', () => {
    expect(inferSceneAmbience({ setting: 'city' })).toBe('city');
    expect(inferSceneAmbience({ setting: 'forest' })).toBe('forest_birds');
    expect(inferSceneAmbience({ setting: 'room' })).toBe('room_tone');
    expect(inferSceneAmbience({ setting: 'night_sky' })).toBe('night_crickets');
    expect(inferSceneAmbience({ setting: 'ocean' })).toBe('ocean');
    expect(inferSceneAmbience({ setting: 'desert' })).toBe('wind');
    expect(inferSceneAmbience({ setting: 'office' })).toBe('office_hum');
    expect(inferSceneAmbience({ setting: 'stage' })).toBe('crowd');
    expect(inferSceneAmbience({ setting: 'abstract' })).toBe('machine');
    expect(inferSceneAmbience({ setting: 'beach' })).toBe('ocean');
    expect(inferSceneAmbience({ setting: 'mountain' })).toBe('wind');
    expect(inferSceneAmbience({ setting: 'stadium' })).toBe('stadium');
    expect(inferSceneAmbience({ setting: 'market' })).toBe('market');
    expect(inferSceneAmbience({ setting: 'classroom' })).toBe('classroom');
    expect(inferSceneAmbience({ setting: 'night_rooftop' })).toBe('traffic');
    expect(inferSceneAmbience({ setting: 'hospital' })).toBe('hospital');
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

describe('scheduleProceduralAmbience recipes', () => {
  it('schedules a bed for every ambience kind inside the segment', () => {
    for (const kind of AMBIENCE_KINDS) {
      const stub = createStub();
      scheduleProceduralAmbience(
        stub.audio,
        stub.destination,
        [{ kind, startSec: 0, endSec: 6 }],
        6,
      );
      expect(stub.starts.length, kind).toBeGreaterThan(0);
      for (const start of stub.starts) {
        expect(start, kind).toBeGreaterThanOrEqual(0);
        expect(start, kind).toBeLessThan(6.4);
      }
    }
  });

  it('is deterministic across contexts for every ambience kind', () => {
    for (const kind of AMBIENCE_KINDS) {
      const first = createStub();
      const second = createStub();
      const segments = [{ kind, startSec: 0, endSec: 6 }];
      scheduleProceduralAmbience(first.audio, first.destination, segments, 6);
      scheduleProceduralAmbience(second.audio, second.destination, segments, 6);
      expect(second.ops, kind).toEqual(first.ops);
    }
  });
});
