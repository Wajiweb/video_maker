import type { SyncedScene, TimedWord } from '../types/timeline';
import type { ExtendedSfxType } from './sfxSynth';

/**
 * Timeline-level sound design.
 *
 * Per-scene inference (explicit `sfx`, transitions, actions, shots, scares)
 * says what the author asked for. This module listens to what the script
 * actually does — cuts, on-screen text, stat and list reveals, the words the
 * narrator leans on, the hook and the ending — and proposes the rest.
 *
 * The rules are deliberately conservative. Amateur edits fail because every
 * beat has a sound on it; a professional mix places a few, spaced, and lets the
 * voice carry the rest. So candidates are scored, then filtered by weight-aware
 * spacing, per-scene and per-minute budgets, and a same-sound repetition ban.
 */

export type SfxReason =
  | 'authored'
  | 'hook'
  | 'scene_cut'
  | 'ending'
  | 'stat'
  | 'text_reveal'
  | 'list_item'
  | 'sound_word'
  | 'emphasis'
  | 'number';

export type SfxWeight = 'light' | 'medium' | 'heavy';

export type SfxDensity = 'off' | 'minimal' | 'balanced';

export interface SfxPlacement {
  sfx: ExtendedSfxType;
  startSec: number;
  reason: SfxReason;
  weight: SfxWeight;
}

export interface SfxDirectorOptions {
  /** How much detected sound design to add on top of the authored cues. */
  density?: SfxDensity;
  /** Timeline end; detected cues whose tail would be cut off are dropped. */
  totalDurationSec?: number;
}

const PERCEPTUAL_LEAD_SEC = 0.04;

const HEAVY_SFX = new Set<ExtendedSfxType>([
  'deep_boom',
  'boom',
  'explosion',
  'impact',
  'sting',
  'thunder',
  'gong',
  'temple_bell',
  'roar',
  'scream',
  'slam',
  'suspense',
  'sub_drop',
  'braam',
]);

const LIGHT_SFX = new Set<ExtendedSfxType>([
  'pop',
  'click',
  'tick',
  'ding',
  'shutter',
  'glitch',
  'jump',
  'heartbeat',
  'wingflap',
  'footsteps',
  'typing',
  'notification',
  'door_creak',
]);

export function weightOfSfx(sfx: ExtendedSfxType): SfxWeight {
  if (HEAVY_SFX.has(sfx)) return 'heavy';
  if (LIGHT_SFX.has(sfx)) return 'light';
  return 'medium';
}

interface DensityRules {
  maxPerScene: number;
  maxPerMinute: number;
  cutCues: boolean;
  hookAndEnding: boolean;
}

const DENSITY_RULES: Record<SfxDensity, DensityRules> = {
  off: { maxPerScene: 0, maxPerMinute: 0, cutCues: false, hookAndEnding: false },
  minimal: { maxPerScene: 1, maxPerMinute: 3, cutCues: false, hookAndEnding: false },
  balanced: { maxPerScene: 2, maxPerMinute: 5, cutCues: true, hookAndEnding: true },
};

interface Candidate {
  sfx: ExtendedSfxType;
  startSec: number;
  score: number;
  reason: SfxReason;
  sceneIndex: number;
}

function requiredGap(a: SfxWeight, b: SfxWeight): number {
  if (a === 'heavy' && b === 'heavy') return 2.6;
  if (a === 'heavy' || b === 'heavy') return 1.5;
  if (a === 'medium' || b === 'medium') return 0.9;
  return 0.55;
}

function normalizeWord(word: string): string {
  return word
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9%\u0900-\u097f]/g, '');
}

/** Word timings, or a character-weighted estimate when alignment is missing. */
function wordsOf(scene: SyncedScene): TimedWord[] {
  if (Array.isArray(scene.words) && scene.words.length > 0) {
    return scene.words;
  }
  const tokens = scene.narration.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  const totalChars =
    tokens.reduce((sum, token) => sum + token.length + 1, 0) || 1;
  const duration = Math.max(0.2, scene.endSec - scene.startSec);
  let cursor = scene.startSec;
  return tokens.map((word) => {
    const length = ((word.length + 1) / totalChars) * duration;
    const startSec = cursor;
    cursor += length;
    return { word, startSec, endSec: startSec + length * 0.92 };
  });
}

interface WordRule {
  pattern: RegExp;
  sfx: ExtendedSfxType;
  score: number;
}

