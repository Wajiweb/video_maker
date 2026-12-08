import type { LyricLine } from '../types/lyric';

const TIMESTAMP_AT_START = /^\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/;
const REPEAT_MARKER = /\(\s*(?:\d+\s*[x×]|[x×]\s*\d+)\s*\)/gi;

const MIN_LINE_SEC = 0.05;
const MIN_ESTIMATED_LINE_SEC = 1.4;
const ESTIMATED_SEC_PER_WORD = 0.48;
const ESTIMATED_LINE_PADDING_SEC = 0.6;
const INSTRUMENTAL_SLACK_SEC = 1.0;
const MAX_SYNC_OFFSET_SEC = 10;
const SCRIPT_WEIGHTED_LANGS = /[\u0900-\u097F\u0600-\u06FF\u4E00-\u9FFF]/;

const VITERBI_FRAME_FLOOR = 1e-4;
const VITERBI_DURATION_WEIGHT = 120;
const VITERBI_GAP_WEIGHT = 0.75;
const MIN_SYLLABLE_SEC = 0.05;
const MAX_SYLLABLE_SEC = 6;

export interface VocalSegmentRange {
  startSec: number;
  endSec: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function fractionToSec(raw: string | undefined): number {
  if (!raw) return 0;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value)) return 0;
  if (raw.length === 3) return value / 1000;
  if (raw.length === 2) return value / 100;
  return value / 10;
}

function parseTimestamp(match: RegExpExecArray): number {
  const minutes = Number.parseInt(match[1], 10);
  const seconds = Number.parseInt(match[2], 10);
  return minutes * 60 + seconds + fractionToSec(match[3]);
}

/**
 * Removes leading section/metadata tags such as [Verse 1], [Chorus], or [ar:Artist]
 * while leaving real timestamp tags untouched for the timestamp loop.
 */
function stripLeadingTags(input: string): string {
  let text = input.trim();
  while (text.startsWith('[') && !TIMESTAMP_AT_START.test(text)) {
    const close = text.indexOf(']');
    if (close === -1) break;
    text = text.slice(close + 1).trim();
  }
  return text;
}

function stripStructuralTags(input: string): string {
  let text = input.trim();
  while (text.startsWith('[')) {
    const close = text.indexOf(']');
    if (close === -1) break;
    text = text.slice(close + 1).trim();
  }
  return text.replace(REPEAT_MARKER, '').replace(/\s{2,}/g, ' ').trim();
}

function countWords(text: string): number {
  const words = text.split(/\s+/).filter(Boolean);
  return Math.max(1, words.length);
}

/** Natural spoken/sung length of a line, used to stop lyrics stretching over solos. */
function estimateLineDurationSec(text: string): number {
  return Math.max(
    MIN_ESTIMATED_LINE_SEC,
    countWords(text) * ESTIMATED_SEC_PER_WORD + ESTIMATED_LINE_PADDING_SEC,
  );
}

/** Rough syllable weight so short and long lines share vocal time fairly. */
function lineWeight(text: string): number {
  const words = text.split(/\s+/).filter(Boolean);
  let weight = 0;
  for (const word of words) {
    if (SCRIPT_WEIGHTED_LANGS.test(word)) {
      weight += Math.max(1, Array.from(word).length * 0.8);
      continue;
    }
    const groups = word
      .toLowerCase()
      .replace(/[^a-z]+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (groups.length === 0) {
      weight += 1;
      continue;
    }
    for (const group of groups) {
      weight += Math.max(1, (group.match(/[aeiouy]+/g) ?? []).length);
    }
  }
  return Math.max(1, weight);
}

function normalizeVocalSegments(
  segments: VocalSegmentRange[] | undefined,
  durationSec: number,
): VocalSegmentRange[] {
  if (!segments || segments.length === 0) return [];

  const cleaned = segments
    .filter(
      (segment) =>
        Number.isFinite(segment.startSec) && Number.isFinite(segment.endSec),
    )
    .map((segment) => ({
      startSec: clamp(segment.startSec, 0, durationSec),
      endSec: clamp(segment.endSec, 0, durationSec),
    }))
    .filter((segment) => segment.endSec - segment.startSec > MIN_LINE_SEC)
    .sort((a, b) => a.startSec - b.startSec);

  const merged: VocalSegmentRange[] = [];
  for (const segment of cleaned) {
    const last = merged[merged.length - 1];
    if (last && segment.startSec <= last.endSec + MIN_LINE_SEC) {
      last.endSec = Math.max(last.endSec, segment.endSec);
    } else {
      merged.push({ ...segment });
    }
  }
  return merged;
}

function distributeUntimedLyrics(
  texts: string[],
  songDurationSec: number,
): LyricLine[] {
  const startBound = 0.5;
  const endBound = Math.max(startBound, songDurationSec - 0.5);
  const span = Math.max(0, endBound - startBound);
  const step = texts.length > 0 ? span / texts.length : 0;

  return texts.map((text, index) => {
    const startSec = startBound + index * step;
    const endSec =
      index === texts.length - 1
        ? Math.max(startSec + 0.05, songDurationSec)
        : startBound + (index + 1) * step;
    return {
      id: index + 1,
      text,
      startSec,
      endSec: Math.max(startSec + 0.05, endSec),
    };
  });
}

function percentileOfCurve(values: Float32Array, fraction: number): number {
  if (values.length === 0) return 0;
  const sorted = Float32Array.from(values).sort();
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.round((sorted.length - 1) * fraction)),
  );
  return sorted[index] ?? 0;
}

