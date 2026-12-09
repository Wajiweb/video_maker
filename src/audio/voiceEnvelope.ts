import { sampleEnvelope } from '../render/lipSync';
import { computeRmsWindows, type AudioBufferLike } from './audioUtils';

export interface VoiceEnvelope {
  /** Normalized loudness in [0, 1], one value per `rateHz` window. */
  data: Float32Array;
  rateHz: number;
  durationSec: number;
}

const MIN_REFERENCE_RMS = 1e-4;

function percentile95(values: Float32Array): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = Array.from(values).sort((a, b) => a - b);
  const index = Math.min(
    sorted.length - 1,
    Math.floor(0.95 * sorted.length),
  );
  return sorted[index];
}

/**
 * Single symmetric 3-tap pass. Reads only from the input array, so the result
 * is identical no matter which frame or order the caller renders in.
 */
function smooth3Tap(input: Float32Array): Float32Array {
  const last = input.length - 1;
  const output = new Float32Array(input.length);
  for (let i = 0; i <= last; i += 1) {
    const prev = input[Math.max(0, i - 1)];
    const next = input[Math.min(last, i + 1)];
    output[i] = 0.25 * prev + 0.5 * input[i] + 0.25 * next;
  }
  return output;
}

/**
 * Loudness envelope of the raw voiceover. Derived from the voice buffer only —
 * never from the mixed output, which already contains ducked BGM and SFX.
 */
export function computeVoiceEnvelope(
  buffer: AudioBufferLike,
  rateHz = 60,
): VoiceEnvelope {
  const safeRate = Number.isFinite(rateHz) && rateHz > 0 ? rateHz : 60;
  const windowSamples = Math.max(1, Math.round(buffer.sampleRate / safeRate));
  const rms = computeRmsWindows(buffer, windowSamples);
  const reference = Math.max(MIN_REFERENCE_RMS, percentile95(rms));

  const normalized = new Float32Array(rms.length);
  for (let i = 0; i < rms.length; i += 1) {
    normalized[i] = Math.min(1, rms[i] / reference);
  }

  return {
    data: smooth3Tap(normalized),
    rateHz: safeRate,
    durationSec: buffer.length / buffer.sampleRate,
  };
}

export { sampleEnvelope as sampleVoiceEnvelope };
