import { describe, expect, it } from 'vitest';
import { solveFace, type FaceInput } from './faceSolver';
import type { MouthWeights } from './lipSync';

const REST: MouthWeights = {
  closed: 0,
  round: 0,
  wide: 0,
  spread: 0,
  dental: 0,
  alveolar: 0,
  rest: 1,
};

const WIDE: MouthWeights = { ...REST, rest: 0, wide: 1 };

function faceAt(overrides: Partial<FaceInput>): ReturnType<typeof solveFace> {
  return solveFace({
    emotion: 'neutral',
    action: 'idle',
    timeSec: 1.25,
    slotIndex: 0,
    seed: 7,
    gazeXNorm: 0,
    weights: REST,
    openness: 0,
    isSpeaking: false,
    ...overrides,
  });
}

describe('solveFace', () => {
  it('is a closed-form function of its inputs', () => {
    const inputs: Array<Partial<FaceInput>> = [
      { timeSec: 0.4, emotion: 'happy' },
      { timeSec: 2.1, emotion: 'angry', isSpeaking: true, openness: 0.8, weights: WIDE },
      { timeSec: 5.75, emotion: 'scared', action: 'run', gazeXNorm: -0.6 },
    ];
    const forward = inputs.map(faceAt);
    const reverse = inputs
      .slice()
      .reverse()
      .map(faceAt)
      .reverse();
    expect(reverse).toEqual(forward);
  });

  it('keeps a silent mouth near the emotion silhouette', () => {
    expect(faceAt({}).mouth.halfH).toBeLessThan(2);
    expect(faceAt({ emotion: 'surprised' }).mouth.halfH).toBeGreaterThan(6);
  });

  it('opens the mouth with the viseme and the loudness together', () => {
    const loud = faceAt({ isSpeaking: true, openness: 1, weights: WIDE });
    const quiet = faceAt({ isSpeaking: true, openness: 0.15, weights: WIDE });
    expect(loud.mouth.halfH).toBeGreaterThan(8);
    expect(quiet.mouth.halfH).toBeLessThan(loud.mouth.halfH * 0.6);
  });

  it('tilts brows by emotion and keeps neutral flat', () => {
    expect(faceAt({ emotion: 'neutral' }).browInner).toBe(0);
    expect(faceAt({ emotion: 'neutral' }).browRaise).toBe(0);
    expect(faceAt({ emotion: 'angry' }).browInner).toBeLessThan(0);
    expect(faceAt({ emotion: 'sad' }).browInner).toBeGreaterThan(0);
    expect(faceAt({ emotion: 'surprised' }).browRaise).toBeGreaterThan(0.8);
  });

  it('blinks on a period without ever inverting the lid', () => {
    let closes = 0;
    let previous = 1;
    for (let t = 0; t < 30; t += 1 / 240) {
      const eyeOpen = faceAt({ timeSec: t }).eyeOpen;
      expect(eyeOpen).toBeGreaterThanOrEqual(0);
      if (previous >= 0.2 && eyeOpen < 0.2) closes += 1;
      previous = eyeOpen;
    }
    // Roughly one blink every three to five seconds.
    expect(closes).toBeGreaterThanOrEqual(6);
    expect(closes).toBeLessThanOrEqual(12);
  });

  it('gives every character seed its own blink clock', () => {
    const at = (seed: number) =>
      Array.from({ length: 600 }, (_, i) =>
        Math.round(faceAt({ timeSec: i / 100, seed }).eyeOpen * 1000),
      );
    expect(at(3)).not.toEqual(at(11));
  });

  it('widens the stare for surprise and fear', () => {
    expect(faceAt({ emotion: 'surprised' }).eyeOpen).toBeGreaterThan(1);
    expect(faceAt({ emotion: 'neutral' }).eyeOpen).toBeLessThanOrEqual(1);
  });

  it('marks tears and sweat from emotion or action', () => {
    expect(faceAt({ emotion: 'sad' }).tears).toBe(1);
    expect(faceAt({ action: 'cry' }).tears).toBe(1);
    expect(faceAt({ emotion: 'neutral' }).tears).toBe(0);
    expect(faceAt({ emotion: 'scared' }).sweat).toBe(1);
    expect(faceAt({ action: 'run' }).sweat).toBe(1);
  });
});