/** Adaptive vocal-presence floor shared by the pace estimate and the DP gaps. */
function adaptiveVocalThreshold(vocalProb: Float32Array): number {
  if (vocalProb.length === 0) return 1;
  const quiet = percentileOfCurve(vocalProb, 0.25);
  const loud = percentileOfCurve(vocalProb, 0.9);
  return clamp(Math.max(0.16, quiet + 0.08, loud * 0.4), 0, 0.9);
}

/**
 * Dynamic-Programming (Viterbi) syllable-constrained forced aligner.
 *
 * `vocalProb[t]` is a per-frame vocal probability in [0, 1] (see
 * `computeVocalProbabilityCurve`). The singer's intrinsic pace is estimated as
 * `tauSyllable = activeVocalSec / W_total`, so slow ballads stretch and fast
 * tracks compress without any manual tempo guess. A 1D DP then finds the
 * non-overlapping line intervals `[s_i, e_i]` maximizing
 * `sum log(V[t] + 1e-4)` minus a normalized duration-tension penalty, while
 * instrumental gaps cost nothing where `V[t]` is below the adaptive threshold
 * (intros, solos and outros are skipped for free). Intervals are solved with a
 * monotone convex-hull trick, so the whole alignment is O(lines × frames).
 */
export function alignLyricsWithViterbi(
  texts: string[],
  vocalProb: Float32Array,
  fps = 30,
  songDurationSec?: number,
): LyricLine[] {
  const count = texts.length;
  if (count === 0 || vocalProb.length === 0) {
    return [];
  }

  const safeFps = Math.max(1, Math.floor(fps));
  const durationSec =
    Number.isFinite(songDurationSec) && (songDurationSec ?? 0) > 0
      ? (songDurationSec as number)
      : vocalProb.length / safeFps;
  const totalFrames = Math.min(
    vocalProb.length,
    Math.max(2, Math.round(durationSec * safeFps)),
  );
  if (totalFrames < 2) {
    return [];
  }

  const threshold = adaptiveVocalThreshold(vocalProb.subarray(0, totalFrames));
  let activeFrames = 0;
  for (let frame = 0; frame < totalFrames; frame += 1) {
    if (vocalProb[frame] >= threshold) activeFrames += 1;
  }
  if (activeFrames === 0) {
    return distributeUntimedLyrics(texts, durationSec);
  }

  const weights = texts.map(lineWeight);
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  const tauSyllable = clamp(
    activeFrames / safeFps / Math.max(1, totalWeight),
    MIN_SYLLABLE_SEC,
    MAX_SYLLABLE_SEC,
  );

  // Prefix sums: vocal log-evidence and the (silence-free) gap penalty.
  const prefixLog = new Float64Array(totalFrames + 1);
  const prefixGap = new Float64Array(totalFrames + 1);
  for (let frame = 0; frame < totalFrames; frame += 1) {
    prefixLog[frame + 1] =
      prefixLog[frame] + Math.log(vocalProb[frame] + VITERBI_FRAME_FLOOR);
    const excess = Math.max(0, vocalProb[frame] - threshold);
    prefixGap[frame + 1] = prefixGap[frame] + excess * VITERBI_GAP_WEIGHT;
  }

  // Back-pointers per line: the line's start frame and the previous line's end
  // frame (they differ when a zero-penalty instrumental gap is skipped).
  const backStarts: Int32Array[] = [];
  const backPrevEnds: Int32Array[] = [];
  let prevDp = new Float64Array(totalFrames + 1).fill(Number.NEGATIVE_INFINITY);
  let dpCur = new Float64Array(totalFrames + 1).fill(Number.NEGATIVE_INFINITY);

  // Monotone convex hull trick buffers (slopes are strictly increasing).
  const hullSlope = new Float64Array(totalFrames + 2);
  const hullIntercept = new Float64Array(totalFrames + 2);
  const hullStart = new Int32Array(totalFrames + 2);
  const hullPrevEnd = new Int32Array(totalFrames + 2);

  for (let line = 0; line < count; line += 1) {
    const weight = weights[line];
    const targetFrames = Math.max(1, weight * tauSyllable * safeFps);
    const sigmaFrames = Math.max(
      Math.max(0.4, weight * tauSyllable) * safeFps,
      1e-6,
    );
    const curvature = VITERBI_DURATION_WEIGHT / (sigmaFrames * sigmaFrames);
    const minFrames = Math.max(1, Math.round(targetFrames * 0.25));

    dpCur.fill(Number.NEGATIVE_INFINITY);
    const lineStarts = new Int32Array(totalFrames + 1).fill(-1);
    const linePrevEnds = new Int32Array(totalFrames + 1).fill(0);
    backStarts.push(lineStarts);
    backPrevEnds.push(linePrevEnds);

    let head = 0;
    let tail = -1;
    let runningMax = line === 0 ? 0 : Number.NEGATIVE_INFINITY;
    let runningMaxFrame = 0;

    for (let end = 1; end <= totalFrames; end += 1) {
      const start = end - minFrames;
      if (start >= 0) {
        if (line > 0) {
          const previous = prevDp[start];
          if (Number.isFinite(previous)) {
            const candidate = previous + prefixGap[start];
            if (candidate > runningMax) {
              runningMax = candidate;
              runningMaxFrame = start;
            }
          }
        }
        if (Number.isFinite(runningMax)) {
          const comeFrom = runningMax - prefixGap[start];
          const slope = 2 * curvature * start;
          const intercept =
            comeFrom - prefixLog[start] - curvature * start * start;
          // Drop hull lines made obsolete by the new (steeper) line.
          while (tail > head) {
            const m1 = hullSlope[tail - 1];
            const b1 = hullIntercept[tail - 1];
            const m2 = hullSlope[tail];
            const b2 = hullIntercept[tail];
            if ((b1 - b2) * (slope - m2) >= (b2 - intercept) * (m2 - m1)) {
              tail -= 1;
            } else {
              break;
            }
          }
          tail += 1;
          hullSlope[tail] = slope;
          hullIntercept[tail] = intercept;
          hullStart[tail] = start;
          hullPrevEnd[tail] = runningMaxFrame;
        }
      }

      const query = end - targetFrames;
      while (
        head < tail &&
        hullSlope[head] * query + hullIntercept[head] <=
          hullSlope[head + 1] * query + hullIntercept[head + 1]
      ) {
        head += 1;
      }
      if (head > tail) continue;
      dpCur[end] =
        prefixLog[end] +
        hullSlope[head] * query +
        hullIntercept[head] -
        curvature * query * query;
      lineStarts[end] = hullStart[head];
      linePrevEnds[end] = hullPrevEnd[head];
    }

    const swap = prevDp;
    prevDp = dpCur;
    dpCur = swap;
  }

  let bestEnd = -1;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (let end = 1; end <= totalFrames; end += 1) {
    const value = prevDp[end];
    if (Number.isFinite(value) && value > bestScore) {
      bestScore = value;
      bestEnd = end;
    }
  }
  if (bestEnd < 0) {
    return distributeUntimedLyrics(texts, durationSec);
  }

  const starts = new Int32Array(count);
  const ends = new Int32Array(count);
  let cursor = bestEnd;
  for (let line = count - 1; line >= 0; line -= 1) {
    ends[line] = cursor;
    starts[line] = Math.max(0, backStarts[line][cursor]);
    cursor = backPrevEnds[line][cursor];
  }

  return texts.map((text, index) => {
    const startSec = clamp(starts[index] / safeFps, 0, durationSec);
    const endSec = clamp(
      Math.max(startSec + MIN_LINE_SEC, ends[index] / safeFps),
      startSec + MIN_LINE_SEC,
      Math.max(startSec + MIN_LINE_SEC, durationSec),
    );
    return { id: index + 1, text, startSec, endSec };
  });
}