/** Words that name a sound: the sound itself is the only correct answer. */
const SOUND_WORD_RULES: readonly WordRule[] = [
  { pattern: /^(boom|boomed|bang|banged|blast|blasts)$/, sfx: 'boom', score: 560 },
  { pattern: /^(explode|exploded|explosion|explosions)$/, sfx: 'explosion', score: 560 },
  { pattern: /^(crash|crashed|smash|smashed|slam|slammed)$/, sfx: 'slam', score: 560 },
  { pattern: /^(scream|screamed|shriek|shrieked|yelled)$/, sfx: 'scream', score: 560 },
  { pattern: /^(thunder|thunderstorm|lightning)$/, sfx: 'thunder', score: 560 },
  { pattern: /^(ring|rang|ringing|rings)$/, sfx: 'ring', score: 540 },
  { pattern: /^(applause|clap|clapped|clapping|cheer|cheered|cheers)$/, sfx: 'applause', score: 540 },
  { pattern: /^(punch|punched|slap|slapped|kicked|kick)$/, sfx: 'punch', score: 540 },
  { pattern: /^(whoosh|swish|flew|dashed|rushed)$/, sfx: 'whoosh', score: 520 },
  { pattern: /^(bell|bells)$/, sfx: 'bell', score: 520 },
  { pattern: /^(gunshot|shot|fired|shoot)$/, sfx: 'impact', score: 540 },
  { pattern: /^(glitch|glitched|static)$/, sfx: 'glitch', score: 520 },
  { pattern: /^(laser|beam)$/, sfx: 'laser', score: 520 },
  { pattern: /^(money|cash|rupees|dollars|paid|salary|profit)$/, sfx: 'cash', score: 500 },
  { pattern: /^(heartbeat|pulse)$/, sfx: 'heartbeat', score: 500 },
  { pattern: /^(rain|raining|rained|rainy|downpour|drizzle)$/, sfx: 'rain', score: 520 },
  { pattern: /^(wind|windy|winds|storm|stormy|gale|breeze)$/, sfx: 'wind', score: 520 },
  { pattern: /^(fire|burning|burned|burnt|flames|blaze|blazed)$/, sfx: 'fire_crackle', score: 500 },
  { pattern: /^(footsteps|footstep|steps|stepped|walked|walking|ran|running)$/, sfx: 'footsteps', score: 480 },
  { pattern: /^(siren|sirens|alarm|alarms)$/, sfx: 'siren', score: 520 },
  { pattern: /^(sword|blade|knife|dagger|swords)$/, sfx: 'sword', score: 520 },
  { pattern: /^(glass|shatter|shattered|shards)$/, sfx: 'glass_break', score: 500 },
  { pattern: /^(gasp|gasped|gasps)$/, sfx: 'crowd_gasp', score: 480 },
  { pattern: /^(typed|typing|keyboard|keys|laptop)$/, sfx: 'typing', score: 460 },
  { pattern: /^(engine|car|cars|bike|motorcycle|vehicle|truck)$/, sfx: 'engine', score: 480 },
  { pattern: /^(door|doors|creak|creaked|creaking)$/, sfx: 'door_creak', score: 480 },
  { pattern: /^(message|notification|notified|texted|alert)$/, sfx: 'notification', score: 440 },
];

/** Words the narrator leans on. One accent per scene at most. */
const EMPHASIS_RULES: readonly WordRule[] = [
  {
    pattern: /^(dead|death|die|died|dies|kill|killed|blood|war|nightmare|ghost|ghosts|monster|evil|terrifying|horror|dark|grave|curse|cursed)$/,
    sfx: 'sting',
    score: 470,
  },
  {
    pattern: /^(suddenly|shocking|shocked|unbelievable|impossible|insane|crazy|terrifying)$/,
    sfx: 'impact',
    score: 460,
  },
  {
    pattern: /^(never|always|biggest|largest|greatest|worst|best|secret|truth|nobody|everyone|warning|danger|dangerous)$/,
    sfx: 'reveal',
    score: 440,
  },
  {
    pattern: /^(success|successful|won|winner|victory|achieved|achievement|finally)$/,
    sfx: 'success',
    score: 430,
  },
  {
    pattern: /^(amazing|beautiful|perfect|wonderful|incredible)$/,
    sfx: 'chime',
    score: 420,
  },
];

