import type {
  CastMember,
  CharacterAction,
  CharacterEmotion,
  CharacterSlot,
  StickmanAccessory,
  Theme,
  TransitionType,
  VisualStyle,
} from '../types/script';
import { resolveStickmanAccessory } from '../types/script';
import type { SyncedScene } from '../types/timeline';
import { resolveBeatTime, resolveWordAnchoredTime } from './beatTiming';
import { clamp01, drawSpeechBubble } from './characterParts';
import { drawFlatCharacter } from './characterSkinFlat';
import { drawInkCharacter } from './characterSkinInk';
import { drawRoughCharacter } from './characterSkinRough';
import { smootherstep } from './easing';
import { solveFace } from './faceSolver';
import {
  evalMouthShape,
  evalMouthVisemeWeights,
  type MouthEnvelope,
} from './lipSync';
import {
  evalCharacterPose,
  evalCharacterSecondary,
  evalCrossScenePose,
  locomotionBudget,
  poseBlendSec,
  type MotionPlanInput,
} from './motionPlan';
import {
  evalAnticipation,
  evalBallisticArc,
  evalDampedSpring,
  evalFootPlant,
  evalHitStop,
  evalMomentumLean,
  evalSquashStretch,
  evalTumble,
  type FootPlantState,
} from './motionPhysics';
import type { ProceduralCanvas2DContext } from './proceduralWorld';
import { inferSceneSetting, WHITEBOARD_INK_REVEAL_SEC } from './proceduralWorld';
import {
  FLAT_RIG,
  ROUGH_RIG,
  STICK_RIG,
  type SolvedPose,
} from './skeleton';
import { resolveGroundY } from './stageContract';

export type ActingMode = 'auto' | 'script_only' | 'off';

export interface ResolvedCharacter {
  id: string;
  role?: string;
  species?: string;
  emotion: CharacterEmotion;
  action: CharacterAction;
  speechBubble?: string | null;
  arms?: 2 | 4 | 6 | 8;
  halo?: boolean;
  aura?: string;
  tilak?: boolean;
  crown?: boolean;
  float?: boolean;
  cape?: boolean;
  hold?: string;
  items?: string[];
  color?: string;
  stickmanAccessory?: StickmanAccessory;
}

export interface CharacterTraits {
  skinTone: string;
  hairStyle: 'short' | 'spiky' | 'bob' | 'bun' | 'curly' | 'hoodie';
  hairColor: string;
  outfitColor: string;
  accentColor: string;
  accessory: 'none' | 'glasses' | 'headphones' | 'tie' | 'scarf';
}

export interface DrawCharactersOptions {
  width: number;
  height: number;
  scale: number;
  scene: SyncedScene;
  /**
   * The scene before this one. While its fade is still open a figure continues
   * the outgoing pose instead of snapping to the new action.
   */
  prevScene?: SyncedScene | null;
  style: VisualStyle;
  theme: Theme;
  timeSec: number;
  localTimeSec?: number;
  isSpeaking: boolean;
  actingMode: ActingMode;
  characterSeed: number;
  cast?: Record<string, CastMember>;
  /** Loudness envelope of the voiceover; absent keeps word-timing-only mouths. */
  voiceEnvelope?: MouthEnvelope | null;
  /** Screen-space y of the floor. Defaults to the ground line of this scene's world. */
  groundY?: number;
}

/**
 * Stateless per-frame physics for one character. Every field is a closed-form
 * function of time, so scrubbing and sequential export produce identical poses.
 */
export interface CharacterMotionState {
  /** Vertical offset in px (negative is up). */
  liftPx: number;
  leanRad: number;
  squash: { scaleX: number; scaleY: number };
  tumbleRad: number;
  /** Scene-local clock with impact freeze applied. */
  hitStopLocalTimeSec: number;
  foot: FootPlantState;
  /** Beat response in 0..1, for the cape / hair / prop lag. */
  pulseAt?: (localTimeSec: number) => number;
  elevationPx: number;
}

