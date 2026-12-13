import type { TimedWord } from '../types/timeline';
import { smootherstep } from './easing';

export type VisemeId =
  | 'closed_mbp'
  | 'round_ou'
  | 'wide_a'
  | 'spread_ei'
  | 'dental_fv'
  | 'alveolar_tdnl'
  | 'rest';

export interface ActiveSpeechState {
  word: string;
  viseme: VisemeId;
  progress: number;
}

function clampVal(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function smoothStep(t: number): number {
  const x = clampVal(t, 0, 1);
  return x * x * (3 - 2 * x);
}

/**
 * Deterministic analytical damped harmonic oscillator starting at 0 and settling to 1.0.
 */
export function evalDampedSpring(
  t: number,
  stiffness = 220,
  damping = 16,
): number {
  if (!Number.isFinite(t) || t <= 0) {
    return 0;
  }
  if (t >= 6) {
    return 1;
  }

  const k = Math.max(1, stiffness);
  const c = Math.max(0.5, damping);
  const omega0 = Math.sqrt(k);
  const zeta = c / (2 * omega0);

  let value: number;
  if (zeta < 0.9999) {
    const root = Math.sqrt(1 - zeta * zeta);
    const omegaD = omega0 * root;
    const envelope = Math.exp(-zeta * omega0 * t);
    value =
      1 -
      envelope *
        (Math.cos(omegaD * t) + (zeta / root) * Math.sin(omegaD * t));
  } else if (zeta <= 1.0001) {
    const envelope = Math.exp(-omega0 * t);
    value = 1 - envelope * (1 + omega0 * t);
  } else {
    const sqrtTerm = Math.sqrt(zeta * zeta - 1);
    const r1 = -omega0 * (zeta - sqrtTerm);
    const r2 = -omega0 * (zeta + sqrtTerm);
    value = 1 - (r2 * Math.exp(r1 * t) - r1 * Math.exp(r2 * t)) / (r2 - r1);
  }

  return Math.abs(1 - value) < 1e-5 ? 1 : value;
}

/**
 * Volume-preserving squash-and-stretch factor (`scaleX * scaleY === 1`):
 * - `0..0.20`: anticipation compression
 * - `0.20..0.45`: peak stretch at 45%
 * - `0.45..1.00`: damped spring settle to `{ scaleX: 1, scaleY: 1 }`
 */
export function evalSquashStretch(
  progress: number,
  intensity = 0.25,
): { scaleX: number; scaleY: number } {
  const p = clampVal(progress, 0, 1);
  const amp = clampVal(intensity, 0, 0.45);
  if (amp === 0 || p === 0 || p === 1) {
    return { scaleX: 1, scaleY: 1 };
  }

  const anticipationMinY = 1 - amp * 0.72;
  const peakStretchY = 1 + amp;

  let scaleY: number;
  if (p <= 0.2) {
    const u = smoothStep(p / 0.2);
    scaleY = 1 + (anticipationMinY - 1) * u;
  } else if (p <= 0.45) {
    const u = smoothStep((p - 0.2) / 0.25);
    scaleY = anticipationMinY + (peakStretchY - anticipationMinY) * u;
  } else {
    const u = (p - 0.45) / 0.55;
    const springSettle = evalDampedSpring(u * 2.4, 210, 12);
    const taper = 1 - Math.pow(u, 4);
    scaleY = 1 + (peakStretchY - 1) * (1 - springSettle) * taper;
  }

  scaleY = Math.max(0.45, scaleY);
  return {
    scaleX: 1 / scaleY,
    scaleY,
  };
}

/**
 * How long a shake lasts, and how quickly it reaches full strength. The attack
 * matters: a shake that starts at full offset on the trigger frame moves the whole
 * image by a frame and a half in one step, which reads as a glitch, not an impact.
 */
const TRAUMA_SEC = 0.5;
const TRAUMA_ATTACK_SEC = 0.05;
/**
 * Shake rates in Hz. A 30 fps export can only show motion below 15 Hz, and anything
 * near that limit folds back on itself as a slow, nauseous wobble, so every rate
 * here sits well under a third of the frame rate.
 */
const TRAUMA_HZ = { x: 5.5, y: 4.3, roll: 3.7 } as const;
const TAU = Math.PI * 2;

/**
 * Deterministic decaying camera trauma offset + roll angle after a shock or impact.
 */
export function evalCameraTrauma(
  timeSec: number,
  triggerSec: number,
  intensity = 1,
): { offsetX: number; offsetY: number; angleRad: number } {
  const elapsed = timeSec - triggerSec;
  if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed > TRAUMA_SEC) {
    return { offsetX: 0, offsetY: 0, angleRad: 0 };
  }

  const linear = clampVal(1 - elapsed / TRAUMA_SEC, 0, 1);
  const trauma =
    smootherstep(elapsed / TRAUMA_ATTACK_SEC) *
    linear *
    linear *
    clampVal(intensity, 0, 1.5);
  if (trauma < 0.002) {
    return { offsetX: 0, offsetY: 0, angleRad: 0 };
  }

  return {
    offsetX: Math.sin(elapsed * TAU * TRAUMA_HZ.x) * 0.022 * trauma,
    offsetY: Math.cos(elapsed * TAU * TRAUMA_HZ.y) * 0.018 * trauma,
    angleRad: Math.sin(elapsed * TAU * TRAUMA_HZ.roll) * 0.018 * trauma,
  };
}