const NUMBER_PATTERN =
  /^(\d+|%|percent|million|billion|thousand|crore|lakh|hundred)$/;

const CAMERA_CUT_SFX: Record<string, ExtendedSfxType> = {
  punch_zoom_in: 'whip',
};

function matchRule(
  rules: readonly WordRule[],
  word: string,
): WordRule | null {
  for (const rule of rules) {
    if (rule.pattern.test(word)) return rule;
  }
  return null;
}

function clampToScene(scene: SyncedScene, timeSec: number): number {
  return Math.min(scene.endSec, Math.max(scene.startSec, timeSec));
}

function detectSceneCues(
  scene: SyncedScene,
  index: number,
  sceneCount: number,
  rules: DensityRules,
): Candidate[] {
  const candidates: Candidate[] = [];
  const words = wordsOf(scene);
  const durationSec = Math.max(0, scene.endSec - scene.startSec);

  const push = (
    sfx: ExtendedSfxType,
    atSec: number,
    score: number,
    reason: SfxReason,
  ): void => {
    if (!Number.isFinite(atSec)) return;
    candidates.push({
      sfx,
      startSec: clampToScene(scene, atSec - PERCEPTUAL_LEAD_SEC),
      score,
      reason,
      sceneIndex: index,
    });
  };

  if (index === 0) {
    if (rules.hookAndEnding) {
      push('impact', scene.startSec, 800, 'hook');
    }
  } else if (rules.cutCues) {
    const camera = String(scene.camera ?? '');
    const cutSfx = CAMERA_CUT_SFX[camera];
    if (cutSfx) {
      push(cutSfx, scene.startSec, 700, 'scene_cut');
    }
  }

  // A scene shorter than a breath has no room for an accent of its own.
  if (durationSec < 1.5) {
    return candidates;
  }

  if (index === sceneCount - 1 && rules.hookAndEnding && words.length > 0) {
    const lastWord = words[words.length - 1];
    if (scene.endSec - lastWord.endSec >= 0.45) {
      push('reveal', lastWord.endSec + 0.18, 750, 'ending');
    }
  }

  if (scene.overlayText && scene.overlayText.trim().length > 0) {
    push('pop', scene.startSec + 0.25, 600, 'text_reveal');
  }

  if (scene.number || scene.type === 'stat') {
    const numericWord = words.find((word) =>
      NUMBER_PATTERN.test(normalizeWord(word.word)),
    );
    const atSec = numericWord
      ? numericWord.startSec
      : scene.startSec + durationSec * 0.35;
    push('ding', atSec, 650, 'stat');
  }

  if (scene.list && scene.list.length > 0 && words.length > 0) {
    const items = scene.list.slice(0, 4);
    items.forEach((item, itemIndex) => {
      const token = normalizeWord(item.text.split(/\s+/)[0] ?? '');
      const matched =
        token.length > 2
          ? words.find((word) => normalizeWord(word.word) === token)
          : undefined;
      const fallback =
        scene.startSec + durationSec * (0.35 + (0.5 * itemIndex) / items.length);
      push('pop', matched ? matched.startSec : fallback, 300, 'list_item');
    });
  }

  const soundWords: Array<{ rule: WordRule; word: TimedWord }> = [];
  let bestEmphasis: { rule: WordRule; word: TimedWord } | null = null;
  let bestNumber: TimedWord | null = null;

  for (const word of words) {
    const normalized = normalizeWord(word.word);
    if (!normalized) continue;

    const soundRule = matchRule(SOUND_WORD_RULES, normalized);
    if (soundRule) {
      soundWords.push({ rule: soundRule, word });
    }

    const emphasisRule = matchRule(EMPHASIS_RULES, normalized);
    if (
      emphasisRule &&
      (!bestEmphasis || emphasisRule.score > bestEmphasis.rule.score)
    ) {
      bestEmphasis = { rule: emphasisRule, word };
    }

    if (!bestNumber && NUMBER_PATTERN.test(normalized)) {
      bestNumber = word;
    }
  }

  // A sentence can name two sounds ("the door slammed and the phone rang");
  // both are literal, so both are worth a cue. Anything beyond two is noise.
  for (const hit of soundWords.slice(0, 2)) {
    push(hit.rule.sfx, hit.word.startSec, hit.rule.score, 'sound_word');
  }
  if (bestEmphasis) {
    push(
      bestEmphasis.rule.sfx,
      bestEmphasis.word.startSec,
      bestEmphasis.rule.score,
      'emphasis',
    );
  }
  if (bestNumber && !scene.number && scene.type !== 'stat') {
    push('ding', bestNumber.startSec, 350, 'number');
  }

  return candidates;
}

