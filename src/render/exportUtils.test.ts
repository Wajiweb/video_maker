import { describe, expect, it } from 'vitest';
import type { AudioBufferLike } from '../audio/audioUtils';
import {
  computeExportMetrics,
  computeFrameTimestampSec,
  computeTotalFrameCount,
  sliceAudioBufferIntoPlanarChunks,
} from './exportUtils';

describe('sliceAudioBufferIntoPlanarChunks', () => {
  it('slices stereo AudioBuffer into exact f32-planar chunks preserving sample count and channel data', () => {
    const sampleRate = 48000;
    const totalFrames = 100000; // 2 chunks of 48000 + 1 tail chunk of 4000
    const left = new Float32Array(totalFrames);
    const right = new Float32Array(totalFrames);

    for (let i = 0; i < totalFrames; i += 1) {
      left[i] = Math.sin(i * 0.01);
      right[i] = Math.cos(i * 0.01);
    }

    const fakeBuffer: AudioBufferLike = {
      sampleRate,
      numberOfChannels: 2,
      length: totalFrames,
      duration: totalFrames / sampleRate,
      getChannelData: (ch) => (ch === 0 ? left : right),
    };

    const chunks = sliceAudioBufferIntoPlanarChunks(fakeBuffer, 48000);
    expect(chunks).toHaveLength(3);
    expect(chunks.map((c) => c.frameCount)).toEqual([48000, 48000, 4000]);
    expect(chunks.reduce((sum, c) => sum + c.frameCount, 0)).toBe(totalFrames);
    expect(chunks[0].timestampSec).toBe(0);
    expect(chunks[1].timestampSec).toBeCloseTo(1.0, 5);
    expect(chunks[2].timestampSec).toBeCloseTo(96000 / 48000, 5);

    // Verify planar layout on chunk 2: [0..3999] = left[96000..99999], [4000..7999] = right[96000..99999]
    const tail = chunks[2];
    expect(tail.data.length).toBe(4000 * 2);
    expect(tail.data[0]).toBeCloseTo(left[96000], 6);
    expect(tail.data[3999]).toBeCloseTo(left[99999], 6);
    expect(tail.data[4000]).toBeCloseTo(right[96000], 6);
    expect(tail.data[7999]).toBeCloseTo(right[99999], 6);
  });

  it('returns empty array for zero-length buffers', () => {
    const empty: AudioBufferLike = {
      sampleRate: 48000,
      numberOfChannels: 2,
      length: 0,
      getChannelData: () => new Float32Array(0),
    };
    expect(sliceAudioBufferIntoPlanarChunks(empty)).toEqual([]);
  });
});

describe('30 FPS frame count, timestamps, and ETA math', () => {
  it('computes frame counts and exact frame timestamps at 30 FPS', () => {
    expect(computeTotalFrameCount(10, 30)).toBe(300);
    expect(computeTotalFrameCount(0.01, 30)).toBe(1);
    expect(computeFrameTimestampSec(0, 30)).toBe(0);
    expect(computeFrameTimestampSec(15, 30)).toBeCloseTo(0.5, 6);
    expect(computeFrameTimestampSec(90, 30)).toBeCloseTo(3.0, 6);
  });

  it('computes render FPS, percent, and ETA from elapsed milliseconds', () => {
    const initial = computeExportMetrics(0, 300, 10);
    expect(initial.percent).toBe(0);
    expect(initial.etaSec).toBeNull();

    // 150 frames rendered in 2500ms => 60 fps, 150 remaining => 2.5s (~3s) ETA
    const mid = computeExportMetrics(150, 300, 2500);
    expect(mid.percent).toBe(50);
    expect(mid.fps).toBe(60);
    expect(mid.etaSec).toBe(3);

    const done = computeExportMetrics(300, 300, 5000);
    expect(done.percent).toBe(100);
    expect(done.etaSec).toBe(0);
  });
});
