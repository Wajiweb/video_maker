import type { Scene } from '../types/script';
import type { SyncedScene, TimedWord } from '../types/timeline';
import { encodeMono16kWav, type AudioBufferLike } from './audioUtils';
import {
  detectSpeechSegments,
  totalSpeechSec,
  type SpeechSegment,
} from './speechMap';

export interface WhisperWord {
  word: string;
  start: number;
  end: number;
}

interface GroqVerboseJsonResponse {
  text?: string;
  words?: Array<{
    word?: string;
    start?: number;
    end?: number;
  }>;
  error?: {
    message?: string;
  };
}

function tokenizeDisplayWords(narration: string): string[] {
  return narration
    .trim()
    .split(/\s+/)
    .filter((token) => token.length > 0);
}

function computeTokenWeight(word: string): number {
  const clean = word.replace(/[^\p{L}\p{N}]/gu, '');
  let weight = Math.max(0.6, clean.length * 0.14 + 0.5);
  if (/[.!?…]["')]*$/.test(word)) {
    weight += 1.6;
  } else if (/[,;:—–-]["')]*$/.test(word)) {
    weight += 0.7;
  }
  return weight;
}

/**
 * Distributes TimedWord timestamps across [startSec, endSec] using character + punctuation weights.
 */
export function distributeWordsInWindow(
  narration: string,
  startSec: number,
  endSec: number,
): TimedWord[] {
  const tokens = tokenizeDisplayWords(narration);
  if (tokens.length === 0) {
    return [];
  }

  const safeStart = Math.max(0, startSec);
  const safeEnd = Math.max(safeStart + 0.05, endSec);
  const totalWindow = safeEnd - safeStart;
  const weights = tokens.map(computeTokenWeight);
  const totalWeight = weights.reduce((sum, w) => sum + w, 0) || tokens.length;

  const timed: TimedWord[] = [];
  let cursor = safeStart;

  for (let i = 0; i < tokens.length; i += 1) {
    const slice = (weights[i] / totalWeight) * totalWindow;
    const wordEnd = i === tokens.length - 1 ? safeEnd : cursor + slice;
    timed.push({
      word: tokens[i],
      startSec: Number(cursor.toFixed(3)),
      endSec: Number(wordEnd.toFixed(3)),
    });
    cursor = wordEnd;
  }

  return timed;
}

/**
 * Mode 2: 100% offline punctuation-weighted word-ratio scene & word alignment.
 */
export function alignOfflineWordRatio(
  scenes: Scene[],
  totalDurationSec: number,
): SyncedScene[] {
  if (scenes.length === 0) {
    return [];
  }

  const safeTotal = Math.max(scenes.length * 0.2, totalDurationSec);
  const sceneWeights = scenes.map((scene) => {
    const tokens = tokenizeDisplayWords(scene.narration);
    if (tokens.length === 0) return 1;
    return tokens.reduce((sum, token) => sum + computeTokenWeight(token), 0);
  });

  const totalWeight = sceneWeights.reduce((sum, w) => sum + w, 0) || scenes.length;
  const synced: SyncedScene[] = [];
  let cursor = 0;

  for (let i = 0; i < scenes.length; i += 1) {
    const sceneDuration = (sceneWeights[i] / totalWeight) * safeTotal;
    const startSec = Number(cursor.toFixed(3));
    const endSec =
      i === scenes.length - 1
        ? Number(safeTotal.toFixed(3))
        : Number((cursor + sceneDuration).toFixed(3));

    synced.push({
      ...scenes[i],
      startSec,
      endSec,
      words: distributeWordsInWindow(scenes[i].narration, startSec, endSec),
    });
    cursor = endSec;
  }

  return synced;
}

type BreakKind = 'none' | 'clause' | 'sentence';

interface SpeechToken {
  sceneIndex: number;
  wordIndex: number;
  display: string;
  weight: number;
  breakKind: BreakKind;
}

function breakKindOf(word: string): BreakKind {
  if (/[.!?…]["')]*$/.test(word)) return 'sentence';
  if (/[,;:—–-]["')]*$/.test(word)) return 'clause';
  return 'none';
}

/** Speech time only: pauses come from the audio, so punctuation adds no weight. */
function speechWeight(word: string): number {
  const clean = word.replace(/[^\p{L}\p{N}]/gu, '');
  return Math.max(0.6, clean.length * 0.14 + 0.5);
}

/** The silence that contains (or sits closest to) the span between two times. */
function gapBetween(
  segments: readonly SpeechSegment[],
  fromSec: number,
  toSec: number,
  toleranceSec: number,
): { startSec: number; endSec: number } | null {
  let best: { startSec: number; endSec: number } | null = null;
  let bestDistance = Infinity;
  for (let i = 0; i < segments.length - 1; i += 1) {
    const gap = { startSec: segments[i].endSec, endSec: segments[i + 1].startSec };
    const distance =
      fromSec > gap.endSec
        ? fromSec - gap.endSec
        : toSec < gap.startSec
          ? gap.startSec - toSec
          : 0;
    if (distance <= toleranceSec && distance < bestDistance) {
      best = gap;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * Mode 2b: offline alignment driven by the waveform.
 *
 * Words are laid onto detected speech rather than onto the clock, so a breath
 * before the first sentence or a pause between two scenes no longer drags every
 * later caption off the voice. Detected pauses are matched to the punctuation
 * that asks for them, and scenes are cut in the middle of the pause — the way an
 * editor cuts a talking head.
 */
export function alignSpeechAware(
  scenes: Scene[],
  buffer: AudioBufferLike,
): SyncedScene[] {
  if (scenes.length === 0) {
    return [];
  }

  const durationSec =
    buffer.duration ??
    (buffer.sampleRate > 0 ? buffer.length / buffer.sampleRate : 0);
  const segments = detectSpeechSegments(buffer);
  const speechSec = totalSpeechSec(segments);
  if (segments.length === 0 || speechSec < 0.1 || !Number.isFinite(durationSec)) {
    return alignOfflineWordRatio(scenes, durationSec);
  }

  const tokens: SpeechToken[] = [];
  const sceneTokens: string[][] = scenes.map((scene, sceneIndex) => {
    const words = tokenizeDisplayWords(scene.narration);
    words.forEach((display, wordIndex) => {
      tokens.push({
        sceneIndex,
        wordIndex,
        display,
        weight: speechWeight(display),
        breakKind: breakKindOf(display),
      });
    });
    return words;
  });

  if (tokens.length === 0) {
    return alignOfflineWordRatio(scenes, durationSec);
  }

  const totalWeight =
    tokens.reduce((sum, token) => sum + token.weight, 0) || tokens.length;
  const secondsPerWeight = speechSec / totalWeight;

  // Where each break falls if speech ran at a constant rate, in voiced seconds.
  const breakPositions: number[] = [];
  let weightCursor = 0;
  tokens.forEach((token, index) => {
    weightCursor += token.weight;
    breakPositions[index] = weightCursor * secondsPerWeight;
  });

  // Voiced seconds through the end of each phrase of speech, in time order.
  const cumulativeSpeechThrough: number[] = [];
  let speechCursor = 0;
  for (let i = 0; i < segments.length; i += 1) {
    speechCursor += segments[i].endSec - segments[i].startSec;
    cumulativeSpeechThrough[i] = speechCursor;
  }

  const gaps: Array<{ index: number; speechPos: number }> = [];
  for (let i = 0; i < segments.length - 1; i += 1) {
    gaps.push({ index: i, speechPos: cumulativeSpeechThrough[i] });
  }

  // Hand each detected pause to the punctuation that asks for one, in order.
  // The constant-rate guess can be off by the size of the pauses themselves, so
  // the window is generous; monotonic order is what keeps the match honest.
  const sentenceTolerance = Math.max(0.6, speechSec * 0.35);
  const clauseTolerance = Math.max(0.35, speechSec * 0.2);
  const breakGap = new Map<number, number>();
  let nextBreak = 0;
  for (const gap of gaps) {
    let best = -1;
    let bestCost = Infinity;
    for (let k = nextBreak; k < tokens.length - 1; k += 1) {
      const kind = tokens[k].breakKind;
      if (kind === 'none') continue;
      const position = breakPositions[k];
      if (position > gap.speechPos + sentenceTolerance) break;
      const distance = Math.abs(position - gap.speechPos);
      const tolerance =
        kind === 'sentence' ? sentenceTolerance : clauseTolerance;
      if (distance > tolerance) continue;
      const cost = distance - (kind === 'sentence' ? 0.15 : 0);
      if (cost < bestCost) {
        bestCost = cost;
        best = k;
      }
    }
    if (best >= 0) {
      breakGap.set(best, gap.index);
      nextBreak = best + 1;
    }
  }

  // Split the script into one contiguous run of words per phrase of speech. A
  // pause the punctuation asks for claims the gap it is closest to; a pause the
  // script never marked is split by how much of the remaining speech it holds.
  const segmentLastToken = new Array<number>(segments.length - 1).fill(-1);
  for (const [tokenIndex, gapIndex] of breakGap) {
    segmentLastToken[gapIndex] = tokenIndex;
  }
  for (let i = 0; i < segmentLastToken.length; i += 1) {
    const previous = i === 0 ? -1 : segmentLastToken[i - 1];
    if (segmentLastToken[i] > previous) continue;

    const speechBefore = i === 0 ? 0 : cumulativeSpeechThrough[i - 1];
    const share =
      (cumulativeSpeechThrough[i] - speechBefore) /
      Math.max(1e-6, speechSec - speechBefore);
    const remainingWeight =
      tokens
        .slice(previous + 1)
        .reduce((sum, token) => sum + token.weight, 0) || 1;

    let last = previous;
    let seen = 0;
    let bestDistance = Infinity;
    for (let t = previous + 1; t < tokens.length; t += 1) {
      seen += tokens[t].weight;
      const midpoint = (seen - tokens[t].weight / 2) / remainingWeight;
      const distance = Math.abs(midpoint - share);
      if (distance < bestDistance) {
        bestDistance = distance;
        last = t;
      }
    }
    segmentLastToken[i] = last;
  }

  // Every phrase fills its own stretch of speech, so no word ever straddles a
  // pause and no caption is left hanging in silence.
  const starts = new Array<number>(tokens.length);
  const ends = new Array<number>(tokens.length);
  let firstToken = 0;
  for (let s = 0; s < segments.length; s += 1) {
    const lastToken =
      s < segments.length - 1 ? segmentLastToken[s] : tokens.length - 1;
    const spanWeight =
      tokens
        .slice(firstToken, lastToken + 1)
        .reduce((sum, token) => sum + token.weight, 0) || 1;
    const spanSec = segments[s].endSec - segments[s].startSec;
    let cursor = segments[s].startSec;

    for (let t = firstToken; t <= lastToken; t += 1) {
      const duration = (tokens[t].weight / spanWeight) * spanSec;
      starts[t] = cursor;
      ends[t] = Math.min(
        segments[s].endSec,
        Math.max(cursor + 0.02, cursor + duration),
      );
      cursor = ends[t];
    }
    firstToken = lastToken + 1;
  }

  for (let i = 1; i < tokens.length; i += 1) {
    if (starts[i] < ends[i - 1]) starts[i] = ends[i - 1];
    if (ends[i] <= starts[i]) ends[i] = starts[i] + 0.02;
  }

  const safeTotal = Math.max(
    durationSec,
    ends[tokens.length - 1],
    scenes.length * 0.2,
  );

  // Cut each scene in the pause between its last word and the next scene's first.
  const firstTokenOfScene = scenes.map((_, sceneIndex) =>
    tokens.findIndex((token) => token.sceneIndex === sceneIndex),
  );
  const lastTokenOfScene = scenes.map((_, sceneIndex) => {
    let last = -1;
    tokens.forEach((token, index) => {
      if (token.sceneIndex === sceneIndex) last = index;
    });
    return last;
  });

  const bounds: Array<{ startSec: number; endSec: number }> = [];
  for (let sceneIndex = 0; sceneIndex < scenes.length; sceneIndex += 1) {
    const previousEnd =
      sceneIndex === 0 ? 0 : bounds[sceneIndex - 1].endSec;
    let endSec: number;

    if (sceneIndex === scenes.length - 1) {
      endSec = safeTotal;
    } else {
      const lastToken = lastTokenOfScene[sceneIndex];
      const nextFirst = firstTokenOfScene[sceneIndex + 1];
      if (lastToken < 0 || nextFirst < 0) {
        endSec = previousEnd + Math.max(0.05, safeTotal / (scenes.length * 4));
      } else {
        const matchedGap = breakGap.get(lastToken);
        if (matchedGap !== undefined) {
          endSec =
            (segments[matchedGap].endSec + segments[matchedGap + 1].startSec) / 2;
        } else {
          const gap = gapBetween(
            segments,
            ends[lastToken],
            starts[nextFirst],
            0.4,
          );
          endSec = gap
            ? (gap.startSec + gap.endSec) / 2
            : (ends[lastToken] + starts[nextFirst]) / 2;
        }
      }
      endSec = Math.max(previousEnd + 0.05, Math.min(safeTotal, endSec));
    }

    bounds.push({
      startSec: Number(previousEnd.toFixed(3)),
      endSec: Number(endSec.toFixed(3)),
    });
  }

  return scenes.map((scene, sceneIndex) => {
    const { startSec, endSec } = bounds[sceneIndex];
    const words: TimedWord[] = tokens
      .map((token, index) => ({ token, index }))
      .filter(({ token }) => token.sceneIndex === sceneIndex)
      .map(({ token, index }) => {
        const start = Math.max(startSec, Math.min(endSec - 0.01, starts[index]));
        const end = Math.max(start + 0.01, Math.min(endSec, ends[index]));
        return {
          word: sceneTokens[sceneIndex][token.wordIndex],
          startSec: Number(start.toFixed(3)),
          endSec: Number(end.toFixed(3)),
        };
      });

    return { ...scene, startSec, endSec, words };
  });
}

/**
 * Mode 3: Builds timeline from user Space-bar tap boundaries and interpolates words within each window.
 */export function buildTapSyncedTimeline(
  scenes: Scene[],
  tapStartsSec: number[],
  totalDurationSec: number,
): SyncedScene[] {
  if (scenes.length === 0) {
    return [];
  }

  const safeTotal = Math.max(scenes.length * 0.25, totalDurationSec);
  const clampedStarts: number[] = [0];

  for (let i = 1; i < scenes.length; i += 1) {
    const prev = clampedStarts[i - 1];
    const remainingScenes = scenes.length - i;
    const maxAllowed = Math.max(prev + 0.05, safeTotal - remainingScenes * 0.05);
    const rawTap = tapStartsSec[i];

    let nextStart: number;
    if (typeof rawTap === 'number' && Number.isFinite(rawTap)) {
      nextStart = Math.min(maxAllowed, Math.max(prev + 0.05, rawTap));
    } else {
      // Evenly interpolate any remaining untapped scenes across leftover audio
      const remainingDuration = Math.max(0.05 * remainingScenes, safeTotal - prev);
      nextStart = prev + remainingDuration / (remainingScenes + 1);
    }
    clampedStarts.push(Number(nextStart.toFixed(3)));
  }

  return scenes.map((scene, idx) => {
    const startSec = clampedStarts[idx];
    const endSec =
      idx === scenes.length - 1
        ? Number(safeTotal.toFixed(3))
        : clampedStarts[idx + 1];
    return {
      ...scene,
      startSec,
      endSec,
      words: distributeWordsInWindow(scene.narration, startSec, endSec),
    };
  });
}

function normalizeToken(token: string): string {
  return token
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) prev[j] = j;

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + cost,
      );
    }
    for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j];
  }

  return prev[b.length];
}

function tokenSimilarityScore(scriptNorm: string, whisperNorm: string): number {
  if (!scriptNorm || !whisperNorm) return -1.5;
  if (scriptNorm === whisperNorm) return 3.0;
  if (
    scriptNorm.length >= 3 &&
    whisperNorm.length >= 3 &&
    (scriptNorm.includes(whisperNorm) || whisperNorm.includes(scriptNorm))
  ) {
    return 1.8;
  }
  const maxLen = Math.max(scriptNorm.length, whisperNorm.length);
  const dist = levenshtein(scriptNorm, whisperNorm);
  const ratio = 1 - dist / maxLen;
  return ratio >= 0.58 ? ratio * 2.4 : -1.5;
}

interface ScriptWordRef {
  sceneIndex: number;
  wordIndexInScene: number;
  displayWord: string;
  norm: string;
}

/**
 * Whisper is reliable about which word comes when, but it is sloppy about the
 * edges: the first word of a phrase often starts before the voice does and the
 * last one runs into the silence. Snap those edges onto the detected speech.
 */
function snapWhisperWordsToSpeech<T extends { start: number; end: number }>(
  words: T[],
  segments: readonly SpeechSegment[],
): void {
  const TOLERANCE_SEC = 0.2;
  for (const segment of segments) {
    let onsetIndex = -1;
    let onsetDistance = Infinity;
    let offsetIndex = -1;
    let offsetDistance = Infinity;
    words.forEach((word, index) => {
      const onset = Math.abs(word.start - segment.startSec);
      if (onset <= TOLERANCE_SEC && onset < onsetDistance) {
        onsetDistance = onset;
        onsetIndex = index;
      }
      const offset = Math.abs(word.end - segment.endSec);
      if (offset <= TOLERANCE_SEC && offset < offsetDistance) {
        offsetDistance = offset;
        offsetIndex = index;
      }
    });
    if (onsetIndex >= 0) words[onsetIndex].start = segment.startSec;
    if (offsetIndex >= 0) words[offsetIndex].end = segment.endSec;
  }
  for (let i = 1; i < words.length; i += 1) {
    if (words[i].start < words[i - 1].end) {
      words[i].start = Math.min(words[i - 1].end, words[i].end - 0.02);
    }
  }
}

/**
 * Monotonic fuzzy alignment between script narration tokens and Groq Whisper word timestamps.
 * Falls back gracefully for unmatched tokens via linear interpolation between nearest matched anchors.
 */
export function alignTranscriptWordsToScenes(
  scenes: Scene[],
  whisperWords: WhisperWord[],
  totalDurationSec: number,
  speech?: readonly SpeechSegment[],
): SyncedScene[] {
  if (scenes.length === 0) {
    return [];
  }

  const cleanWhisper = whisperWords
    .map((w) => ({
      word: w.word.trim(),
      norm: normalizeToken(w.word),
      start: Math.max(0, w.start),
      end: Math.max(w.start + 0.02, w.end),
    }))
    .filter((w) => w.norm.length > 0);

  if (speech && speech.length > 0) {
    snapWhisperWordsToSpeech(cleanWhisper, speech);
  }

  if (cleanWhisper.length === 0) {
    return alignOfflineWordRatio(scenes, totalDurationSec);
  }

  const scriptRefs: ScriptWordRef[] = [];
  const sceneDisplayTokens: string[][] = scenes.map((scene, sceneIndex) => {
    const tokens = tokenizeDisplayWords(scene.narration);
    tokens.forEach((displayWord, wordIndexInScene) => {
      scriptRefs.push({
        sceneIndex,
        wordIndexInScene,
        displayWord,
        norm: normalizeToken(displayWord),
      });
    });
    return tokens;
  });

  const n = scriptRefs.length;
  const m = cleanWhisper.length;
  if (n === 0) {
    return alignOfflineWordRatio(scenes, totalDurationSec);
  }

  // Global Needleman-Wunsch DP with mild skip penalties for monotonic word matching
  const SKIP_SCRIPT = -0.8;
  const SKIP_WHISPER = -0.5;
  const stride = m + 1;
  const dp = new Float32Array((n + 1) * stride);
  const back = new Uint8Array((n + 1) * stride); // 1 = diag, 2 = up (skip script), 3 = left (skip whisper)

  for (let i = 1; i <= n; i += 1) {
    dp[i * stride] = dp[(i - 1) * stride] + SKIP_SCRIPT;
    back[i * stride] = 2;
  }
  for (let j = 1; j <= m; j += 1) {
    dp[j] = dp[j - 1] + SKIP_WHISPER;
    back[j] = 3;
  }

  for (let i = 1; i <= n; i += 1) {
    const sNorm = scriptRefs[i - 1].norm;
    for (let j = 1; j <= m; j += 1) {
      const idx = i * stride + j;
      const diagScore =
        dp[(i - 1) * stride + (j - 1)] +
        tokenSimilarityScore(sNorm, cleanWhisper[j - 1].norm);
      const upScore = dp[(i - 1) * stride + j] + SKIP_SCRIPT;
      const leftScore = dp[i * stride + (j - 1)] + SKIP_WHISPER;

      if (diagScore >= upScore && diagScore >= leftScore) {
        dp[idx] = diagScore;
        back[idx] = 1;
      } else if (upScore >= leftScore) {
        dp[idx] = upScore;
        back[idx] = 2;
      } else {
        dp[idx] = leftScore;
        back[idx] = 3;
      }
    }
  }

  const matchedStart = new Array<number | null>(n).fill(null);
  const matchedEnd = new Array<number | null>(n).fill(null);

  let ci = n;
  let cj = m;
  while (ci > 0 || cj > 0) {
    const dir = back[ci * stride + cj];
    if (dir === 1 && ci > 0 && cj > 0) {
      const sim = tokenSimilarityScore(
        scriptRefs[ci - 1].norm,
        cleanWhisper[cj - 1].norm,
      );
      if (sim > 0) {
        matchedStart[ci - 1] = cleanWhisper[cj - 1].start;
        matchedEnd[ci - 1] = cleanWhisper[cj - 1].end;
      }
      ci -= 1;
      cj -= 1;
    } else if (dir === 2 && ci > 0) {
      ci -= 1;
    } else if (cj > 0) {
      cj -= 1;
    } else {
      break;
    }
  }

  const maxWhisperEnd = cleanWhisper[cleanWhisper.length - 1].end;
  const safeTotal = Math.max(totalDurationSec, maxWhisperEnd, scenes.length * 0.2);

  // Interpolate unmatched script tokens linearly between matched anchor timestamps
  const resolvedStart = new Array<number>(n);
  const resolvedEnd = new Array<number>(n);

  let idx = 0;
  while (idx < n) {
    if (matchedStart[idx] !== null && matchedEnd[idx] !== null) {
      resolvedStart[idx] = matchedStart[idx] as number;
      resolvedEnd[idx] = matchedEnd[idx] as number;
      idx += 1;
      continue;
    }

    const gapStart = idx;
    while (idx < n && matchedStart[idx] === null) {
      idx += 1;
    }
    const gapEnd = idx; // first matched index after gap, or n

    const leftTime = gapStart === 0 ? 0 : resolvedEnd[gapStart - 1];
    const rightTime =
      gapEnd < n ? (matchedStart[gapEnd] as number) : safeTotal;
    const span = Math.max(0.05 * (gapEnd - gapStart), rightTime - leftTime);
    const step = span / (gapEnd - gapStart);

    for (let k = gapStart; k < gapEnd; k += 1) {
      const localIdx = k - gapStart;
      resolvedStart[k] = leftTime + localIdx * step;
      resolvedEnd[k] = leftTime + (localIdx + 1) * step;
    }
  }

  // Group resolved words back into scenes and enforce strictly monotonic scene bounds
  const sceneWordRanges = scenes.map((_, sIdx) => {
    const indices: number[] = [];
    for (let k = 0; k < n; k += 1) {
      if (scriptRefs[k].sceneIndex === sIdx) indices.push(k);
    }
    return indices;
  });

  const minSceneSpan = Math.min(0.08, safeTotal / Math.max(1, scenes.length));
  const sceneBounds: Array<{ startSec: number; endSec: number }> = [];
  for (let sIdx = 0; sIdx < scenes.length; sIdx += 1) {
    const indices = sceneWordRanges[sIdx];
    const prevEnd = sIdx === 0 ? 0 : sceneBounds[sIdx - 1].endSec;
    const minEnd = prevEnd + minSceneSpan;
    const maxEnd = Math.max(
      minEnd,
      safeTotal - (scenes.length - 1 - sIdx) * minSceneSpan,
    );

    let endSec: number;
    if (sIdx === scenes.length - 1) {
      endSec = safeTotal;
    } else if (indices.length === 0) {
      endSec = Math.min(maxEnd, minEnd + 0.4);
    } else {
      const lastIdx = indices[indices.length - 1];
      const nextSceneIndices = sceneWordRanges[sIdx + 1];
      if (nextSceneIndices && nextSceneIndices.length > 0) {
        const nextFirstStart = resolvedStart[nextSceneIndices[0]];
        const currentLastEnd = resolvedEnd[lastIdx];
        endSec = (currentLastEnd + nextFirstStart) / 2;
        if (speech && speech.length > 0) {
          // Cut inside the breath between the scenes, not on a word.
          const gap = gapBetween(
            speech,
            currentLastEnd,
            nextFirstStart,
            0.4,
          );
          if (gap) endSec = (gap.startSec + gap.endSec) / 2;
        }
      } else {
        endSec = resolvedEnd[lastIdx];
      }
      endSec = Math.min(maxEnd, Math.max(minEnd, endSec));
    }

    sceneBounds.push({
      startSec: Number(prevEnd.toFixed(3)),
      endSec: Number(endSec.toFixed(3)),
    });
  }

  return scenes.map((scene, sIdx) => {
    const { startSec, endSec } = sceneBounds[sIdx];
    const indices = sceneWordRanges[sIdx];
    const maxWordStart = Math.max(startSec, endSec - 0.01);
    const words: TimedWord[] =
      indices.length > 0
        ? indices.map((globalIdx, localPos) => {
            const rawS = Math.max(
              startSec,
              Math.min(maxWordStart, resolvedStart[globalIdx]),
            );
            const rawE = Math.max(
              rawS + 0.01,
              Math.min(endSec, resolvedEnd[globalIdx]),
            );
            return {
              word: sceneDisplayTokens[sIdx][localPos],
              startSec: Number(rawS.toFixed(3)),
              endSec: Number(Math.min(endSec, rawE).toFixed(3)),
            };
          })
        : [];

    return {
      ...scene,
      startSec,
      endSec,
      words,
    };
  });
}

/**
 * Mode 1: Encodes AudioBuffer to 16 kHz mono WAV and queries Groq whisper-large-v3-turbo via /api/proxy.
 */
export async function alignWithGroqWhisper(
  scenes: Scene[],
  audioBuffer: AudioBufferLike,
  groqApiKey: string,
): Promise<SyncedScene[]> {
  const apiKey = groqApiKey.trim();
  if (!apiKey) {
    throw new Error(
      'Missing Groq API Key. Open Settings (API Keys) or use Offline Word-Ratio / Tap-to-Sync.',
    );
  }

  const wavBlob = encodeMono16kWav(audioBuffer);
  const formData = new FormData();
  formData.append('file', wavBlob, 'voiceover.wav');
  formData.append('model', 'whisper-large-v3-turbo');
  formData.append('response_format', 'verbose_json');
  formData.append('timestamp_granularities[]', 'word');

  const response = await fetch('/api/proxy', {
    method: 'POST',
    headers: {
      'x-target-url': 'https://api.groq.com/openai/v1/audio/transcriptions',
      'x-proxy-auth': `Bearer ${apiKey}`,
    },
    body: formData,
  });

  const text = await response.text();
  let parsed: GroqVerboseJsonResponse;
  try {
    parsed = JSON.parse(text) as GroqVerboseJsonResponse;
  } catch {
    throw new Error(
      `Groq Whisper returned non-JSON response (HTTP ${response.status}): ${text.slice(0, 200)}`,
    );
  }

  if (!response.ok) {
    throw new Error(
      parsed.error?.message ?? `Groq Whisper failed with HTTP ${response.status}.`,
    );
  }

  const rawWords = parsed.words ?? [];
  const whisperWords: WhisperWord[] = rawWords
    .filter(
      (w): w is { word: string; start: number; end: number } =>
        typeof w.word === 'string' &&
        typeof w.start === 'number' &&
        typeof w.end === 'number',
    );

  if (whisperWords.length === 0) {
    throw new Error(
      'Groq Whisper returned no word-level timestamps. Try Offline Word-Ratio or Tap-to-Sync.',
    );
  }

  const totalDuration =
    audioBuffer.duration ?? audioBuffer.length / audioBuffer.sampleRate;
  return alignTranscriptWordsToScenes(
    scenes,
    whisperWords,
    totalDuration,
    detectSpeechSegments(audioBuffer),
  );
}