/**
 * Digraph clusters override the single-letter mapping so `sh`, `th`, `oo` and
 * friends land on the mouth shape they are actually spoken with.
 */
const GRAPHEME_CLUSTERS: ReadonlyArray<readonly [string, VisemeId]> = [
  ['sh', 'alveolar_tdnl'],
  ['ch', 'alveolar_tdnl'],
  ['ng', 'alveolar_tdnl'],
  ['th', 'dental_fv'],
  ['ph', 'dental_fv'],
  ['wh', 'round_ou'],
  ['oo', 'round_ou'],
  ['ou', 'round_ou'],
  ['ee', 'spread_ei'],
  ['ea', 'spread_ei'],
  ['ai', 'wide_a'],
];

function classifyLetter(letter: string): VisemeId {
  if ('mbp'.includes(letter)) return 'closed_mbp';
  if ('ouw'.includes(letter)) return 'round_ou';
  if (letter === 'a') return 'wide_a';
  if ('eiy'.includes(letter)) return 'spread_ei';
  if ('fv'.includes(letter)) return 'dental_fv';
  if ('tdnl'.includes(letter)) return 'alveolar_tdnl';

  // Devanagari fallback
  if ('मबप'.includes(letter)) return 'closed_mbp';
  if ('उऊओऔ'.includes(letter)) return 'round_ou';
  if ('अआ'.includes(letter)) return 'wide_a';
  if ('इईएऐ'.includes(letter)) return 'spread_ei';
  if ('फव'.includes(letter)) return 'dental_fv';
  if ('तदनल'.includes(letter)) return 'alveolar_tdnl';

  return 'rest';
}

function buildLetterVisemes(letters: string): VisemeId[] {
  const visemes = letters.split('').map(classifyLetter);
  for (const [cluster, viseme] of GRAPHEME_CLUSTERS) {
    let from = 0;
    for (;;) {
      const at = letters.indexOf(cluster, from);
      if (at < 0) break;
      for (let i = at; i < at + cluster.length; i += 1) {
        visemes[i] = viseme;
      }
      from = at + 1;
    }
  }
  return visemes;
}

/**
 * The viseme for every letter of a word, grapheme clusters collapsed. Exposed so
 * a caller can walk the intra-word timeline without re-deriving it per sample.
 */
export function wordVisemeSequence(word: string): VisemeId[] {
  const letters = word
    .toLowerCase()
    .replace(/[^a-z\u0900-\u097f]/g, '');
  return letters ? buildLetterVisemes(letters) : [];
}

