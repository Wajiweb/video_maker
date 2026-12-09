import { describe, expect, it } from 'vitest';
import { resolveBeatTime } from '../render/director';
import type { SyncedScene, TimedWord } from '../types/timeline';
import {
  inferSceneAutoSfx,
  MAX_SFX_PER_SCENE,
  MIN_SFX_SPACING_SEC,
} from './mixer';
import { synthesizeSfx, type ExtendedSfxType } from './sfxSynth';

const WORDS: TimedWord[] = [
  { word: 'He', startSec: 0.2, endSec: 0.3 },
  { word: 'jumped', startSec: 0.5, endSec: 0.8 },
  { word: 'and', startSec: 0.9, endSec: 1.0 },
  { word: 'kicked,', startSec: 1.1, endSec: 1.4 },
  { word: 'the', startSec: 1.5, endSec: 1.6 },
  { word: 'door', startSec: 1.7, endSec: 2.0 },
];

function makeScene(overrides: Record<string, unknown> = {}): SyncedScene {
  return {
    id: 1,
    type: 'story',
    narration: 'He jumped and kicked the door.',
    visualPrompt: 'A test scene.',
    camera: 'slow_zoom_in',
    transition: 'cross_dissolve',
    sfx: 'none',
    overlayText: null,
    startSec: 0,
    endSec: 4,
    words: WORDS,
    ...overrides,
  } as SyncedScene;
}

function peakOf(samples: Float32Array): number {
  let peak = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const abs = Math.abs(samples[i]);
    if (abs > peak) peak = abs;
  }
  return peak;
}

describe('synthesizeSfx multi-layered procedural foley', () => {
  it('renders deterministic, non-silent, soft-clipped samples across key categories', () => {
    const categories: Array<[string, ExtendedSfxType]> = [      ['motion', 'whoosh'],
      ['impact', 'punch'],
      ['ui/positive', 'coin'],
      ['tension', 'sting'],
      ['horror pulse', 'heartbeat'],
      ['sci-fi', 'laser'],
      ['nature', 'thunder'],
      ['instrument', 'flute'],
    ];

    for (const [category, sfx] of categories) {
      const first = synthesizeSfx(sfx, 24000);
      const second = synthesizeSfx(sfx, 24000);

      expect(first.length, `${category} (${sfx}) should not be empty`).toBeGreaterThan(100);
      expect(second, `${category} (${sfx}) should be deterministic`).toEqual(first);

      let energy = 0;
      for (let i = 0; i < first.length; i += 1) {
        expect(Number.isFinite(first[i])).toBe(true);
        energy += first[i] * first[i];
      }

      expect(energy, `${category} (${sfx}) should contain audible energy`).toBeGreaterThan(0);
      expect(peakOf(first)).toBeGreaterThan(0.1);
      expect(peakOf(first)).toBeLessThanOrEqual(1.0001);
    }
  }, 15000);

  it('returns an empty buffer for the none cue', () => {
    expect(synthesizeSfx('none', 24000)).toHaveLength(0);
  });
});

describe('resolveBeatTime fuzzy word-stem matching', () => {
  it('matches exact words case-insensitively before falling back to stems', () => {
    expect(
      resolveBeatTime({
        words: WORDS,
        sceneStartSec: 0,
        sceneEndSec: 4,
        onWord: 'THE',
      }),
    ).toBeCloseTo(1.5, 5);

    expect(
      resolveBeatTime({
        words: WORDS,
        sceneStartSec: 0,
        sceneEndSec: 4,
        onWord: 'kick',
      }),
    ).toBeCloseTo(1.1, 5);

    expect(
      resolveBeatTime({
        words: WORDS,
        sceneStartSec: 0,
        sceneEndSec: 4,
        onWord: 'jump',
      }),
    ).toBeCloseTo(0.5, 5);

    expect(
      resolveBeatTime({
        words: WORDS,
        sceneStartSec: 0,
        sceneEndSec: 4,
        onWord: 'JUMPED!',
      }),
    ).toBeCloseTo(0.5, 5);
  });

  it('strips diacritics and punctuation before matching', () => {
    const words: TimedWord[] = [
      { word: 'café,', startSec: 2.2, endSec: 2.5 },
    ];
    expect(
      resolveBeatTime({
        words,
        sceneStartSec: 2,
        sceneEndSec: 3,
        onWord: 'cafe',
      }),
    ).toBeCloseTo(2.2, 5);
  });

  it('falls back to the scene start offset when no word matches', () => {
    expect(
      resolveBeatTime({
        words: WORDS,
        sceneStartSec: 2,
        sceneEndSec: 6,
        onWord: 'missing',
        fallbackOffsetSec: 0.5,
      }),
    ).toBeCloseTo(2.5, 5);
  });
});