const ACTION_BEAT_WORDS: Partial<Record<CharacterAction, readonly string[]>> = {
  punch: ['punch', 'hit', 'strike', 'smash', 'slam'],
  kick: ['kick', 'boot', 'stomp'],
  fight: ['fight', 'attack', 'strike', 'battle'],
  celebrate: ['jump', 'celebrate', 'cheer', 'win', 'hooray'],
  fall: ['fall', 'drop', 'collapse', 'trip'],
  dodge: ['dodge', 'duck', 'avoid', 'evade'],
  shock: ['shock', 'gasp', 'surprise', 'stunned'],
};

const IMPACT_ACTIONS: readonly CharacterAction[] = ['punch', 'kick', 'fight'];

function resolveActionBeatLocalSec(
  scene: SyncedScene,
  action: CharacterAction,
): number {
  const anchored = resolveWordAnchoredTime(
    scene.words,
    ACTION_BEAT_WORDS[action] ?? [],
    scene.startSec,
    scene.endSec,
  );
  const beatSec =
    anchored ??
    resolveBeatTime({
      words: scene.words,
      sceneStartSec: scene.startSec,
      sceneEndSec: scene.endSec,
      fallbackOffsetSec: Math.min(
        0.6,
        Math.max(0.15, (scene.endSec - scene.startSec) * 0.25),
      ),
    });
  return Math.max(0, beatSec - scene.startSec);
}

function buildCharacterMotion(input: {
  char: ResolvedCharacter;
  scene: SyncedScene;
  timeSec: number;
  localTimeSec: number;
  slotIndex: number;
  facingDir: 1 | -1;
  charScale: number;
}): CharacterMotionState {
  const { char, scene, timeSec, localTimeSec, slotIndex, facingDir, charScale } =
    input;
  const action = char.action;
  const beatLocalSec = resolveActionBeatLocalSec(scene, action);
  const isImpact = IMPACT_ACTIONS.includes(action);

  const hitStopLocalTimeSec = isImpact
    ? evalHitStop(localTimeSec, beatLocalSec, 0.07)
    : localTimeSec;

  const arcDurationSec =
    action === 'celebrate' ? 0.46 : action === 'dodge' ? 0.3 : 0;
  const arcApexPx = (action === 'celebrate' ? 44 : 18) * charScale;
  const arc =
    arcDurationSec > 0
      ? evalBallisticArc(
          hitStopLocalTimeSec - beatLocalSec,
          arcDurationSec,
          arcApexPx,
        )
      : { y: 0, vy: 0 };

  const tumble =
    action === 'fall'
      ? evalTumble(localTimeSec, beatLocalSec, {
          fallDurationSec: 0.38,
          bounceHeightPx: 26 * charScale,
          restitution: 0.5,
          bounces: 3,
          rotationRad: -1.1 * facingDir,
        })
      : { heightPx: 0, rotationRad: 0, settled: false };

  const gaitRate = action === 'run' ? 12 : action === 'walk' ? 7 : 0;
  const foot = evalFootPlant(
    gaitRate > 0 ? ((timeSec + slotIndex * 1.7) * gaitRate) / (Math.PI * 2) : 0,
  );

  const velocityNorm =
    action === 'run'
      ? 0.9
      : action === 'walk'
        ? 0.5
        : isImpact
          ? 0.35
          : action === 'dodge'
            ? -0.55
            : 0;
  const leanRad = evalMomentumLean(velocityNorm, facingDir, 0.07);

  const usesFollowThrough =
    isImpact || action === 'fall' || action === 'celebrate';
  // The beat as a signal over time rather than a number at this instant, so
  // secondary motion can differentiate it and the appendages answer the strike
  // a moment after the body does.
  const pulseAt = usesFollowThrough
    ? (t: number) =>
        t > beatLocalSec ? evalDampedSpring(t - beatLocalSec, 130, 9) : 0
    : undefined;

  const anticipation = evalAnticipation(
    clamp01(localTimeSec - (beatLocalSec - 0.2)),
    0.16,
  );
  const squash = {
    scaleX: 1 / (1 + anticipation),
    scaleY: 1 + anticipation,
  };

  const liftPx = arc.y - tumble.heightPx;
  return {
    liftPx,
    leanRad,
    squash,
    tumbleRad: tumble.rotationRad,
    hitStopLocalTimeSec,
    foot,
    pulseAt,
    elevationPx: Math.max(0, -liftPx),
  };
}

