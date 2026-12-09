import { describe, expect, it } from 'vitest';
import {
  BGM_DUCK_DB,
  BGM_MIN_GAIN,
  BGM_VOICE_CEILING,
  computeBgmGainCurve,
  resolveBgmCeiling,
  sampleCurve,
  type BgmGainCurve,
} from './bgmDuck';
import type { AudioBufferLike } from './audioUtils';

const SAMPLE_RATE = 8000;

/** Voice buffer made of constant-amplitude blocks, one entry per second. */
function makeVoice(levels: ReadonlyArray<number>): AudioBufferLike {
  const length = Math.round(levels.length * SAMPLE_RATE);
  const data = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    const second = Math.min(levels.length - 1, Math.floor(i / SAMPLE_RATE));
    // Sine at 220 Hz so the RMS window math behaves like real speech energy.
    data[i] = levels[second] * Math.sin((2 * Math.PI * 220 * i) / SAMPLE_RATE);
  }
  return {
    sampleRate: SAMPLE_RATE,
    numberOfChannels: 1,
    length,
    duration: levels.length,
    getChannelData: () => data,
  };
}

function curveAt(curve: BgmGainCurve, timeSec: number): number {
  return sampleCurve(curve.times, curve.gains, timeSec);
}

describe('resolveBgmCeiling', () => {
  it('hard-caps the music bus whenever a voiceover exists', () => {
    expect(resolveBgmCeiling(1, true)).toBe(BGM_VOICE_CEILING);
    expect(resolveBgmCeiling(0.42, true)).toBe(BGM_VOICE_CEILING);
    expect(resolveBgmCeiling(0.25, true)).toBe(0.25);
  });

  it('leaves a voiceless timeline at the requested level', () => {
    expect(resolveBgmCeiling(0.8, false)).toBe(0.8);
  });

  it('clamps nonsense input to a usable gain', () => {
    expect(resolveBgmCeiling(-2, false)).toBe(0);
    expect(resolveBgmCeiling(Number.NaN, true)).toBe(0);
    expect(resolveBgmCeiling(5, false)).toBe(1);
  });
});

describe('sampleCurve', () => {
  it('interpolates linearly between samples and clamps at the edges', () => {
    const times = [0, 1, 2];
    const values = [0, 1, 0.5];
    expect(sampleCurve(times, values, -5)).toBe(0);
    expect(sampleCurve(times, values, 0.25)).toBeCloseTo(0.25, 6);
    expect(sampleCurve(times, values, 1.5)).toBeCloseTo(0.75, 6);
    expect(sampleCurve(times, values, 9)).toBe(0.5);
  });

  it('returns zero for an empty curve', () => {
    expect(sampleCurve([], [], 1)).toBe(0);
  });
});

describe('computeBgmGainCurve', () => {
  const ceiling = 0.22;

  it('keeps the music at the ceiling through silence', () => {
    const curve = computeBgmGainCurve({
      voiceBuffer: makeVoice([0, 0, 0, 0]),
      totalDurationSec: 4,
      ceilingGain: ceiling,
    });
    expect(curve.times.length).toBeGreaterThan(70);
    expect(curve.gains.every((gain) => Math.abs(gain - ceiling) < 1e-6)).toBe(true);
  });

  it('pulls the music down by the documented decibels under full-level speech', () => {
    const curve = computeBgmGainCurve({
      voiceBuffer: makeVoice([0.2, 0.2, 0.2, 0.2]),
      totalDurationSec: 4,
      ceilingGain: ceiling,
    });
    const expected = ceiling * 10 ** (-BGM_DUCK_DB / 20);
    expect(curveAt(curve, 3)).toBeCloseTo(expected, 4);
    expect(curve.averageGain).toBeLessThan(ceiling);
  });

  it('ducks as soon as speech starts and only lifts back slowly', () => {
    const curve = computeBgmGainCurve({
      voiceBuffer: makeVoice([0, 0.2, 0.2, 0]),
      totalDurationSec: 4,
      ceilingGain: ceiling,
    });
    const ducked = ceiling * 10 ** (-BGM_DUCK_DB / 20);

    // Attack: inside the second window of the onset the music is already down.
    expect(curveAt(curve, 1.05)).toBeLessThan(ceiling * 0.75);
    expect(curveAt(curve, 1.6)).toBeCloseTo(ducked, 3);

    // Release: right after speech ends the music is still ducked, then recovers.
    expect(curveAt(curve, 3.02)).toBeLessThan(ceiling * 0.85);
    expect(curveAt(curve, 3.9)).toBeGreaterThan(ducked + (ceiling - ducked) * 0.8);
  });

  it('recovers to the ceiling after the voiceover ends', () => {
    const curve = computeBgmGainCurve({
      voiceBuffer: makeVoice([0.2, 0.2, 0, 0]),
      totalDurationSec: 4,
      ceilingGain: ceiling,
    });
    expect(curveAt(curve, 3.9)).toBeCloseTo(ceiling, 2);
  });

  it('never exceeds the ceiling or drops under the floor', () => {
    const curve = computeBgmGainCurve({
      voiceBuffer: makeVoice([0.35, 0, 0.35, 0]),
      totalDurationSec: 4,
      ceilingGain: ceiling,
    });
    for (const gain of curve.gains) {
      expect(gain).toBeLessThanOrEqual(ceiling + 1e-9);
      expect(gain).toBeGreaterThanOrEqual(Math.min(BGM_MIN_GAIN, ceiling) - 1e-9);
    }
  });

  it('follows the arrangement energy curve between words', () => {
    const times = [0, 1, 2, 3, 4];
    const options = {
      voiceBuffer: null,
      totalDurationSec: 4,
      ceilingGain: ceiling,
    };
    const flat = computeBgmGainCurve(options);
    const swelled = computeBgmGainCurve({
      ...options,
      energy: { times, values: [0, 1, 0, 1, 0] },
    });
    expect(flat.gains.every((gain) => gain === ceiling)).toBe(true);
    expect(curveAt(swelled, 1)).toBeGreaterThan(ceiling * 0.99);
    expect(curveAt(swelled, 2)).toBeLessThan(ceiling);
  });

  it('covers the whole timeline even when the voiceover is shorter', () => {
    const curve = computeBgmGainCurve({
      voiceBuffer: makeVoice([0.2, 0.2]),
      totalDurationSec: 6,
      ceilingGain: ceiling,
    });
    expect(curve.times[curve.times.length - 1]).toBeGreaterThanOrEqual(5.9);
    expect(curveAt(curve, 5.8)).toBeCloseTo(ceiling, 4);
  });

  it('is deterministic and needs no voice buffer', () => {
    const withoutVoice = computeBgmGainCurve({
      totalDurationSec: 3,
      ceilingGain: ceiling,
    });
    const repeat = computeBgmGainCurve({ totalDurationSec: 3, ceilingGain: ceiling });
    expect(withoutVoice.gains).toEqual(repeat.gains);
    expect(withoutVoice.voiceReference).toBeCloseTo(1e-4, 8);
    expect(withoutVoice.averageGain).toBeCloseTo(ceiling, 6);
  });

  it('returns an empty curve when the ceiling is zero', () => {
    const curve = computeBgmGainCurve({
      voiceBuffer: makeVoice([0.2, 0.2]),
      totalDurationSec: 4,
      ceilingGain: 0,
    });
    expect(curve.times).toEqual([]);
    expect(curve.gains).toEqual([]);
    expect(curve.averageGain).toBe(0);
  });
});