describe('inferSceneAutoSfx event-driven foley', () => {
  it('maps whip/flash/glitch transitions at the scene start', () => {
    const whip = inferSceneAutoSfx(makeScene({ transition: 'whip_pan' }));
    expect(whip[0]).toEqual({ sfx: 'whoosh', startSec: 0 });

    const flash = inferSceneAutoSfx(makeScene({ transition: 'flash_cut' }));
    expect(flash[0]).toEqual({ sfx: 'shutter', startSec: 0 });

    const glitch = inferSceneAutoSfx(
      makeScene({ transition: 'glitch' }),
    );
    expect(glitch[0]).toEqual({ sfx: 'glitch', startSec: 0 });
  });

  it('maps actions onto their spoken word with a perceptual lead', () => {
    const cases = [
      ['punch', 'kicked', 1.06],
      ['jump', 'jumped', 0.46],
      ['fall', 'door', 1.66],
      ['clap', 'He', 0.16],
      ['run', 'and', 0.86],
    ] as const;

    for (const [action, on, expectedSec] of cases) {
      const events = inferSceneAutoSfx(makeScene({ actions: [{ action, on }] }));
      expect(events).toHaveLength(1);
      expect(events[0].startSec, `${action} should land on "${on}"`).toBeCloseTo(
        expectedSec,
        5,
      );
    }

    expect(inferSceneAutoSfx(makeScene({ actions: [{ action: 'punch', on: 'kicked' }] }))[0].sfx).toBe('punch');
    expect(inferSceneAutoSfx(makeScene({ actions: ['jump'] }))[0].sfx).toBe('jump');
  });

  it('adds a scare sting and impact while preserving the 0.35s spacing', () => {
    const events = inferSceneAutoSfx(
      makeScene({ scare: { type: 'shadow_flash', on: 'kicked' } }),
    );
    const sting = events.find((event) => event.sfx === 'sting');
    const impact = events.find((event) => event.sfx === 'impact');

    expect(sting?.startSec).toBeCloseTo(1.06, 5);
    expect(impact?.startSec).toBeCloseTo(1.42, 5);
    expect((impact?.startSec ?? 0) - (sting?.startSec ?? 0)).toBeGreaterThanOrEqual(
      MIN_SFX_SPACING_SEC,
    );
  });

  it('adds a launch cue and impact for mythology shots', () => {
    const events = inferSceneAutoSfx(
      makeScene({
        shots: [{ type: 'agni-baan', from: 'hero', to: 'rival', on: 'kicked' }],
      }),
    );
    const arrow = events.find((event) => event.sfx === 'arrow');
    const impact = events.find((event) => event.sfx === 'impact');

    expect(arrow?.startSec).toBeCloseTo(1.06, 5);
    expect(impact?.startSec).toBeCloseTo(1.51, 5);
  });

  it('adds subtle pops/dings only for list, number, or item triggers', () => {
    const listEvents = inferSceneAutoSfx(
      makeScene({ list: [{ text: 'One', on: 'kicked' }] }),
    );
    expect(listEvents).toEqual([{ sfx: 'pop', startSec: 1.06 }]);

    const numberEvents = inferSceneAutoSfx(
      makeScene({ number: { value: 3, on: 'door' } }),
    );
    expect(numberEvents).toEqual([{ sfx: 'ding', startSec: 1.66 }]);

    const customItems = inferSceneAutoSfx(
      makeScene({ items: [{ on: 'jumped' }, { text: 'no trigger' }] }),
    );
    expect(customItems).toEqual([{ sfx: 'pop', startSec: 0.46 }]);
  });

  it('prioritizes explicit SFX and caps auto-foley at 3 cues with 0.35s spacing', () => {
    const events = inferSceneAutoSfx(
      makeScene({
        sfx: 'deep_boom',
        transition: 'whip_pan',
        actions: [
          { action: 'punch', on: 'jumped' },
          { action: 'jump', on: 'and' },
          { action: 'fall', on: 'kicked' },
          { action: 'clap', on: 'the' },
          { action: 'run', on: 'door' },
        ],
      }),
    );

    expect(events[0]).toEqual({ sfx: 'deep_boom', startSec: 0 });
    expect(events.some((event) => event.sfx === 'whoosh')).toBe(false);
    expect(events.length).toBeLessThanOrEqual(MAX_SFX_PER_SCENE);
    expect(events).toHaveLength(3);

    for (let i = 1; i < events.length; i += 1) {
      expect(events[i].startSec - events[i - 1].startSec).toBeGreaterThanOrEqual(
        MIN_SFX_SPACING_SEC - 1e-9,
      );
    }
  });
});