/** Maps an offset into total vocal time back onto the wall clock. */
function wallClockAtOffset(
  segments: VocalSegmentRange[],
  offsetSec: number,
): { sec: number; segIndex: number } {
  let remaining = Math.max(0, offsetSec);
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index];
    const length = segment.endSec - segment.startSec;
    if (remaining < length || index === segments.length - 1) {
      return {
        sec: Math.min(segment.endSec, segment.startSec + remaining),
        segIndex: index,
      };
    }
    remaining -= length;
  }
  const last = segments[segments.length - 1];
  return { sec: last.endSec, segIndex: segments.length - 1 };
}

/**
 * Spreads untimed lyrics across detected vocal regions by syllable weight, so
 * the first line lands on the first sung note and instrumental breaks are
 * skipped rather than filled with lyrics. A line never stretches across a
 * music-only gap: it ends at the segment boundary instead.
 */
function distributeUntimedLyricsAcrossVocals(
  texts: string[],
  segments: VocalSegmentRange[],
  songDurationSec: number,
): LyricLine[] {
  const weights = texts.map(lineWeight);
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  const vocalTotalSec = segments.reduce(
    (sum, segment) => sum + (segment.endSec - segment.startSec),
    0,
  );
  let cumulative = 0;

  return texts.map((text, index) => {
    const share =
      totalWeight > 0
        ? (vocalTotalSec * weights[index]) / totalWeight
        : vocalTotalSec / Math.max(1, texts.length);
    const sliceStart = Math.min(cumulative, vocalTotalSec);
    const sliceEnd = Math.min(cumulative + share, vocalTotalSec);
    cumulative += share;

    const start = wallClockAtOffset(segments, sliceStart);
    const end = wallClockAtOffset(
      segments,
      Math.max(sliceStart, sliceEnd - 1e-4),
    );
    const startSec = clamp(start.sec, 0, songDurationSec);
    const naturalEnd =
      end.segIndex === start.segIndex
        ? end.sec
        : segments[start.segIndex].endSec;
    const maxEnd = Math.max(startSec + MIN_LINE_SEC, songDurationSec);
    const endSec = clamp(
      Math.max(startSec + MIN_LINE_SEC, naturalEnd),
      startSec + MIN_LINE_SEC,
      maxEnd,
    );

    return {
      id: index + 1,
      text,
      startSec,
      endSec,
    };
  });
}