function sceneIndexAt(
  scenes: readonly SyncedScene[],
  timeSec: number,
): number {
  for (let i = 0; i < scenes.length; i += 1) {
    if (timeSec < scenes[i].endSec) return i;
  }
  return Math.max(0, scenes.length - 1);
}

/**
 * Merges the authored cues with detected ones and returns the final plan,
 * ordered by time.
 */
export function directSfxPlan(params: {
  scenes: readonly SyncedScene[];
  authored: ReadonlyArray<{ sfx: ExtendedSfxType; startSec: number }>;
  options?: SfxDirectorOptions;
}): SfxPlacement[] {
  const { scenes, authored, options = {} } = params;
  const density = options.density ?? 'balanced';
  const rules = DENSITY_RULES[density];
  const timelineEndSec =
    options.totalDurationSec ??
    (scenes.length > 0 ? scenes[scenes.length - 1].endSec : 0);

  const accepted: Array<SfxPlacement & { sceneIndex: number; detected: boolean }> =
    authored
      .filter((event) => event.sfx !== 'none' && Number.isFinite(event.startSec))
      .map((event) => ({
        sfx: event.sfx,
        startSec: Math.max(0, event.startSec),
        reason: 'authored' as const,
        weight: weightOfSfx(event.sfx),
        sceneIndex: sceneIndexAt(scenes, event.startSec),
        detected: false,
      }));

  if (rules.maxPerScene === 0 && rules.maxPerMinute === 0) {
    return accepted
      .map(({ sfx, startSec, reason, weight }) => ({ sfx, startSec, reason, weight }))
      .sort((a, b) => a.startSec - b.startSec);
  }

  const candidates: Candidate[] = [];
  scenes.forEach((scene, index) => {
    candidates.push(...detectSceneCues(scene, index, scenes.length, rules));
  });

  // A scene whose sound the author picked by hand keeps its own voice: the
  // director may add at most one accent on top of it.
  const authoredScenes = new Set<number>();
  for (const event of accepted) {
    authoredScenes.add(event.sceneIndex);
  }
  const sceneCap = (sceneIndex: number): number =>
    authoredScenes.has(sceneIndex) ? Math.min(1, rules.maxPerScene) : rules.maxPerScene;

  const detectedPerScene = new Map<number, number>();
  const detectedTimes: number[] = [];
  const sorted = candidates.sort(
    (a, b) => b.score - a.score || a.startSec - b.startSec,
  );

  for (const candidate of sorted) {
    const weight = weightOfSfx(candidate.sfx);

    if (candidate.startSec < 0.12 && candidate.reason !== 'hook') continue;
    if (candidate.startSec > timelineEndSec - 0.3) continue;

    if ((detectedPerScene.get(candidate.sceneIndex) ?? 0) >= sceneCap(candidate.sceneIndex)) {
      continue;
    }

    const minuteStart = candidate.startSec - 60;
    const inWindow = detectedTimes.filter(
      (time) => time > minuteStart && time <= candidate.startSec,
    ).length;
    const perMinuteCap =
      candidate.reason === 'hook' || candidate.reason === 'ending'
        ? rules.maxPerMinute + 1
        : rules.maxPerMinute;
    if (inWindow >= perMinuteCap) continue;

    const clash = accepted.some((placed) => {
      const gap = Math.abs(placed.startSec - candidate.startSec);
      if (gap < requiredGap(placed.weight, weight)) return true;
      return placed.sfx === candidate.sfx && gap < 4;
    });
    if (clash) continue;

    accepted.push({
      sfx: candidate.sfx,
      startSec: candidate.startSec,
      reason: candidate.reason,
      weight,
      sceneIndex: candidate.sceneIndex,
      detected: true,
    });
    detectedPerScene.set(
      candidate.sceneIndex,
      (detectedPerScene.get(candidate.sceneIndex) ?? 0) + 1,
    );
    detectedTimes.push(candidate.startSec);
  }

  return accepted
    .map(({ sfx, startSec, reason, weight }) => ({ sfx, startSec, reason, weight }))
    .sort((a, b) => a.startSec - b.startSec);
}
