import type { TimedWord } from '../types/timeline';
import { classifyWordViseme, type VisemeId } from './motionPhysics';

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
/** Below this loudness the mouth is treated as silent even inside a word window. */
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
  // half of a short smoothstep window so the mouth does not snap at the cut.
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
