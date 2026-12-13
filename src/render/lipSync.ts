import type { TimedWord } from '../types/timeline';
import { smootherstep } from './easing';
import {
  classifyWordViseme,
  wordVisemeSequence,
  type VisemeId,
} from './motionPhysics';

/** Loudness envelope sampled at a fixed rate; structurally compatible with VoiceEnvelope. */
export interface MouthEnvelope {
  data: Float32Array;
  rateHz: number;
}

export interface MouthShape {
  viseme: VisemeId;
  /** 0 = closed lips, 1 = fully open. */
  openness: number;
  isSpeaking: boolean;
}

export const MOUTH_OPENNESS_GAIN = 1.6;
/** Below this loudness the mouth is treated as silent even inside a spoken word. */
export const MOUTH_SILENCE_FLOOR = 0.06;
export const COARTICULATION_SEC = 0.04;

const REST_SHAPE: MouthShape = {
  viseme: 'rest',
  openness: 0,
  isSpeaking: false,
};

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smoothStep(t: number): number {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
}

/**
 * Linear-interpolated, clamped envelope lookup. Pure function of time so
 * preview scrubbing and sequential export read identical loudness.
 */
export function sampleEnvelope(
  envelope: MouthEnvelope,
  timeSec: number,
): number {
  const { data, rateHz } = envelope;
  if (
    !data ||
    data.length === 0 ||
    !Number.isFinite(rateHz) ||
    rateHz <= 0 ||
    !Number.isFinite(timeSec)
  ) {
    return 0;
  }

  const position = Math.max(0, timeSec) * rateHz;
  const lastIndex = data.length - 1;
  if (position >= lastIndex) {
    return clamp01(data[lastIndex]);
  }

  const index = Math.floor(position);
  const frac = position - index;
  return clamp01(data[index] + (data[index + 1] - data[index]) * frac);
}

/**
 * Word-timing viseme combined with real loudness: the word drives the mouth
 * shape, the envelope drives how far it opens and whether it moves at all.
 */
export function evalMouthShape(
  timeSec: number,
  words: TimedWord[],
  envelope?: MouthEnvelope | null,
): MouthShape {
  if (!Number.isFinite(timeSec) || words.length === 0) {
    return REST_SHAPE;
  }

  let activeIndex = -1;
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    if (timeSec >= word.startSec && timeSec <= word.endSec) {
      activeIndex = i;
      break;
    }
  }
  if (activeIndex < 0) {
    return REST_SHAPE;
  }

  const word = words[activeIndex];
  const duration = Math.max(0.03, word.endSec - word.startSec);
  const progress = clamp01((timeSec - word.startSec) / duration);
  let viseme = classifyWordViseme(word.word, progress);

  // Coarticulation: hold the previous word's terminal shape across the first
  // half of a short smoothstep span so the mouth does not snap at the cut.
  const previous = activeIndex > 0 ? words[activeIndex - 1] : null;
  if (
    previous &&
    timeSec - word.startSec < COARTICULATION_SEC &&
    word.startSec - previous.endSec <= COARTICULATION_SEC
  ) {
    const blend = smoothStep((timeSec - word.startSec) / COARTICULATION_SEC);
    if (blend < 0.5) {
      viseme = classifyWordViseme(previous.word, 1);
    }
  }

  if (!envelope) {
    return { viseme, openness: 1, isSpeaking: true };
  }

  const openness = clamp01(sampleEnvelope(envelope, timeSec) * MOUTH_OPENNESS_GAIN);
  if (openness < MOUTH_SILENCE_FLOOR) {
    return { viseme: 'rest', openness, isSpeaking: false };
  }

  return { viseme, openness, isSpeaking: true };
}

/** Continuous blend over the seven mouth shapes; the fields always sum to 1. */
export interface MouthWeights {
  closed: number;
  round: number;
  wide: number;
  spread: number;
  dental: number;
  alveolar: number;
  rest: number;
}

