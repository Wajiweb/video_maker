import type { CharacterAction, CharacterEmotion } from '../types/script';
import { clamp01, lerp, smootherstep } from './easing';
import type { MouthWeights } from './lipSync';
import type { MouthParams } from './skeleton';

/**
 * One place that decides what a face is doing: lids, brows, pupils and the mouth
 * silhouette, all closed-form in timeSec so a seek and a sequential export agree.
 */
export interface FaceInput {
  emotion: CharacterEmotion;
  action: CharacterAction;
  timeSec: number;
  slotIndex: number;
  /** Stable per-character number, so nobody blinks in lockstep. */
  seed: number;
  gazeXNorm: number;
  weights: MouthWeights;
  /** 0..1 loudness-derived aperture. */
  openness: number;
  isSpeaking: boolean;
}

export interface FaceParams {
  /** 0 shut .. 1 wide, and past 1 for a startled stare. */
  eyeOpen: number;
  /** -1 lowered .. 1 raised. */
  browRaise: number;
  /** -1 inner ends down (angry) .. 1 inner ends up (sad). */
  browInner: number;
  /** -1..1 across the eye. */
  pupilX: number;
  mouth: MouthParams;
  tears: number;
  sweat: number;
}

/** Silhouette per viseme, sized for a head of radius 40. */
const MOUTH_HALF_W: Record<keyof MouthWeights, number> = {
  closed: 10,
  round: 6.5,
  wide: 10.5,
  spread: 12.5,
  dental: 10,
  alveolar: 8.5,
  rest: 9,
};

const MOUTH_HALF_H: Record<keyof MouthWeights, number> = {
  closed: 0.6,
  round: 8,
  wide: 10,
  spread: 5.5,
  dental: 4.5,
  alveolar: 6.5,
  rest: 1.5,
};

const MOUTH_TEETH: Record<keyof MouthWeights, number> = {
  closed: 0,
  round: 0,
  wide: 0,
  spread: 1,
  dental: 1,
  alveolar: 0.35,
  rest: 0,
};

const MOUTH_TONGUE: Record<keyof MouthWeights, number> = {
  closed: 0,
  round: 0,
  wide: 0,
  spread: 0,
  dental: 0,
  alveolar: 1,
  rest: 0,
};

const MOUTH_ROUND: Record<keyof MouthWeights, number> = {
  closed: 0,
  round: 1,
  wide: 0,
  spread: 0,
  dental: 0,
  alveolar: 0,
  rest: 0,
};

const WEIGHT_KEYS: Array<keyof MouthWeights> = [
  'closed',
  'round',
  'wide',
  'spread',
  'dental',
  'alveolar',
  'rest',
];

interface RestFace {
  curve: number;
  halfW: number;
  halfH: number;
  teeth: number;
  eyeOpen: number;
  browRaise: number;
  browInner: number;
}

const REST_FACE: Record<CharacterEmotion, RestFace> = {
  neutral: {
    curve: 0.1,
    halfW: 9,
    halfH: 1.4,
    teeth: 0,
    eyeOpen: 1,
    browRaise: 0,
    browInner: 0,
  },
  happy: {
    curve: 0.9,
    halfW: 12,
    halfH: 2.4,
    teeth: 0.35,
    eyeOpen: 0.9,
    browRaise: 0.25,
    browInner: -0.1,
  },
  sad: {
    curve: -0.8,
    halfW: 8,
    halfH: 1.6,
    teeth: 0,
    eyeOpen: 0.72,
    browRaise: 0.1,
    browInner: 0.9,
  },
  angry: {
    curve: -0.5,
    halfW: 10,
    halfH: 1.2,
    teeth: 0.55,
    eyeOpen: 0.85,
    browRaise: -0.7,
    browInner: -0.9,
  },
  surprised: {
    curve: 0,
    halfW: 7.5,
    halfH: 9,
    teeth: 0,
    eyeOpen: 1.2,
    browRaise: 1,
    browInner: 0.2,
  },
  scared: {
    curve: -0.15,
    halfW: 7,
    halfH: 8,
    teeth: 0.2,
    eyeOpen: 1.25,
    browRaise: 0.85,
    browInner: 0.55,
  },
};

const BLINK_DURATION_SEC = 0.15;

/** Every lid closes on its own beat: the period varies by character seed. */
function blinkOpenness(timeSec: number, slotIndex: number, seed: number): number {
  const period = 3.1 + (Math.abs(seed) % 9) * 0.27;
  const phase =
    ((timeSec + slotIndex * 1.37 + (Math.abs(seed) % 13) * 0.19) % period) /
    BLINK_DURATION_SEC;
  if (phase >= 1) return 1;
  // Down for the first half of the blink, back up for the second.
  return phase < 0.5 ? 1 - smootherstep(phase * 2) : smootherstep((phase - 0.5) * 2);
}

function weightedMouth(weights: MouthWeights): MouthParams {
  let halfW = 0;
  let halfH = 0;
  let teeth = 0;
  let tongue = 0;
  let round = 0;
  for (const key of WEIGHT_KEYS) {
    const w = weights[key];
    halfW += MOUTH_HALF_W[key] * w;
    halfH += MOUTH_HALF_H[key] * w;
    teeth += MOUTH_TEETH[key] * w;
    tongue += MOUTH_TONGUE[key] * w;
    round += MOUTH_ROUND[key] * w;
  }
  return { halfW, halfH, teeth, tongue, curve: 0, round };
}

export function solveFace(input: FaceInput): FaceParams {
  const rest = REST_FACE[input.emotion] ?? REST_FACE.neutral;
  const speaking = input.isSpeaking ? 1 : 0;

  // The aperture gate, not a switch, so the first syllable of a sentence opens
  // the mouth the way the last one closes it.
  const speechMix =
    speaking * smootherstep(clamp01((input.openness - 0.03) / 0.22));
  const openScale = 0.3 + 0.7 * clamp01(input.openness);

  const spoken = weightedMouth(input.weights);
  const mouth: MouthParams = {
    halfW: lerp(rest.halfW, spoken.halfW, speechMix),
    halfH: lerp(rest.halfH, spoken.halfH * openScale, speechMix),
    teeth: lerp(rest.teeth, spoken.teeth, speechMix),
    tongue: lerp(0, spoken.tongue, speechMix),
    curve: rest.curve * (1 - 0.7 * speechMix),
    round: lerp(0, spoken.round, speechMix),
  };

  const tremble =
    input.emotion === 'scared' ? Math.sin(input.timeSec * 34) * 0.12 : 0;
  const pupilX = Math.max(-1, Math.min(1, input.gazeXNorm)) * 0.55 + tremble;

  const crying = input.emotion === 'sad' || input.action === 'cry';
  const sweating =
    input.emotion === 'scared' || input.action === 'shock' || input.action === 'run';

  return {
    eyeOpen: rest.eyeOpen * blinkOpenness(input.timeSec, input.slotIndex, input.seed),
    browRaise: rest.browRaise,
    browInner: rest.browInner,
    pupilX: Math.max(-1, Math.min(1, pupilX)),
    mouth,
    tears: crying ? 1 : 0,
    sweat: sweating ? 1 : 0,
  };
}
