import { describe, expect, it } from 'vitest';
import type { SyncedScene, TimedWord } from '../types/timeline';
import { directSfxPlan, weightOfSfx } from './sfxDirector';
import type { ExtendedSfxType } from './sfxSynth';

function wordsFor(text: string, startSec: number, durationSec: number): TimedWord[] {
  const tokens = text.split(/\s+/).filter(Boolean);
  const total = tokens.reduce((sum, token) => sum + token.length + 1, 0) || 1;
  let cursor = startSec;
  return tokens.map((word) => {
    const length = ((word.length + 1) / total) * durationSec;
    const start = cursor;
    cursor += length;
    return { word, startSec: start, endSec: start + length * 0.9 };
  });
}

function makeScene(
  id: number,
  startSec: number,
  durationSec: number,
  narration: string,
  overrides: Record<string, unknown> = {},
): SyncedScene {
  return {
    id,
    type: 'story',
    narration,
    visualPrompt: 'A scene.',
    camera: 'slow_zoom_in',
    transition: 'cross_dissolve',
    sfx: 'none',
    overlayText: null,
    startSec,
    endSec: startSec + durationSec,
    words: wordsFor(narration, startSec + 0.15, durationSec - 1),
    ...overrides,
  } as SyncedScene;
}

describe('directSfxPlan', () => {
  it('opens with a hook hit and closes after the final word', () => {
    const scenes = [
      makeScene(1, 0, 5, 'Nobody believes what happened next.'),
      makeScene(2, 5, 6, 'The whole story starts in a small village.'),
    ];

    const plan = directSfxPlan({ scenes, authored: [] });

    expect(plan[0]).toMatchObject({ sfx: 'impact', reason: 'hook', startSec: 0 });
    const ending = plan.find((cue) => cue.reason === 'ending');
    expect(ending?.sfx).toBe('reveal');
    const lastWord = scenes[1].words[scenes[1].words.length - 1];
    expect(ending?.startSec).toBeGreaterThan(lastWord.endSec);
  });

  it('places the literal sound on the word that names it', () => {
    const scenes = [
      makeScene(1, 0, 4, 'Nobody knows what happened that night.'),
      makeScene(2, 4, 7, 'Near the harbour the boat exploded at dawn.'),
    ];
    const plan = directSfxPlan({ scenes, authored: [] });
    const explosion = plan.find((cue) => cue.reason === 'sound_word');
    const word = scenes[1].words.find((w) => w.word === 'exploded');

    expect(explosion?.sfx).toBe('explosion');
    expect(explosion?.startSec).toBeCloseTo((word?.startSec ?? 0) - 0.04, 5);
  });

  it('accents a stat reveal and an on-screen text card', () => {
    const scenes = [
      makeScene(1, 0, 4, 'Nobody knows what happened that night.'),
      makeScene(2, 4, 7, 'He spent 90 percent of it in one night.', {
        type: 'stat',
      }),
      makeScene(3, 11, 7, 'Then the truth came out.', {
        overlayText: 'THE TRUTH',
      }),
    ];

    const plan = directSfxPlan({ scenes, authored: [] });

    expect(plan.some((cue) => cue.reason === 'stat' && cue.sfx === 'ding')).toBe(true);
    expect(plan.some((cue) => cue.reason === 'text_reveal')).toBe(true);
  });

  it('keeps heavy hits apart and never repeats a sound back to back', () => {
    const scenes = [
      makeScene(1, 0, 5, 'The bomb exploded and the door slammed.'),
      makeScene(2, 5, 5, 'Then another explosion shook the room.'),
      makeScene(3, 10, 5, 'The door slammed again and the bell rang.'),
    ];

    const plan = directSfxPlan({ scenes, authored: [] });

    for (let i = 1; i < plan.length; i += 1) {
      const previous = plan[i - 1];
      const current = plan[i];
      const gap = current.startSec - previous.startSec;
      expect(gap).toBeGreaterThan(0.5);
      if (
        previous.weight === 'heavy' &&
        current.weight === 'heavy'
      ) {
        expect(gap).toBeGreaterThanOrEqual(2.6);
      }
      if (previous.sfx === current.sfx) {
        expect(gap).toBeGreaterThanOrEqual(4);
      }
    }
  });

  it('caps detected density and honours the off setting', () => {
    const scenes = Array.from({ length: 8 }, (_, index) =>
      makeScene(
        index + 1,
        index * 6,
        6,
        'Suddenly the bomb exploded and everyone screamed.',
      ),
    );

    const balanced = directSfxPlan({ scenes, authored: [] });
    const busiestWindow = balanced.reduce((max, cue) => {
      const inWindow = balanced.filter(
        (other) =>
          other.startSec > cue.startSec - 60 && other.startSec <= cue.startSec,
      ).length;
      return Math.max(max, inWindow);
    }, 0);
    expect(busiestWindow).toBeLessThanOrEqual(6);

    const off = directSfxPlan({
      scenes,
      authored: [{ sfx: 'ding', startSec: 2 }],
      options: { density: 'off' },
    });
    expect(off).toEqual([
      { sfx: 'ding', startSec: 2, reason: 'authored', weight: 'light' },
    ]);
  });

  it('keeps authored cues untouched and ordered', () => {
    const scenes = [
      makeScene(1, 0, 5, 'Nothing special happens here.'),
      makeScene(2, 5, 5, 'The door slammed.', { sfx: 'deep_boom' }),
    ];
    const authored: Array<{ sfx: ExtendedSfxType; startSec: number }> = [
      { sfx: 'deep_boom', startSec: 5 },
      { sfx: 'whoosh', startSec: 5.4 },
    ];

    const plan = directSfxPlan({ scenes, authored });

    for (const event of authored) {
      expect(
        plan.some(
          (cue) => cue.sfx === event.sfx && cue.startSec === event.startSec,
        ),
      ).toBe(true);
    }
    expect([...plan].sort((a, b) => a.startSec - b.startSec)).toEqual(plan);
    expect(weightOfSfx('deep_boom')).toBe('heavy');
  });

  it('still places cues when word alignment is missing', () => {
    const scenes = [
      makeScene(1, 0, 4, 'Nobody knows what happened that night.'),
      {
        id: 2,
        type: 'story',
        narration: 'The bomb exploded at midnight.',
        visualPrompt: 'A scene.',
        camera: 'slow_zoom_in',
        transition: 'cross_dissolve',
        sfx: 'none',
        overlayText: null,
        startSec: 4,
        endSec: 11,
        words: [],
      } as unknown as SyncedScene,
    ];

    const plan = directSfxPlan({ scenes, authored: [] });

    expect(plan.some((cue) => cue.sfx === 'explosion')).toBe(true);
  });
});
