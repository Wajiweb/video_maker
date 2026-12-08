import { afterEach, describe, expect, it } from 'vitest';
import {
  computeTrimmedChannels,
  decodePcm16Samples,
  encodeMono16kWav,
  encodeMono16kWavBytes,
  pcm16ToAudioBuffer,
  type AudioBufferLike,
} from './audioUtils';

function readAscii(bytes: Uint8Array, start: number, len: number): string {
  return String.fromCharCode(...bytes.slice(start, start + len));
}

describe('encodeMono16kWavBytes & encodeMono16kWav', () => {
  it('produces a valid 16 kHz mono 16-bit RIFF/WAVE header and downsampled payload', () => {
    const srcRate = 48000;
    const durationSec = 1;
    const length = srcRate * durationSec;
    const left = new Float32Array(length);
    const right = new Float32Array(length);
    for (let i = 0; i < length; i += 1) {
      const sample = Math.sin((2 * Math.PI * 440 * i) / srcRate) * 0.5;
      left[i] = sample;
      right[i] = sample;
    }

    const fakeBuffer: AudioBufferLike = {
      sampleRate: srcRate,
      numberOfChannels: 2,
      length,
      duration: durationSec,
      getChannelData: (ch) => (ch === 0 ? left : right),
    };

    const bytes = encodeMono16kWavBytes(fakeBuffer);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    expect(readAscii(bytes, 0, 4)).toBe('RIFF');
    expect(readAscii(bytes, 8, 4)).toBe('WAVE');
    expect(readAscii(bytes, 12, 4)).toBe('fmt ');
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(1); // Mono
    expect(view.getUint32(24, true)).toBe(16000); // 16 kHz
    expect(view.getUint32(28, true)).toBe(32000); // ByteRate = 16000 * 1 * 2
    expect(view.getUint16(34, true)).toBe(16); // BitsPerSample
    expect(readAscii(bytes, 36, 4)).toBe('data');

    const expectedDataBytes = 16000 * 2;
    expect(view.getUint32(40, true)).toBe(expectedDataBytes);
    expect(view.getUint32(4, true)).toBe(36 + expectedDataBytes);
    expect(bytes.byteLength).toBe(44 + expectedDataBytes);

    const blob = encodeMono16kWav(fakeBuffer);
    expect(blob.type).toBe('audio/wav');
    expect(blob.size).toBe(44 + expectedDataBytes);
  });
});

describe('decodePcm16Samples & pcm16ToAudioBuffer', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  });

  it('decodes signed 16-bit little-endian PCM bytes accurately', () => {
    const raw = new ArrayBuffer(6);
    const view = new DataView(raw);
    view.setInt16(0, 0, true);
    view.setInt16(2, 32767, true);
    view.setInt16(4, -32768, true);

    const [channel] = decodePcm16Samples(new Uint8Array(raw), 1);
    expect(channel).toHaveLength(3);
    expect(channel[0]).toBe(0);
    expect(channel[1]).toBeCloseTo(32767 / 32768, 5);
    expect(channel[2]).toBe(-1);
  });

  it('constructs an AudioBuffer from PCM bytes via AudioContext', () => {
    class MockAudioContext {
      sampleRate: number;
      constructor(opts?: { sampleRate?: number }) {
        this.sampleRate = opts?.sampleRate ?? 24000;
      }
      createBuffer(channels: number, length: number, sampleRate: number) {
        const data = Array.from({ length: channels }, () => new Float32Array(length));
        return {
          numberOfChannels: channels,
          length,
          sampleRate,
          duration: length / sampleRate,
          getChannelData: (ch: number) => data[ch],
          copyToChannel: (src: Float32Array, ch: number) => {
            data[ch].set(src);
          },
        };
      }
      close() {
        return Promise.resolve();
      }
    }

    (globalThis as unknown as { window: { AudioContext: typeof MockAudioContext } }).window =
      { AudioContext: MockAudioContext };

    const raw = new ArrayBuffer(4);
    const view = new DataView(raw);
    view.setInt16(0, 16384, true); // +0.5
    view.setInt16(2, -16384, true); // -0.5

    const audioBuffer = pcm16ToAudioBuffer(new Uint8Array(raw), 24000, 1);
    expect(audioBuffer.sampleRate).toBe(24000);
    expect(audioBuffer.length).toBe(2);
    expect(audioBuffer.getChannelData(0)[0]).toBeCloseTo(0.5, 4);
    expect(audioBuffer.getChannelData(0)[1]).toBeCloseTo(-0.5, 4);
  });
});

describe('computeTrimmedChannels', () => {
  it('trims dead air longer than maxSilenceSec while preserving speech segments', () => {
    const rate = 1000;
    const samples = new Float32Array(2000); // 2.0s at 1 kHz
    samples.fill(0.5, 0, 300); // 0.3s speech
    // 0.3s..1.7s = 1.4s of silence
    samples.fill(0.5, 1700, 2000); // 0.3s speech

    const fakeBuffer: AudioBufferLike = {
      sampleRate: rate,
      numberOfChannels: 1,
      length: samples.length,
      getChannelData: () => samples,
    };

    const { channels, trimmed } = computeTrimmedChannels(fakeBuffer, 0.25, 0.015);
    expect(trimmed).toBe(true);
    // 0.3s + 0.25s silence + 0.3s = 0.85s = 850 samples
    expect(channels[0].length).toBe(850);
  });
});
