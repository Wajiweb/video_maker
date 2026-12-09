import type { TimedWord } from '../types/timeline';

export interface BeatTimingInput {
  words: TimedWord[];
  sceneStartSec: number;
  sceneEndSec: number;
  onWord?: string | null;
  at?: number | null;
  estimatedDurSec?: number | null;
  fallbackOffsetSec?: number;
}

function clampTime(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function normalizeWordToken(word: string): string {
  return word
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\p{L}\p{N}]+/gu, '');
}

/**
 * Matches inflected words against a shorter spoken stem, so cues anchored to
 * "jump" still land on "jumped"/"jumping" and "kick" on "kicking"/"kicked".
 */
export function matchesWordStem(token: string, target: string): boolean {
  if (!token || !target) return false;
  const shorter = token.length <= target.length ? token : target;
  const longer = token.length <= target.length ? target : token;
  return shorter.length >= 3 && longer.startsWith(shorter);
}

/**
 * Resolves a mid-scene beat timestamp anchored to a spoken word (`onWord`) or
 * proportional `at * (actualDur / estDur)` scaling with clean fallback clamping.
 */
export function resolveBeatTime(input: BeatTimingInput): number {
  const {
    words,
    sceneStartSec,
    sceneEndSec,
    onWord,
    at,
    estimatedDurSec,
    fallbackOffsetSec = 0,
  } = input;

  const actualDur = Math.max(0.05, sceneEndSec - sceneStartSec);

  if (onWord && onWord.trim() && words.length > 0) {
    const cleanTarget = normalizeWordToken(onWord);
    if (cleanTarget) {
      const exact = words.find(
        (w) => normalizeWordToken(w.word) === cleanTarget,
      );
      if (exact) {
        return clampTime(exact.startSec, sceneStartSec, sceneEndSec);
      }
      const stemmed = words.find((w) =>
        matchesWordStem(normalizeWordToken(w.word), cleanTarget),
      );
      if (stemmed) {
        return clampTime(stemmed.startSec, sceneStartSec, sceneEndSec);
      }
      const partial = words.find((w) => {
        const token = normalizeWordToken(w.word);
        return (
          token.length > 0 &&
          (token.includes(cleanTarget) || cleanTarget.includes(token))
        );
      });
      if (partial) {
        return clampTime(partial.startSec, sceneStartSec, sceneEndSec);
      }
    }
  }

  if (typeof at === 'number' && Number.isFinite(at)) {
    const estDur =
      estimatedDurSec && estimatedDurSec > 0 ? estimatedDurSec : actualDur;
    const scaledOffset = at * (actualDur / estDur);
    return clampTime(sceneStartSec + scaledOffset, sceneStartSec, sceneEndSec);
  }

  return clampTime(sceneStartSec + fallbackOffsetSec, sceneStartSec, sceneEndSec);
}

/**
 * Resolves the first spoken word from `candidates` that actually occurs in the
 * scene, so action beats land on narration instead of a fixed offset.
 */
export function resolveWordAnchoredTime(
  words: TimedWord[],
  candidates: readonly string[],
  sceneStartSec: number,
  sceneEndSec: number,
): number | null {
  for (const candidate of candidates) {
    const cleanTarget = normalizeWordToken(candidate);
    if (!cleanTarget) continue;
    const match = words.find((w) => {
      const token = normalizeWordToken(w.word);
      return token === cleanTarget || matchesWordStem(token, cleanTarget);
    });
    if (match) {
      return clampTime(match.startSec, sceneStartSec, sceneEndSec);
    }
  }
  return null;
}
