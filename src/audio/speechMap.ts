import { computeRmsWindows, type AudioBufferLike } from './audioUtils';

/**
 * Where the voice actually is inside the audio file.
 *
 * A word-ratio estimate spreads the script across the whole file, so it drifts
 * by however much silence the recording has: a 1.5 s breath before the first
 * sentence, a pause between two scenes, a trailing tail. Editors work from the
 * waveform, so this maps the speech itself — every stretch of voiced audio and
 * every gap between them — and the aligner lays words onto that map instead of
 * onto the clock.
 */

export interface SpeechSegment {
  startSec: number;
  endSec: number;
}

export interface SpeechMapOptions {
  /** Runs shorter than this are treated as mouth noise, not speech. */
  minSpeechSec?: number;
  /** Gaps shorter than this do not split a phrase. */
  minGapSec?: number;
  /** Edges are padded so word boundaries do not sit exactly on the threshold. */
  padSec?: number;
  /** Threshold as a share of the way from the noise floor to the loud level. */
  thresholdRatio?: number;
}

const DEFAULT_MIN_SPEECH_SEC = 0.06;
const DEFAULT_MIN_GAP_SEC = 0.2;
const DEFAULT_PAD_SEC = 0.03;
const DEFAULT_THRESHOLD_RATIO = 0.1;
const WINDOW_SEC = 0.01;

function percentile(sorted: Float32Array, fraction: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.round((sorted.length - 1) * fraction)),
  );
  return sorted[index];
}

/**
 * Detects voiced stretches in a voiceover. Deterministic and DOM-free: it only
 * reads channel data, so it runs identically on the main thread and in tests.
 */
export function detectSpeechSegments(
  buffer: AudioBufferLike,
  options: SpeechMapOptions = {},
): SpeechSegment[] {
  const {
    minSpeechSec = DEFAULT_MIN_SPEECH_SEC,
    minGapSec = DEFAULT_MIN_GAP_SEC,
    padSec = DEFAULT_PAD_SEC,
    thresholdRatio = DEFAULT_THRESHOLD_RATIO,
  } = options;

  const sampleRate = buffer.sampleRate;
  const durationSec =
    buffer.duration ??
    (sampleRate > 0 ? buffer.length / sampleRate : 0);
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    return [];
  }

  const windowSamples = Math.max(1, Math.round(sampleRate * WINDOW_SEC));
  const rms = computeRmsWindows(buffer, windowSamples);
  if (rms.length === 0) {
    return [];
  }

  const sorted = Float32Array.from(rms).sort();
  const floor = percentile(sorted, 0.1);
  const loud = percentile(sorted, 0.95);
  if (loud - floor < 1e-5) {
    // Flat level: silence, a tone, or a bed with no speech in it.
    return [];
  }
  if (loud < floor * 4) {
    // Under ~12 dB of headroom there is no voice here, only a steady bed.
    return [];
  }
  const threshold = floor + (loud - floor) * thresholdRatio;

  const runs: Array<{ start: number; end: number }> = [];
  let runStart = -1;
  for (let i = 0; i < rms.length; i += 1) {
    const voiced = rms[i] > threshold;
    if (voiced && runStart < 0) {
      runStart = i;
    } else if (!voiced && runStart >= 0) {
      runs.push({ start: runStart, end: i });
      runStart = -1;
    }
  }
  if (runStart >= 0) {
    runs.push({ start: runStart, end: rms.length });
  }
  if (runs.length === 0) {
    return [];
  }

  // Close gaps too short to be a breath, so a phrase stays one phrase.
  const merged: Array<{ start: number; end: number }> = [runs[0]];
  for (let i = 1; i < runs.length; i += 1) {
    const previous = merged[merged.length - 1];
    const gapSec = (runs[i].start - previous.end) * WINDOW_SEC;
    if (gapSec < minGapSec) {
      previous.end = runs[i].end;
    } else {
      merged.push({ ...runs[i] });
    }
  }

  const segments: SpeechSegment[] = [];
  for (const run of merged) {
    const startSec = Math.max(0, run.start * WINDOW_SEC - padSec);
    const endSec = Math.min(durationSec, run.end * WINDOW_SEC + padSec);
    if (endSec - startSec < minSpeechSec) continue;
    segments.push({
      startSec: Number(startSec.toFixed(3)),
      endSec: Number(endSec.toFixed(3)),
    });
  }

  return segments;
}

/** Total voiced time across every segment. */
export function totalSpeechSec(segments: readonly SpeechSegment[]): number {
  return segments.reduce(
    (sum, segment) => sum + Math.max(0, segment.endSec - segment.startSec),
    0,
  );
}

/** Voiced time elapsed before `timeSec`. */
export function speechSecBefore(
  segments: readonly SpeechSegment[],
  timeSec: number,
): number {
  let total = 0;
  for (const segment of segments) {
    if (timeSec <= segment.startSec) break;
    total += Math.min(timeSec, segment.endSec) - segment.startSec;
  }
  return Math.max(0, total);
}

/**
 * The gap that follows segment `index`, or null at the end of the map.
 * Leading silence before the first segment is not a gap: it belongs to nobody.
 */
export function gapAfter(
  segments: readonly SpeechSegment[],
  index: number,
): { startSec: number; endSec: number } | null {
  const current = segments[index];
  const next = segments[index + 1];
  if (!current || !next) return null;
  return { startSec: current.endSec, endSec: next.startSec };
}