function resolveTailEndSec(
  startSec: number,
  estimatedDur: number,
  songDurationSec: number,
  lastVocalEndSec: number | null,
): number {
  if (lastVocalEndSec === null) {
    return Math.max(startSec + MIN_LINE_SEC, songDurationSec);
  }
  const naturalEnd = startSec + estimatedDur + INSTRUMENTAL_SLACK_SEC;
  const tailEnd = Math.min(
    songDurationSec,
    Math.max(naturalEnd, lastVocalEndSec + INSTRUMENTAL_SLACK_SEC),
  );
  return Math.min(
    songDurationSec,
    Math.max(startSec + MIN_LINE_SEC, tailEnd),
  );
}

/**
 * Tolerantly parses LRC or plain-text lyrics into chronological LyricLine entries.
 * Supports [mm:ss], [mm:ss.xx], and [mm:ss.xxx] timestamps, multiple timestamps per
 * line, section headers, and an even-distribution fallback for untimed lyrics.
 *
 * When `vocalSegments` are supplied, timestamped lines are clamped to their
 * natural sung length so they never stretch across an instrumental solo, and
 * untimed lyrics are distributed across the vocal regions only.
 *
 * When `vocalProb` (per-frame vocal probability) is supplied, untimed lyrics are
 * instead forced-aligned with `alignLyricsWithViterbi`, which infers the singer's
 * real syllable pace from the track and skips instrumental sections.
 */
