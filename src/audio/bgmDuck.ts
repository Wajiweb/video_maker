import { computeRmsWindows, type AudioBufferLike } from './audioUtils';

/**
 * Loudness math for the BGM bus. All constants are in dB or seconds so the mix
 * target is auditable: while the narrator is at full level the music sits
 * `BGM_DUCK_DB` lower, and the bus ceiling is capped the moment a voiceover
 * exists, so music can never be mixed above speech.
 */
export const BGM_DUCK_DB = 9.5;
export const BGM_VOICE_CEILING = 0.3;
export const BGM_MIN_GAIN = 0.012;
export const BGM_ATTACK_SEC = 0.045;
export const BGM_RELEASE_SEC = 0.4;
export const BGM_SWELL_DEPTH = 0.3;
export const BGM_WINDOW_SEC = 0.05;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return value < min ? min : value > max ? max : value;
}

function decibelsToGain(db: number): number {
  return 10 ** (db / 20);
}

/**
 * Ceiling for the BGM bus. With a voiceover present the bus is hard-capped at
 * `BGM_VOICE_CEILING`, no matter what the slider says.
 */
export function resolveBgmCeiling(bgmVolume: number, hasVoice: boolean): number {
  const volume = clamp(bgmVolume, 0, 1);
  return hasVoice ? Math.min(volume, BGM_VOICE_CEILING) : volume;
}

function percentile(values: Float32Array, fraction: number): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = Array.from(values).sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.floor(fraction * sorted.length));
  return sorted[index];
}

/** Linear lookup into a [0, durationSec] sampled curve; out of range returns the edge value. */
export function sampleCurve(
  times: ReadonlyArray<number>,
  values: ReadonlyArray<number>,
  timeSec: number,
): number {
  if (times.length === 0 || values.length === 0) {
    return 0;
  }
  if (timeSec <= times[0]) {
    return values[0];
  }
  const last = times.length - 1;
  if (timeSec >= times[last]) {
    return values[last];
  }
  let low = 0;
  let high = last;
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (times[mid] <= timeSec) {
      low = mid;
    } else {
      high = mid;
    }
  }
  const span = times[high] - times[low];
  const ratio = span > 0 ? (timeSec - times[low]) / span : 0;
  return values[low] + (values[high] - values[low]) * ratio;
}

export interface BgmGainCurveOptions {
  voiceBuffer?: AudioBufferLike | null;
  /** Length of the timeline to cover, in seconds. */
  totalDurationSec: number;
  ceilingGain: number;
  duckDb?: number;
  windowSec?: number;
  /** Optional arrangement energy curve in [0, 1]. */
  energy?: { times: ReadonlyArray<number>; values: ReadonlyArray<number> };
  swellDepth?: number;
}

export interface BgmGainCurve {
  times: number[];
  gains: number[];
  windowSec: number;
  voiceReference: number;
  /** Mean gain across the curve, for logging and tests. */
  averageGain: number;
}

/**
 * Continuous, loudness-following gain curve for the BGM bus.
 *
 * `v[i]` is the voice RMS of window `i` normalised by its own 95th percentile,
 * smoothed one-pole with a fast attack (duck as soon as speech starts) and a
 * slow release (do not pop back up between words). The gain is then
 *
 *   g[i] = ceiling · 10^(−duckDb · v[i] / 20) · (1 − depth + depth · e[i])
 *
 * clamped to [BGM_MIN_GAIN, ceiling]. Silence in the voiceover therefore lifts
 * the music, and loud speech pushes it down proportionally instead of toggling.
 */
export function computeBgmGainCurve(
  options: BgmGainCurveOptions,
): BgmGainCurve {
  const { voiceBuffer = null, energy } = options;
  const ceiling = clamp(options.ceilingGain, 0, 1);
  const duckDb = Number.isFinite(options.duckDb as number)
    ? (options.duckDb as number)
    : BGM_DUCK_DB;
  const windowSec =
    Number.isFinite(options.windowSec as number) && (options.windowSec as number) > 0
      ? (options.windowSec as number)
      : BGM_WINDOW_SEC;
  const depth = clamp(
    options.swellDepth ?? BGM_SWELL_DEPTH,
    0,
    1,
  );

  const times: number[] = [];
  const gains: number[] = [];
  if (ceiling <= 0) {
    return { times, gains, windowSec, voiceReference: 0, averageGain: 0 };
  }

  let rms = new Float32Array(0);
  let sampleRate = 48000;
  if (voiceBuffer && voiceBuffer.length > 0) {
    sampleRate = voiceBuffer.sampleRate > 0 ? voiceBuffer.sampleRate : 48000;
    rms = computeRmsWindows(voiceBuffer, Math.max(1, Math.round(sampleRate * windowSec)));
  }

  const reference = Math.max(1e-4, percentile(rms, 0.95));
  const stepSec = windowSec;
  const durationSec = Math.max(0, options.totalDurationSec);
  // Cover the whole timeline, not just the voiceover, so music recovers once speech ends.
  const windowCount = Math.max(rms.length, Math.max(1, Math.ceil(durationSec / stepSec)));

  // One-pole follower with separate attack/release time constants.
  let smoothed = 0;
  let sum = 0;
  for (let i = 0; i < windowCount; i += 1) {
    const t = i * stepSec;
    const raw = i < rms.length ? clamp(rms[i] / reference, 0, 1) : 0;
    const tau = raw > smoothed ? BGM_ATTACK_SEC : BGM_RELEASE_SEC;
    const alpha = 1 - Math.exp(-stepSec / tau);
    smoothed += alpha * (raw - smoothed);

    const ducked = ceiling * decibelsToGain(-duckDb * smoothed);
    const swell = energy ? 1 - depth + depth * clamp(sampleCurve(energy.times, energy.values, t), 0, 1) : 1;
    const gain = clamp(ducked * swell, Math.min(BGM_MIN_GAIN, ceiling), ceiling);
    times.push(t);
    gains.push(gain);
    sum += gain;
  }

  return {
    times,
    gains,
    windowSec: stepSec,
    voiceReference: reference,
    averageGain: windowCount > 0 ? sum / windowCount : 0,
  };
}
