import { describe, expect, it } from 'vitest';
import {
  detectSpeechSegments,
  gapAfter,
  speechSecBefore,
  totalSpeechSec,
} from './speechMap';

const SAMPLE_RATE = 16000;

function makeVoice(
  totalSec: number,
  spans: Array<[number, number]>,
  noise = 0.002,
) {
  const length = Math.round(SAMPLE_RATE * totalSec);
  const data = new Float32Array(length);
  for (const [start, end] of spans) {
    for (
      let i = Math.round(start * SAMPLE_RATE);
      i < Math.round(end * SAMPLE_RATE);
      i += 1
    ) {
      const t = i / SAMPLE_RATE;
      const envelope =
        Math.min(1, (t - start) / 0.02) * Math.min(1, (end - t) / 0.02);
      data[i] = 0.3 * envelope * Math.sin(2 * Math.PI * 160 * t);
    }
  }
  let seed = 12345;
  for (let i = 0; i < length; i += 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data[i] += ((seed / 0xffffffff) * 2 - 1) * noise;
  }
  return {
    sampleRate: SAMPLE_RATE,
    numberOfChannels: 1,
    length,
    duration: totalSec,
    getChannelData: () => data,
  };
}

describe('detectSpeechSegments', () => {
  it('finds the voiced stretches and ignores the silence around them', () => {
    const voice = makeVoice(9, [
      [1, 3.2],
      [4.4, 6.6],
    ]);

    const segments = detectSpeechSegments(voice);

    expect(segments).toHaveLength(2);
    expect(segments[0].startSec).toBeGreaterThan(0.9);
    expect(segments[0].startSec).toBeLessThan(1.05);
    expect(segments[0].endSec).toBeGreaterThan(3.15);
    expect(segments[0].endSec).toBeLessThan(3.3);
    expect(segments[1].startSec).toBeGreaterThan(4.3);
    expect(segments[1].endSec).toBeLessThan(6.7);
  });

  it('keeps a phrase together across a gap shorter than a breath', () => {
    const voice = makeVoice(4, [
      [0.5, 1.5],
      [1.62, 2.6],
    ]);

    expect(detectSpeechSegments(voice)).toHaveLength(1);
  });

  it('returns nothing for audio with no speech in it', () => {
    expect(detectSpeechSegments(makeVoice(3, []))).toEqual([]);
    expect(detectSpeechSegments(makeVoice(3, [], 0))).toEqual([]);
  });

  it('reports voiced time and the gaps between phrases', () => {
    const voice = makeVoice(9, [
      [1, 3],
      [4, 6],
    ]);
    const segments = detectSpeechSegments(voice);

    expect(totalSpeechSec(segments)).toBeGreaterThan(3.9);
    expect(totalSpeechSec(segments)).toBeLessThan(4.2);
    expect(speechSecBefore(segments, 2)).toBeGreaterThan(0.9);
    expect(speechSecBefore(segments, 2)).toBeLessThan(1.1);

    const gap = gapAfter(segments, 0);
    expect(gap).not.toBeNull();
    expect(gap?.startSec).toBeCloseTo(segments[0].endSec, 5);
    expect(gap?.endSec).toBeCloseTo(segments[1].startSec, 5);
    expect(gapAfter(segments, 1)).toBeNull();
  });
});