/**
 * How much of the outgoing scene still holds the figure at this instant. Eased at
 * both ends so opening and closing the blend never leaves a kink in the motion.
 */
function poseCarryFraction(
  prevScene: SyncedScene | null | undefined,
  transition: TransitionType,
  localSec: number,
): number {
  if (!prevScene) {
    return 0;
  }
  const blendSec = poseBlendSec(transition);
  if (localSec >= blendSec) {
    return 0;
  }
  return 1 - smootherstep(clamp01(localSec / blendSec));
}

/** The same role one scene earlier, falling back to the same slot. */
function findCarryoverCharacter(
  prevChars: ResolvedCharacter[],
  char: ResolvedCharacter,
  slotIndex: number,
): ResolvedCharacter | null {
  return (
    prevChars.find((other) => other.id === char.id) ??
    (prevChars[slotIndex] ?? null)
  );
}

/**
 * The same character as the previous scene would have kept playing it. Stage
 * geometry, rig and clock are shared; only the action, its duration, the physics
 * overlay and the continued local time belong to the outgoing scene.
 */
function carryoverInput(
  base: MotionPlanInput,
  prev: {
    scene: SyncedScene;
    char: ResolvedCharacter;
    motion: CharacterMotionState;
  },
): MotionPlanInput {
  const prevDurationSec = Math.max(0.1, prev.scene.endSec - prev.scene.startSec);
  return {
    ...base,
    action: prev.char.action,
    localTimeSec: prevDurationSec + base.localTimeSec,
    sceneDurationSec: prevDurationSec,
    overlay: prev.motion,
    floats: prev.char.float === true,
  };
}

const SKIN_TONES = ['#f5d0b5', '#e2b18d', '#c6865c', '#8d5524', '#f9dec9'] as const;
const HAIR_STYLES: CharacterTraits['hairStyle'][] = [
  'short',
  'spiky',
  'bob',
  'bun',
  'curly',
  'hoodie',
];
const HAIR_COLORS = ['#18181b', '#451a03', '#92400e', '#cbd5e1', '#7c2d12'] as const;
const OUTFIT_COLORS = [
  '#2563eb',
  '#dc2626',
  '#059669',
  '#7c3aed',
  '#d97706',
  '#334155',
] as const;
const ACCENT_COLORS = ['#f59e0b', '#22d3ee', '#f472b6', '#a3e635'] as const;
const ACCESSORIES: CharacterTraits['accessory'][] = [
  'none',
  'glasses',
  'headphones',
  'tie',
  'scarf',
];