const VISEME_WEIGHT: Record<VisemeId, keyof MouthWeights> = {
  closed_mbp: 'closed',
  round_ou: 'round',
  wide_a: 'wide',
  spread_ei: 'spread',
  dental_fv: 'dental',
  alveolar_tdnl: 'alveolar',
  rest: 'rest',
};

/** Anticipation window before each viseme boundary, seconds. */
export const MOUTH_MORPH_SEC = 0.07;
/** How far either side of the clock the segment timeline is built, seconds. */
const MOUTH_LOOKAHEAD_SEC = 0.5;

interface VisemeSegment {
  viseme: VisemeId;
  startSec: number;
  endSec: number;
}

/**
 * The letter-by-letter viseme track of one word, matching the progress rule in
 * classifyWordViseme so the two readers of a word never disagree.
 */
function wordSegments(word: TimedWord): VisemeSegment[] {
  const sequence = wordVisemeSequence(word.word);
  const duration = Math.max(0.03, word.endSec - word.startSec);
  if (sequence.length === 0) {
    return [
      { viseme: 'rest', startSec: word.startSec, endSec: word.startSec + duration },
    ];
  }
  return sequence.map((viseme, i) => ({
    viseme,
    startSec: word.startSec + (duration * i) / sequence.length,
    endSec: word.startSec + (duration * (i + 1)) / sequence.length,
  }));
}

function segmentsAround(timeSec: number, words: TimedWord[]): VisemeSegment[] {
  const from = timeSec - MOUTH_LOOKAHEAD_SEC;
  const to = timeSec + MOUTH_LOOKAHEAD_SEC;
  const audible = words
    .filter((w) => w.endSec > from && w.startSec < to)
    .sort((a, b) => a.startSec - b.startSec);

  const out: VisemeSegment[] = [];
  let cursor = from;
  for (const word of audible) {
    const gapEnd = Math.min(Math.max(word.startSec, from), to);
    if (gapEnd > cursor) {
      out.push({ viseme: 'rest', startSec: cursor, endSec: gapEnd });
    }
    for (const seg of wordSegments(word)) {
      if (seg.endSec > from && seg.startSec < to) out.push(seg);
    }
    cursor = Math.max(cursor, Math.min(word.endSec, to));
  }
  if (cursor < to) {
    out.push({ viseme: 'rest', startSec: cursor, endSec: to });
  }
  return out;
}

function zeroWeights(): MouthWeights {
  return {
    closed: 0,
    round: 0,
    wide: 0,
    spread: 0,
    dental: 0,
    alveolar: 0,
    rest: 0,
  };
}

const WEIGHT_KEYS: Array<keyof MouthWeights> = [
  'closed',
  'round',
  'wide',
  'spread',
  'dental',
  'alveolar',
  'rest',
];

/**
 * Viseme geometry as a continuous signal. A segment fades in over
 * `MOUTH_MORPH_SEC` *before* it begins and out over the same window at its end,
 * so the mouth is already shaped for the syllable when it arrives.
 *
 * Fading between adjacent pairs would break on fast speech, where a letter is
 * shorter than the morph window and each new pair resets the blend mid-ramp.
 * Summing every segment's own gate is continuous no matter how short the letters
 * get, and the gates of a contiguous track add up to one.
 */
export function evalMouthVisemeWeights(
  timeSec: number,
  words: TimedWord[],
): MouthWeights {
  const weights = zeroWeights();
  if (!Number.isFinite(timeSec) || words.length === 0) {
    weights.rest = 1;
    return weights;
  }

  let total = 0;
  for (const segment of segmentsAround(timeSec, words)) {
    const gate =
      smootherstep((timeSec - segment.startSec) / MOUTH_MORPH_SEC) -
      smootherstep((timeSec - segment.endSec) / MOUTH_MORPH_SEC);
    if (gate <= 0) {
      continue;
    }
    weights[VISEME_WEIGHT[segment.viseme]] += gate;
    total += gate;
  }

  if (total <= 0) {
    weights.rest = 1;
    return weights;
  }
  for (const key of WEIGHT_KEYS) {
    weights[key] /= total;
  }
  return weights;
}
