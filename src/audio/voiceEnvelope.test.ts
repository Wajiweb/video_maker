import { describe, expect, it } from 'vitest';
import type { AudioBufferLike } from './audioUtils';
import { computeVoiceEnvelope, sampleVoiceEnvelope } from './voiceEnvelope';

function makeBuffer(
  channels: Float32Array[],
  sampleRate = 48000,
): AudioBufferLike {
  return {
    sampleRate,
    numberOfChannels: channels.length,
    length: channels[0].length,
    getChannelData: (channel: number) => channels[channel],
  };
}

function makeSine(
  seconds: number,
  amplitude: number,
  sampleRate = 48000,
  frequency = 220,
): Float32Array {
  const length = Math.round(seconds * sampleRate);
  const data = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    data[i] = amplitude * Math.sin((2 * Math.PI * frequency * i) / sampleRate);
  }
  return data;
}

describe('computeVoiceEnvelope', () => {
  it('returns all zeros for silence', () => {
    const envelope = computeVoiceEnvelope(
      makeBuffer([new Float32Array(48000)]),
    );
    expect(envelope.rateHz).toBe(60);
    expect(envelope.durationSec).toBeCloseTo(1, 6);
    expect(envelope.data.length).toBe(60);
    expect(Array.from(envelope.data).every((value) => value === 0)).toBe(true);
  });

  it('normalizes a full-scale sine to roughly 1', () => {
    const envelope = computeVoiceEnvelope(makeBuffer([makeSine(1, 1)]));
    const peak = Math.max(...Array.from(envelope.data));
    expect(peak).toBeGreaterThan(0.85);
    expect(peak).toBeLessThanOrEqual(1);
  });

  it('tracks relative loudness inside one signal', () => {
    const loudHalf = makeSine(0.5, 0.8);
    const quietHalf = makeSine(0.5, 0.2);
    const data = new Float32Array(loudHalf.length + quietHalf.length);
    data.set(loudHalf, 0);
    data.set(quietHalf, loudHalf.length);

    const envelope = computeVoiceEnvelope(makeBuffer([data]));
    const quietStart = Math.floor(envelope.data.length / 2) + 3;
    expect(envelope.data[3]).toBeGreaterThan(0.85);
    expect(envelope.data[quietStart]).toBeLessThan(0.4);
  });

  it('is deterministic and order independent', () => {
    const buffer = makeBuffer([makeSine(0.5, 0.6), makeSine(0.5, 0.4)]);
    const first = computeVoiceEnvelope(buffer);
    const second = computeVoiceEnvelope(buffer);
    expect(Array.from(second.data)).toEqual(Array.from(first.data));
  });

  it('keeps every value inside [0, 1]', () => {
    const envelope = computeVoiceEnvelope(
      makeBuffer([makeSine(0.4, 2.5)]),
    );
    for (const value of envelope.data) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
  });

  it('samples with linear interpolation and clamps out-of-range times', () => {
    const envelope = { data: new Float32Array([0, 1]), rateHz: 1, durationSec: 2 };
    expect(sampleVoiceEnvelope(envelope, 0)).toBe(0);
    expect(sampleVoiceEnvelope(envelope, 0.5)).toBeCloseTo(0.5, 6);
    expect(sampleVoiceEnvelope(envelope, 1)).toBe(1);
    expect(sampleVoiceEnvelope(envelope, 99)).toBe(1);
    expect(sampleVoiceEnvelope(envelope, -5)).toBe(0);
  });
});