/**
 * Maps a spoken word + intra-word progress [0..1] to one of 7 deterministic
 * visemes. The letter index rule is unchanged; only the per-letter mapping
 * gained grapheme clusters.
 */
export function classifyWordViseme(
  word: string,
  intraWordProgress: number,
): VisemeId {
  const sequence = wordVisemeSequence(word);
  if (sequence.length === 0 || intraWordProgress < 0 || intraWordProgress > 1) {
    return 'rest';
  }

  const p = clampVal(intraWordProgress, 0, 0.9999);
  const idx = Math.min(sequence.length - 1, Math.floor(p * sequence.length));
  return sequence[idx];
}

/**
 * Finds the currently spoken word and active viseme at `timeSec`.
 */
export function getActiveSpeechState(
  words: TimedWord[],
  timeSec: number,
): ActiveSpeechState | null {
  for (let i = 0; i < words.length; i += 1) {
    const w = words[i];
    if (timeSec >= w.startSec && timeSec <= w.endSec) {
      const dur = Math.max(0.03, w.endSec - w.startSec);
      const progress = clampVal((timeSec - w.startSec) / dur, 0, 1);
      return {
        word: w.word,
        viseme: classifyWordViseme(w.word, progress),
        progress,
      };
    }
  }
  return null;
}

export interface BallisticArcState {
  /** Canvas-space vertical offset: negative is up, 0 is the ground. */
  y: number;
  /** Vertical velocity in px/sec (negative is rising). */
  vy: number;
}

/**
 * Closed-form projectile hop: parabolic rise to `apexPx` at mid-flight and a
 * symmetric fall back to the ground at `duration`. Zero outside the flight.
 */
export function evalBallisticArc(
  t: number,
  duration: number,
  apexPx: number,
): BallisticArcState {
  const dur = Number.isFinite(duration) ? duration : 0;
  if (!Number.isFinite(t) || dur <= 0 || t <= 0 || t >= dur || apexPx === 0) {
    return { y: 0, vy: 0 };
  }
  const u = t / dur;
  return {
    y: -4 * apexPx * u * (1 - u),
    vy: (-4 * apexPx * (1 - 2 * u)) / dur,
  };
}

/**
 * Impact freeze: pins a local clock at `triggerSec` for `holdSec`, then skips
 * the frozen span. Never returns a value greater than `t` and never runs
 * backwards, so scrubbing stays monotonic.
 */
export function evalHitStop(
  t: number,
  triggerSec: number,
  holdSec = 0.07,
): number {
  if (!Number.isFinite(t) || !Number.isFinite(triggerSec) || holdSec <= 0) {
    return t;
  }
  const elapsed = t - triggerSec;
  if (elapsed <= 0) {
    return t;
  }
  if (elapsed >= holdSec) {
    return t - holdSec;
  }
  return triggerSec;
}

export interface TumbleOptions {
  /** Duration of the initial ground-anchored fall before the first bounce. */
  fallDurationSec?: number;
  /** Apex height of the first bounce. */
  bounceHeightPx?: number;
  /** Restitution `e` in (0, 1): each bounce is `e` times shorter and `e^2` times lower. */
  restitution?: number;
  bounces?: number;
  /** Total rotation in radians applied across the whole tumble. */
  rotationRad?: number;
}

export interface TumbleState {
  /** Canvas-space height above the ground (never negative). */
  heightPx: number;
  rotationRad: number;
  settled: boolean;
}

/**
 * Piecewise analytic fall + restitution bounces. The body stays planted on the
 * ground while it rotates over, then bounces with shrinking arcs. Height is
 * zero before `triggerSec` and after settling, and continuous everywhere.
 */