function hashStringSeed(seed: number, id: string): number {
  let h = (seed * 2654435761) >>> 0;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

/**
 * Generates deterministic character appearance traits from `characterSeed + id`.
 */
export function buildCharacterTraits(
  characterSeed: number,
  id: string,
): CharacterTraits {
  const h = hashStringSeed(characterSeed, id);
  return {
    skinTone: SKIN_TONES[h % SKIN_TONES.length],
    hairStyle: HAIR_STYLES[(h >>> 4) % HAIR_STYLES.length],
    hairColor: HAIR_COLORS[(h >>> 8) % HAIR_COLORS.length],
    outfitColor: OUTFIT_COLORS[(h >>> 12) % OUTFIT_COLORS.length],
    accentColor: ACCENT_COLORS[(h >>> 16) % ACCENT_COLORS.length],
    accessory: ACCESSORIES[(h >>> 20) % ACCESSORIES.length],
  };
}

const ACTING_RULES: Array<{
  pattern: RegExp;
  emotion: CharacterEmotion;
  action: CharacterAction;
}> = [
  {
    pattern: /\b(cry|crying|cried|tears|sob|weep|heartbreak|grief|tragic)\b/i,
    emotion: 'sad',
    action: 'cry',
  },
  {
    pattern: /\b(run|running|ran|chase|chased|escape|sprint|flee|rush)\b/i,
    emotion: 'scared',
    action: 'run',
  },
  {
    pattern: /\b(hug|hugging|love|embrace|comfort|together)\b/i,
    emotion: 'happy',
    action: 'hug',
  },
  {
    pattern: /\b(fight|fighting|battle|clash|punch|punching|kick|kicking|duel|combat)\b/i,
    emotion: 'angry',
    action: 'fight',
  },
  {
    pattern: /\b(dodge|dodging|evade|duck|sidestep|matrix)\b/i,
    emotion: 'surprised',
    action: 'dodge',
  },
  {
    pattern: /\b(facepalm|sigh|embarrassed|cringe|stupid mistake)\b/i,
    emotion: 'sad',
    action: 'facepalm',
  },
  {
    pattern: /\b(shrug|no idea|who knows|confused|uncertain|meh)\b/i,
    emotion: 'neutral',
    action: 'shrug',
  },
  {
    pattern: /\b(angry|furious|rage|scream|yell|betray|hate)\b/i,
    emotion: 'angry',
    action: 'point',
  },
  {
    pattern: /\b(shock|shocked|secret|reveal|suddenly|nobody|unbelievable|discovered|discover)\b/i,
    emotion: 'surprised',
    action: 'point',
  },
  {
    pattern: /\b(win|won|money|million|success|celebrate|rich|victory|champion|jackpot)\b/i,
    emotion: 'happy',
    action: 'celebrate',
  },
  {
    pattern: /\b(think|wonder|question|why|mystery|solve|clue|scientist|traced)\b/i,
    emotion: 'neutral',
    action: 'think',
  },
  {
    pattern: /\b(scared|fear|terror|horror|monster|creep|nightmare)\b/i,
    emotion: 'scared',
    action: 'idle',
  },
];

/**
 * Detects expressive emotion and action cues directly from narration keywords.
 */
export function inferCharacterActing(narration: string): {
  emotion: CharacterEmotion;
  action: CharacterAction;
} {
  for (const rule of ACTING_RULES) {
    if (rule.pattern.test(narration)) {
      return { emotion: rule.emotion, action: rule.action };
    }
  }
  return { emotion: 'neutral', action: 'talk' };
}

export function resolveSceneCharacters(
  scene: SyncedScene,
  actingMode: ActingMode,
  cast?: Record<string, CastMember>,
): ResolvedCharacter[] {
  if (actingMode === 'off') {
    return [];
  }

  const declared: CharacterSlot[] = scene.characters ?? scene.people ?? [];
  const inferred = inferCharacterActing(scene.narration);

  const attachCastAndTraits = (
    base: ResolvedCharacter,
    slot?: CharacterSlot,
  ): ResolvedCharacter => {
    const c = cast?.[base.id];
    const species = slot?.species ?? c?.species;
    const arms = slot?.arms ?? c?.arms;
    const halo = slot?.halo ?? c?.halo;
    const aura = slot?.aura ?? c?.aura;
    const tilak = slot?.tilak ?? c?.tilak;
    const crown = slot?.crown ?? c?.crown;
    const float = slot?.float ?? c?.float;
    const cape = slot?.cape ?? c?.cape;
    const hold = slot?.hold ?? c?.hold;
    const items = slot?.items ?? c?.items;
    const color = c?.color;
    const role = base.role ?? c?.role;
    const stickmanAccessory = resolveStickmanAccessory(
      role,
      slot?.stickmanAccessory ?? c?.stickmanAccessory,
    );

    const out: ResolvedCharacter = {
      id: base.id,
      role,
      emotion: base.emotion,
      action: base.action,
      ...(base.speechBubble !== undefined ? { speechBubble: base.speechBubble } : {}),
    };
    const explicitAccessory = slot?.stickmanAccessory ?? c?.stickmanAccessory;
    if (stickmanAccessory !== 'none' || explicitAccessory !== undefined) {
      out.stickmanAccessory = stickmanAccessory;
    }
    if (species !== undefined) out.species = species;
    if (arms !== undefined) out.arms = arms;
    if (halo !== undefined) out.halo = halo;
    if (aura !== undefined) out.aura = aura;
    if (tilak !== undefined) out.tilak = tilak;
    if (crown !== undefined) out.crown = crown;
    if (float !== undefined) out.float = float;
    if (cape !== undefined) out.cape = cape;
    if (hold !== undefined) out.hold = hold;
    if (items !== undefined) out.items = items;
    if (color !== undefined) out.color = color;
    return out;
  };

  if (declared.length > 0) {
    return declared.slice(0, 3).map((slot, idx) =>
      attachCastAndTraits(
        {
          id: slot.id,
          role: slot.role,
          emotion:
            slot.emotion ?? (actingMode === 'auto' ? inferred.emotion : 'neutral'),
          action:
            slot.action ??
            (actingMode === 'auto' ? (idx === 0 ? inferred.action : 'idle') : 'idle'),
          speechBubble: slot.speechBubble ?? null,
        },
        slot,
      ),
    );
  }

  if (actingMode === 'script_only') {
    return [];
  }

  // Auto mode without explicit characters: spawn hero (plus partner for hug)
  if (inferred.action === 'hug') {
    return [
      attachCastAndTraits({ id: 'hero', emotion: 'happy', action: 'hug' }),
      attachCastAndTraits({ id: 'partner', emotion: 'happy', action: 'hug' }),
    ];
  }

  return [
    attachCastAndTraits({
      id: 'hero',
      emotion: inferred.emotion,
      action: inferred.action,
    }),
  ];
}

/**
 * Pure Canvas 2D animated character stage renderer (zero DOM).
 */
export function drawProceduralCharacters(
  ctx: ProceduralCanvas2DContext,
  opts: DrawCharactersOptions,
): void {
  const {
    width,
    height,
    scale,
    scene,
    prevScene,
    style,
    theme,
    timeSec,
    localTimeSec,
    isSpeaking,
    actingMode,
    characterSeed,
    cast,
    voiceEnvelope = null,
    groundY: groundYOverride,
  } = opts;

  const characters = resolveSceneCharacters(scene, actingMode, cast);
  if (characters.length === 0) {
    return;
  }

  const localSec = localTimeSec ?? Math.max(0, timeSec - scene.startSec);
  const carry = poseCarryFraction(prevScene, scene.transition, localSec);
  const prevCharacters =
    carry > 0 && prevScene
      ? resolveSceneCharacters(prevScene, actingMode, cast)
      : [];

  const mouth = evalMouthShape(timeSec, scene.words, voiceEnvelope);
  const stickmanScaleBoost = style === 'stick_figure' ? 1.28 : 1;
  const charScale =
    scale * (characters.length > 1 ? 0.92 : 1.05) * stickmanScaleBoost;
  const groundY =
    groundYOverride ??
    resolveGroundY(
      height,
      scene.setting ?? inferSceneSetting(scene.visualPrompt, scene.narration),
      style,
    );
  const spread =
    width *
    (characters.length === 2
      ? style === 'stick_figure'
        ? 0.24
        : 0.2
      : 0.25);

  const inkProgress =
    style === 'whiteboard_sketch'
      ? Math.max(
          0.12,
          Math.min(
            1,
            (localTimeSec ?? WHITEBOARD_INK_REVEAL_SEC) / WHITEBOARD_INK_REVEAL_SEC,
          ),
        )
      : 1;

  characters.forEach((char, idx) => {
    const traits = buildCharacterTraits(characterSeed, char.id);
    const xOffset =
      characters.length === 1
        ? 0
        : (idx - (characters.length - 1) / 2) * spread;
    const cx = width / 2 + xOffset;
    const facingDir: 1 | -1 = idx === 1 ? -1 : 1;
    const gazeXNorm =
      characters.length > 1 ? (idx === 0 ? 0.85 : -0.85) : facingDir * 0.45;
    const charSeed = characterSeed * 131 + idx * 17 + scene.id * 31;

    const effectiveBubble =
      char.speechBubble ?? (idx === 1 ? scene.bubble2 ?? null : null);

    const characterSpeaks = char.speechBubble
      ? true
      : scene.bubble2
        ? idx === 1
        : idx === 0;
    const speaksNow = characterSpeaks && isSpeaking && mouth.isSpeaking;

    const motion = buildCharacterMotion({
      char,
      scene,
      timeSec,
      localTimeSec: localSec,
      slotIndex: idx,
      facingDir,
      charScale,
    });

    const prevChar =
      carry > 0 ? findCarryoverCharacter(prevCharacters, char, idx) : null;
    const carryover =
      prevChar && prevScene
        ? {
            scene: prevScene,
            char: prevChar,
            motion: buildCharacterMotion({
              char: prevChar,
              scene: prevScene,
              timeSec,
              localTimeSec:
                Math.max(0.1, prevScene.endSec - prevScene.startSec) + localSec,
              slotIndex: idx,
              facingDir,
              charScale,
            }),
          }
        : null;

    /**
     * A new scene starts with the body already where the last one left it, so a
     * cut lands mid-stride instead of on a cold standing pose.
     */
    const solveWithCarry = (base: MotionPlanInput): SolvedPose =>
      carryover && carry > 0
        ? evalCrossScenePose(carryoverInput(base, carryover), base, carry)
        : evalCharacterPose(base);

    const face = solveFace({
      emotion: char.emotion,
      action: char.action,
      timeSec,
      slotIndex: idx,
      seed: charSeed,
      gazeXNorm,
      weights: evalMouthVisemeWeights(timeSec, scene.words),
      openness: mouth.openness,
      isSpeaking: speaksNow,
    });

    if (style === 'stick_figure') {
      const roleText = `${char.id} ${char.role ?? ''}`;
      const isVillain =
        /\b(villain|enemy|demon|devil|monster|nemesis|evil)\b/i.test(roleText);
      const isHero =
        !isVillain &&
        (/\b(hero|champion|king|queen|legend|savior)\b/i.test(roleText) ||
          char.id === 'hero');
      const glowColor = isVillain ? '#22d3ee' : isHero ? '#fbbf24' : null;
      const ink = theme === 'clean_light' ? '#111827' : '#f8fafc';
      const accent =
        theme === 'clean_light' ? '#b45309' : glowColor ?? traits.accentColor;

      let accessory: StickmanAccessory = char.stickmanAccessory ?? 'none';
      if (accessory === 'none' && char.crown) accessory = 'crown';
      if (accessory === 'none' && char.cape) accessory = 'cape';

      const sceneDurationSec = Math.max(0.1, scene.endSec - scene.startSec);
      const cycle = timeSec + idx * 1.7;

      const planInput: MotionPlanInput = {
        action: char.action,
        timeSec,
        localTimeSec: localSec,
        sceneDurationSec,
        cycle,
        isSpeaking: speaksNow,
        facingDir,
        rig: STICK_RIG,
        overlay: motion,
        floats: char.float === true,
        unit: charScale,
        stageCenterX: cx / charScale,
        travelBudget: locomotionBudget(cx, width, charScale),
      };
      const pose = solveWithCarry(planInput);
      const secondary = evalCharacterSecondary(planInput);

      const drawn = drawInkCharacter({
        ctx,
        pose,
        rig: STICK_RIG,
        unit: charScale,
        groundY,
        theme,
        ink,
        accent,
        glowColor,
        emotion: char.emotion,
        action: char.action,
        accessory,
        timeSec,
        cycle,
        slotIndex: idx,
        seed: charSeed,
        facingDir,
        face,
        secondary,
        squash: motion.squash,
        tumbleRad: motion.tumbleRad,
      });

      if (effectiveBubble) {
        // Alternate bubbles sit higher so paired characters' tails don't collide.
        const bubbleStagger = idx % 2 === 1 ? 54 * charScale : 0;
        drawSpeechBubble(
          ctx,
          effectiveBubble,
          drawn.headX,
          drawn.headTopY - 18 * charScale - bubbleStagger,
          charScale,
          'stick_figure',
          charSeed,
        );
      }
      return;
    }

    if (style === 'whiteboard_sketch' || style === 'chalkboard') {
      const roughPlanInput: MotionPlanInput = {
        action: char.action,
        timeSec,
        localTimeSec: localSec,
        sceneDurationSec: Math.max(0.1, scene.endSec - scene.startSec),
        cycle: timeSec + idx * 1.7,
        isSpeaking: speaksNow,
        facingDir,
        rig: ROUGH_RIG,
        overlay: motion,
        floats: char.float === true,
        unit: charScale,
        stageCenterX: cx / charScale,
        travelBudget: locomotionBudget(cx, width, charScale),
      };
      const roughPose = solveWithCarry(roughPlanInput);
      const secondary = evalCharacterSecondary(roughPlanInput);

      const drawn = drawRoughCharacter({
        ctx,
        pose: roughPose,
        rig: ROUGH_RIG,
        unit: charScale,
        groundY,
        char,
        traits,
        style,
        timeSec,
        seed: charSeed,
        inkProgress,
        facingDir,
        face,
        secondary,
        squash: motion.squash,
        tumbleRad: motion.tumbleRad,
      });

      if (effectiveBubble) {
        const bubbleStagger = idx % 2 === 1 ? 54 * charScale : 0;
        drawSpeechBubble(
          ctx,
          effectiveBubble,
          drawn.headX,
          drawn.headTopY - 18 * charScale - bubbleStagger,
          charScale,
          style,
          charSeed,
        );
      }
      return;
    }

    const flatCycle = timeSec + idx * 1.7;
    const squashActions =
      char.action === 'celebrate' ||
      char.action === 'fight' ||
      char.action === 'punch' ||
      char.action === 'kick' ||
      char.action === 'shock' ||
      char.action === 'fall';
    const beatClockSec = motion.hitStopLocalTimeSec ?? localSec;
    const actionBeat = (Math.max(0, beatClockSec) % 0.9) / 0.9;
    const beatSquash = squashActions
      ? evalSquashStretch(actionBeat, char.action === 'celebrate' ? 0.3 : 0.2)
      : { scaleX: 1, scaleY: 1 };

    const flatPlanInput: MotionPlanInput = {
      action: char.action,
      timeSec,
      localTimeSec: localSec,
      sceneDurationSec: Math.max(0.1, scene.endSec - scene.startSec),
      cycle: flatCycle,
      isSpeaking: speaksNow,
      facingDir,
      rig: FLAT_RIG,
      overlay: motion,
      floats: char.float === true,
      unit: charScale,
      stageCenterX: cx / charScale,
      travelBudget: locomotionBudget(cx, width, charScale),
    };
    const flatPose = solveWithCarry(flatPlanInput);
    const secondary = evalCharacterSecondary(flatPlanInput);

    const drawn = drawFlatCharacter({
      ctx,
      pose: flatPose,
      rig: FLAT_RIG,
      unit: charScale,
      groundY,
      char,
      traits,
      style,
      timeSec,
      slotIndex: idx,
      facingDir,
      face,
      secondary,
      squash: {
        scaleX: beatSquash.scaleX * motion.squash.scaleX,
        scaleY: beatSquash.scaleY * motion.squash.scaleY,
      },
      tumbleRad: motion.tumbleRad,
      entryScale:
        0.9 + evalDampedSpring(Math.max(0.05, localSec + 0.35), 240, 17) * 0.1,
    });

    if (effectiveBubble) {
      const bubbleStagger = idx % 2 === 1 ? 54 * charScale : 0;
      drawSpeechBubble(
        ctx,
        effectiveBubble,
        drawn.headX,
        drawn.headTopY - 18 * charScale - bubbleStagger,
        charScale,
        style,
        charSeed,
      );
    } else if (idx === 0 && characters.length === 1 && scene.bubble2) {
      drawSpeechBubble(
        ctx,
        scene.bubble2,
        Math.min(width * 0.78, cx + 150 * charScale),
        groundY - 235 * charScale,
        charScale * 0.92,
        style,
        charSeed + 7,
      );
    }
  });
}
