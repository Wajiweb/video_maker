import type { TimedWord } from '../types/timeline';

export type VisemeId =
  | 'closed_mbp'
  | 'round_ou'
  | 'wide_a'
  | 'spread_ei'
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
 * Deterministic decaying camera trauma offset + roll angle after a shock or impact.
 */
export function evalCameraTrauma(
  timeSec: number,
  triggerSec: number,
  intensity = 1,
): { offsetX: number; offsetY: number; angleRad: number } {
  const elapsed = timeSec - triggerSec;
  if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed > 0.5) {
    return { offsetX: 0, offsetY: 0, angleRad: 0 };
  }

  const linear = clampVal(1 - elapsed / 0.5, 0, 1);
  const trauma = linear * linear * clampVal(intensity, 0, 1.5);
  if (trauma < 0.002) {
    return { offsetX: 0, offsetY: 0, angleRad: 0 };
  }

  return {
    offsetX: Math.sin(elapsed * 78) * 0.022 * trauma,
    offsetY: Math.cos(elapsed * 64) * 0.018 * trauma,
    angleRad: Math.sin(elapsed * 53) * 0.018 * trauma,
  };
}

/**
 * Maps a spoken word + intra-word progress [0..1] to one of 5 deterministic visemes.
 */
export function classifyWordViseme(
  word: string,
  intraWordProgress: number,
): VisemeId {
  const letters = word
    .toLowerCase()
    .replace(/[^a-z\u0900-\u097f]/g, '');
  if (!letters || intraWordProgress < 0 || intraWordProgress > 1) {
    return 'rest';
  }

  const p = clampVal(intraWordProgress, 0, 0.9999);
  const idx = Math.min(letters.length - 1, Math.floor(p * letters.length));
  const ch = letters[idx];

  if (ch === 'm' || ch === 'b' || ch === 'p') {
    return 'closed_mbp';
  }
  if (ch === 'o' || ch === 'u' || ch === 'w') {
    return 'round_ou';
  }
  if (ch === 'a') {
    return 'wide_a';
  }
  if (ch === 'e' || ch === 'i' || ch === 'y') {
    return 'spread_ei';
  }
  return 'rest';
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