export function evalTumble(
  t: number,
  triggerSec: number,
  opts: TumbleOptions = {},
): TumbleState {
  const fallDurationSec = Math.max(0.05, opts.fallDurationSec ?? 0.42);
  const bounceHeightPx = Math.max(0, opts.bounceHeightPx ?? 40);
  const restitution = clampVal(opts.restitution ?? 0.55, 0.1, 0.9);
  const bounces = Math.max(0, Math.round(opts.bounces ?? 4));
  const rotationRad = opts.rotationRad ?? 0;

  const elapsed = t - triggerSec;
  if (!Number.isFinite(elapsed) || elapsed <= 0) {
    return { heightPx: 0, rotationRad: 0, settled: false };
  }

  const bounceDurations: number[] = [];
  let totalDur = fallDurationSec;
  for (let k = 0; k < bounces; k += 1) {
    const dur = fallDurationSec * Math.pow(restitution, k + 1);
    bounceDurations.push(dur);
    totalDur += dur;
  }

  const progress = clampVal(elapsed / totalDur, 0, 1);
  const easedRotation = rotationRad * (1 - (1 - progress) * (1 - progress));

  if (elapsed >= totalDur) {
    return { heightPx: 0, rotationRad, settled: true };
  }

  if (elapsed < fallDurationSec) {
    return { heightPx: 0, rotationRad: easedRotation, settled: false };
  }

  let cursor = fallDurationSec;
  for (let k = 0; k < bounceDurations.length; k += 1) {
    const dur = bounceDurations[k];
    if (elapsed < cursor + dur) {
      const u = (elapsed - cursor) / dur;
      const height = bounceHeightPx * Math.pow(restitution, 2 * k);
      return {
        heightPx: height * 4 * u * (1 - u),
        rotationRad: easedRotation,
        settled: false,
      };
    }
    cursor += dur;
  }

  return { heightPx: 0, rotationRad, settled: true };
}

export interface FootPlantState {
  /** Normalized lift of each foot in [0, 1]; 0 means planted on the ground. */
  liftL: number;
  liftR: number;
  plantedL: boolean;
  plantedR: boolean;
}

/**
 * Alternating gait: the left foot swings through the first half of every
 * cycle and the right foot through the second, so exactly one foot can be
 * airborne at a time and planted feet stay at ground level.
 */
export function evalFootPlant(gaitPhase: number): FootPlantState {
  if (!Number.isFinite(gaitPhase)) {
    return { liftL: 0, liftR: 0, plantedL: true, plantedR: true };
  }
  const p = gaitPhase - Math.floor(gaitPhase);
  const liftL = p < 0.5 ? Math.sin(Math.PI * (p / 0.5)) : 0;
  const liftR = p >= 0.5 ? Math.sin(Math.PI * ((p - 0.5) / 0.5)) : 0;
  return {
    liftL,
    liftR,
    plantedL: liftL === 0,
    plantedR: liftR === 0,
  };
}

/**
 * Body lean that follows signed normalized velocity in the facing frame:
 * moving forward leans into the motion, moving backward leans back.
 */
export function evalMomentumLean(
  velocityNorm: number,
  facingDir: 1 | -1,
  maxLeanRad = 0.22,
): number {
  if (!Number.isFinite(velocityNorm)) {
    return 0;
  }
  return clampVal(velocityNorm, -1, 1) * maxLeanRad * facingDir;
}

/**
 * Delayed damped spring for cape / held-item / arm drag: stays at 0 until
 * `triggerSec + delaySec`, then overshoots and settles to 1.
 */
export function evalFollowThrough(
  t: number,
  triggerSec: number,
  delaySec = 0.08,
  stiffness = 120,
  damping = 9,
): number {
  const elapsed = t - triggerSec - delaySec;
  if (!Number.isFinite(elapsed) || elapsed <= 0) {
    return 0;
  }
  return evalDampedSpring(elapsed, stiffness, damping);
}

/**
 * Pre-move wind-up: a smooth negative scale delta that peaks mid-window and
 * returns to 0 at `progress = 0.2`, composed with `evalSquashStretch`.
 */
export function evalAnticipation(progress: number, amount = 0.15): number {
  const p = clampVal(progress, 0, 1);
  const amp = clampVal(amount, 0, 0.45);
  if (amp === 0 || p <= 0 || p >= 0.2) {
    return 0;
  }
  return -amp * Math.sin(Math.PI * (p / 0.2));
}