export function parseLyricText(
  rawText: string,
  songDurationSec: number,
  vocalSegments?: VocalSegmentRange[],
  vocalProb?: Float32Array | null,
  fps = 30,
): LyricLine[] {
  const duration =
    Number.isFinite(songDurationSec) && songDurationSec > 0
      ? songDurationSec
      : 1;

  const sourceLines = rawText.replace(/\r\n?/g, '\n').split('\n');
  const timed: Array<{ startSec: number; text: string; order: number }> = [];
  const untimed: string[] = [];
  let order = 0;

  for (const rawLine of sourceLines) {
    let remaining = rawLine.trim();
    if (!remaining) continue;

    remaining = stripLeadingTags(remaining);
    if (!remaining) continue;

    const stamps: number[] = [];
    let match = TIMESTAMP_AT_START.exec(remaining);
    while (match) {
      stamps.push(parseTimestamp(match));
      remaining = remaining.slice(match[0].length).trim();
      match = TIMESTAMP_AT_START.exec(remaining);
    }

    const text = stripStructuralTags(remaining);
    if (!text) continue;

    if (stamps.length === 0) {
      untimed.push(text);
      continue;
    }

    for (const startSec of stamps) {
      timed.push({ startSec, text, order: order++ });
    }
  }

  const normalizedSegments = normalizeVocalSegments(vocalSegments, duration);

  if (timed.length === 0) {
    if (vocalProb && vocalProb.length > 0 && untimed.length > 0) {
      const aligned = alignLyricsWithViterbi(
        untimed,
        vocalProb,
        fps,
        duration,
      );
      if (aligned.length > 0) {
        return aligned;
      }
    }
    if (normalizedSegments.length > 0) {
      return distributeUntimedLyricsAcrossVocals(
        untimed,
        normalizedSegments,
        duration,
      );
    }
    return distributeUntimedLyrics(untimed, duration);
  }

  const sorted = [...timed].sort(
    (a, b) => a.startSec - b.startSec || a.order - b.order,
  );
  const lastVocalEndSec =
    normalizedSegments.length > 0
      ? normalizedSegments[normalizedSegments.length - 1].endSec
      : null;

  return sorted.map((entry, index) => {
    const next = sorted[index + 1];
    const estimatedDur = estimateLineDurationSec(entry.text);
    const startSec = entry.startSec;
    const endSec = next
      ? Math.min(
          duration,
          Math.max(
            startSec + MIN_LINE_SEC,
            Math.min(
              next.startSec,
              startSec + estimatedDur + INSTRUMENTAL_SLACK_SEC,
            ),
          ),
        )
      : resolveTailEndSec(startSec, estimatedDur, duration, lastVocalEndSec);
    return {
      id: index + 1,
      text: entry.text,
      startSec,
      endSec,
    };
  });
}

/**
 * Returns a shifted copy of the lyrics. Timings are clamped to the song and
 * `offsetSec` is capped to ±10s, matching the project schema.
 */
export function applySyncOffset(
  lines: LyricLine[],
  offsetSec: number,
  songDurationSec: number,
): LyricLine[] {
  const hasDuration = Number.isFinite(songDurationSec) && songDurationSec > 0;
  const duration = hasDuration ? songDurationSec : Number.POSITIVE_INFINITY;
  const offset = Number.isFinite(offsetSec)
    ? clamp(offsetSec, -MAX_SYNC_OFFSET_SEC, MAX_SYNC_OFFSET_SEC)
    : 0;

  return lines.map((line) => {
    const maxStart = hasDuration ? Math.max(0, duration - MIN_LINE_SEC) : duration;
    const startSec = clamp(line.startSec + offset, 0, maxStart);
    const shiftedEnd = Math.max(startSec + MIN_LINE_SEC, line.endSec + offset);
    const endSec = clamp(
      shiftedEnd,
      startSec + MIN_LINE_SEC,
      Math.max(startSec + MIN_LINE_SEC, duration),
    );
    return { ...line, startSec, endSec };
  });
}

function formatLrcTimestamp(sec: number): string {
  const safeSec = Number.isFinite(sec) ? Math.max(0, sec) : 0;
  const totalCentis = Math.round(safeSec * 100);
  const minutes = Math.floor(totalCentis / 6000);
  const seconds = Math.floor((totalCentis % 6000) / 100);
  const centis = totalCentis % 100;
  return `[${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(centis).padStart(2, '0')}]`;
}

/**
 * Serializes lyric lines back into copyable [mm:ss.xx] LRC text.
 */
export function formatLyricsToLrc(lines: LyricLine[]): string {
  return lines
    .map((line) => `${formatLrcTimestamp(line.startSec)} ${line.text}`)
    .join('\n');
}
