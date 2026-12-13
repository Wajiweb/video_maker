import { describe, expect, it } from 'vitest';
import type { TimedWord } from '../types/timeline';
import {
  evalMouthShape,
  evalMouthVisemeWeights,
  sampleEnvelope,
} from './lipSync';

const WORDS: TimedWord[] = [
  { word: 'boom', startSec: 0, endSec: 1 },
  { word: 'mama', startSec: 1, endSec: 2 },
  { word: 'cheese', startSec: 2.4, endSec: 3 },
];

function makeEnvelope(values: number[], rateHz = 60) {
  return { data: new Float32Array(values), rateHz };
}

const LOUD = makeEnvelope(new Array(240).fill(1));
const SILENT = makeEnvelope(new Array(240).fill(0));

describe('sampleEnvelope', () => {
  it('interpolates linearly and clamps outside the range', () => {
    const envelope = makeEnvelope([0, 0.4, 1], 1);
    expect(sampleEnvelope(envelope, 0)).toBe(0);
    expect(sampleEnvelope(envelope, 0.5)).toBeCloseTo(0.2, 6);
    expect(sampleEnvelope(envelope, 1.5)).toBeCloseTo(0.7, 6);
    expect(sampleEnvelope(envelope, 2)).toBe(1);
    expect(sampleEnvelope(envelope, 12)).toBe(1);
    expect(sampleEnvelope(envelope, -3)).toBe(0);
  });

  it('returns 0 for an empty or invalid envelope', () => {
    expect(sampleEnvelope(makeEnvelope([], 60), 1)).toBe(0);
    expect(sampleEnvelope({ data: new Float32Array([1]), rateHz: 0 }, 1)).toBe(0);
  });
});

describe('evalMouthShape', () => {
  it('keeps word-timing-only behavior when no envelope is supplied', () => {
    const shape = evalMouthShape(0.4, WORDS);
    expect(shape).toEqual({
      viseme: 'round_ou',
      openness: 1,
      isSpeaking: true,
    });
  });

  it('rests outside every word window', () => {
    expect(evalMouthShape(2.1, WORDS)).toEqual({
      viseme: 'rest',
      openness: 0,
      isSpeaking: false,
    });
    expect(evalMouthShape(-1, WORDS).isSpeaking).toBe(false);
    expect(evalMouthShape(0.5, []).isSpeaking).toBe(false);
  });

  it('closes the mouth inside a word window when the audio is silent', () => {
    const shape = evalMouthShape(0.5, WORDS, SILENT);
    expect(shape.isSpeaking).toBe(false);
    expect(shape.viseme).toBe('rest');
  });

  it('opens the mouth inside the same window when the audio is loud', () => {
    const shape = evalMouthShape(0.5, WORDS, LOUD);
    expect(shape.isSpeaking).toBe(true);
    expect(shape.viseme).toBe('round_ou');
    expect(shape.openness).toBe(1);
  });

  it('scales openness with loudness', () => {
    const half = makeEnvelope(new Array(240).fill(0.25));
    expect(evalMouthShape(0.5, WORDS, half).openness).toBeCloseTo(0.4, 6);
  });

  it('holds the previous word shape briefly after a boundary', () => {
    const prevTerminal = evalMouthShape(0.999, WORDS, LOUD).viseme;
    const justAfter = evalMouthShape(1.005, WORDS, LOUD).viseme;
    const settled = evalMouthShape(1.3, WORDS, LOUD).viseme;

    expect(justAfter).toBe(prevTerminal);
    expect(settled).not.toBe(prevTerminal);
  });

  it('is continuous in openness across word boundaries', () => {
    const envelope = makeEnvelope(
      Array.from({ length: 240 }, (_, i) => 0.5 + 0.5 * Math.sin(i * 0.2)),
    );
    let previous = evalMouthShape(0.9, WORDS, envelope).openness;
    for (let t = 0.901; t <= 1.1; t += 0.001) {
      const current = evalMouthShape(t, WORDS, envelope).openness;
      expect(Math.abs(current - previous)).toBeLessThan(0.05);
      previous = current;
    }
  });

  it('is seek invariant: evaluation order never changes the result', () => {
    const envelope = makeEnvelope(
      Array.from({ length: 240 }, (_, i) => 0.5 + 0.5 * Math.sin(i * 0.35)),
    );
    const times = [0.2, 1.5, 2.7, 0.95, 1.02];

    const forward = times.map((t) => evalMouthShape(t, WORDS, envelope));
    const reverse = times
      .slice()
      .reverse()
      .map((t) => evalMouthShape(t, WORDS, envelope))
      .reverse();

    expect(reverse).toEqual(forward);
  });
});

describe('evalMouthVisemeWeights', () => {
  const KEYS = [
    'closed',
    'round',
    'wide',
    'spread',
    'dental',
    'alveolar',
    'rest',
  ] as const;

  const STEP_SEC = 1 / 240;

  function maxStep(): number {
    let worst = 0;
    let previous: number[] | null = null;
    for (let t = 0; t <= 3.4; t += STEP_SEC) {
      const weights = evalMouthVisemeWeights(t, WORDS);
      const vector = KEYS.map((key) => weights[key]);
      if (previous) {
        for (let i = 0; i < vector.length; i += 1) {
          worst = Math.max(worst, Math.abs(vector[i] - previous[i]));
        }
      }
      previous = vector;
    }
    return worst;
  }

  it('is always a distribution over the seven shapes', () => {
    for (let t = 0; t <= 3.4; t += 0.02) {
      const weights = evalMouthVisemeWeights(t, WORDS);
      const total = KEYS.reduce((sum, key) => sum + weights[key], 0);
      expect(total).toBeCloseTo(1, 9);
      for (const key of KEYS) expect(weights[key]).toBeGreaterThanOrEqual(0);
    }
  });

  it('holds rest outside the speech', () => {
    expect(evalMouthVisemeWeights(-1, WORDS).rest).toBe(1);
    expect(evalMouthVisemeWeights(6, WORDS).rest).toBe(1);
    expect(evalMouthVisemeWeights(0, [])).toEqual(evalMouthVisemeWeights(1, []));
  });

  it('morphs between shapes instead of switching them', () => {
    // A one-hot track would jump by a full 1.0 at every letter boundary.
    expect(maxStep()).toBeLessThan(0.15);
  });

  it('is seek invariant', () => {
    const times = [0.12, 0.98, 1.02, 2.45, 3.1];
    const forward = times.map((t) => evalMouthVisemeWeights(t, WORDS));
    const reverse = times
      .slice()
      .reverse()
      .map((t) => evalMouthVisemeWeights(t, WORDS))
      .reverse();
    expect(reverse).toEqual(forward);
  });
});
