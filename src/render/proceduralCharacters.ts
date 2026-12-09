import type {
  CastMember,
  CharacterAction,
  CharacterEmotion,
  CharacterSlot,
  StickmanAccessory,
  Theme,
  VisualStyle,
} from '../types/script';
import { resolveStickmanAccessory } from '../types/script';
import type { SyncedScene } from '../types/timeline';
import { resolveBeatTime, resolveWordAnchoredTime } from './beatTiming';
import { getStyleSpeechBubbleFont } from './fonts';
import { evalMouthShape, type MouthEnvelope } from './lipSync';
import {
  evalAnticipation,
  evalBallisticArc,
  evalDampedSpring,
  evalFollowThrough,
  evalFootPlant,
  evalHitStop,
  evalMomentumLean,
  evalSquashStretch,
  evalTumble,
  type FootPlantState,
  type VisemeId,
} from './motionPhysics';
import type { ProceduralCanvas2DContext } from './proceduralWorld';
import { WHITEBOARD_INK_REVEAL_SEC } from './proceduralWorld';
import { createRoughGenerator, drawRoughDrawable } from './roughCanvas';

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

interface StickPoint {
  x: number;
  y: number;
}

export interface DrawCharactersOptions {
  width: number;
  height: number;
  scale: number;
  scene: SyncedScene;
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
  secondaryLagRad: number;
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

  const beatElapsed = localTimeSec - beatLocalSec;
  const primary = beatElapsed > 0 ? evalDampedSpring(beatElapsed, 130, 9) : 0;
  const delayed = evalFollowThrough(localTimeSec, beatLocalSec, 0.09, 130, 9);
  const drag = primary - delayed;
  const usesFollowThrough =
    isImpact || action === 'fall' || action === 'celebrate';
  const secondaryLagRad = usesFollowThrough ? -facingDir * 0.2 * drag : 0;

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
    secondaryLagRad,
    elevationPx: Math.max(0, -liftPx),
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

function drawDeityAndSpeciesOverlays(
  ctx: ProceduralCanvas2DContext,
  char: ResolvedCharacter,
  charScale: number,
  headRadius: number,
  headY: number,
  torsoTopY: number,
  timeSec: number,
  style: VisualStyle,
): void {
  // 1. Divine Aura & Spinning Golden Halo (Mythology / Cast attributes)
  if (char.aura) {
    const auraRad = 155 * charScale * (1 + Math.sin(timeSec * 3.5) * 0.05);
    const auraGrad = ctx.createRadialGradient(
      0,
      headY + 40 * charScale,
      headRadius * 0.4,
      0,
      headY + 40 * charScale,
      auraRad,
    );
    auraGrad.addColorStop(0, 'rgba(251, 191, 36, 0.38)');
    auraGrad.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.save();
    ctx.fillStyle = auraGrad;
    ctx.beginPath();
    ctx.arc(0, headY + 40 * charScale, auraRad, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  if (char.halo || style === 'mythology') {
    const haloR = headRadius * 1.48;
    ctx.save();
    ctx.translate(0, headY);
    ctx.rotate(timeSec * 0.45);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 3 * charScale;
    ctx.shadowColor = '#fbbf24';
    ctx.shadowBlur = 12 * charScale;
    ctx.beginPath();
    ctx.arc(0, 0, haloR, 0, Math.PI * 2);
    ctx.stroke();
    for (let s = 0; s < 8; s += 1) {
      const a = (s * Math.PI) / 4;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (haloR - 6 * charScale), Math.sin(a) * (haloR - 6 * charScale));
      ctx.lineTo(Math.cos(a) * (haloR + 8 * charScale), Math.sin(a) * (haloR + 8 * charScale));
      ctx.stroke();
    }
    ctx.restore();
  }

  // 2. Multi-Arm Deity Silhouette Arms (4 / 6 / 8 arms)
  const extraArmPairs =
    char.arms && char.arms > 2 ? Math.min(3, Math.floor((char.arms - 2) / 2)) : 0;
  for (let p = 0; p < extraArmPairs; p += 1) {
    const angle = 0.45 + p * 0.36 + Math.sin(timeSec * 2.5 + p) * 0.05;
    const armLen = (82 - p * 8) * charScale;
    const shY = torsoTopY + (22 + p * 12) * charScale;
    [-1, 1].forEach((side) => {
      const ex = side * Math.cos(angle) * armLen;
      const ey = shY - Math.sin(angle) * armLen;
      ctx.save();
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 10 * charScale;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(side * 24 * charScale, shY);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      // Glowing sacred emblem orb in hand
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(ex, ey, 8 * charScale, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
  }

  // 3. Animal Species Ears / Wings / Lion Mane
  const sp = char.species?.toLowerCase() ?? '';
  if (sp === 'wolf' || sp === 'fox' || sp === 'cat') {
    const earColor = sp === 'fox' ? '#ea580c' : '#52525b';
    [-1, 1].forEach((side) => {
      ctx.fillStyle = earColor;
      ctx.beginPath();
      ctx.moveTo(side * 12 * charScale, headY - headRadius * 0.85);
      ctx.lineTo(side * 34 * charScale, headY - headRadius * 1.48);
      ctx.lineTo(side * 38 * charScale, headY - headRadius * 0.55);
      ctx.closePath();
      ctx.fill();
    });
  } else if (sp === 'owl' || sp === 'crow' || sp === 'bird') {
    const wingColor = sp === 'crow' ? '#18181b' : '#78350f';
    const flap = Math.sin(timeSec * 8) * 14 * charScale;
    [-1, 1].forEach((side) => {
      ctx.fillStyle = wingColor;
      ctx.beginPath();
      ctx.moveTo(side * 28 * charScale, torsoTopY + 12 * charScale);
      ctx.lineTo(side * 96 * charScale, torsoTopY - 10 * charScale + flap);
      ctx.lineTo(side * 72 * charScale, torsoTopY + 62 * charScale);
      ctx.closePath();
      ctx.fill();
    });
  } else if (sp === 'lion') {
    ctx.fillStyle = '#b45309';
    ctx.beginPath();
    ctx.arc(0, headY, headRadius * 1.32, 0, Math.PI * 2);
    ctx.fill();
  }

  // 4. Sacred Mukut Crown & Forehead Tilak
  if (char.crown || style === 'mythology') {
    const crownBaseY = headY - headRadius * 0.84;
    ctx.save();
    ctx.fillStyle = '#f59e0b';
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2.5 * charScale;
    ctx.beginPath();
    ctx.moveTo(-26 * charScale, crownBaseY);
    ctx.lineTo(-22 * charScale, crownBaseY - 26 * charScale);
    ctx.lineTo(-8 * charScale, crownBaseY - 12 * charScale);
    ctx.lineTo(0, crownBaseY - 38 * charScale);
    ctx.lineTo(8 * charScale, crownBaseY - 12 * charScale);
    ctx.lineTo(22 * charScale, crownBaseY - 26 * charScale);
    ctx.lineTo(26 * charScale, crownBaseY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  if (char.tilak) {
    ctx.save();
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(-2.5 * charScale, headY - 22 * charScale, 5 * charScale, 14 * charScale);
    ctx.restore();
  }
}

function drawContactShadow(
  ctx: ProceduralCanvas2DContext,
  centerX: number,
  footY: number,
  charScale: number,
  elevationPx: number,
): void {
  const heightNorm = Math.max(0, elevationPx) / Math.max(1, 200 * charScale);
  const shadowScale = Math.max(0.42, 1 - heightNorm * 0.55);
  const alpha = 0.34 * shadowScale;
  ctx.save();
  ctx.fillStyle = `rgba(0, 0, 0, ${alpha.toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(
    centerX,
    footY,
    46 * charScale * shadowScale,
    11 * charScale * shadowScale,
    0,
    0,
    Math.PI * 2,
  );
  ctx.fill();
  ctx.restore();
}

function drawHeldItem(
  ctx: ProceduralCanvas2DContext,
  itemRaw: string,
  handX: number,
  handY: number,
  lagRad: number,
  charScale: number,
  facingDir: 1 | -1,
): void {
  const item = itemRaw.trim().toLowerCase();
  if (!item) return;

  ctx.save();
  ctx.translate(handX, handY);
  ctx.rotate(lagRad + facingDir * 0.15);

  if (item.includes('torch') || item.includes('lantern') || item.includes('candle')) {
    ctx.fillStyle = '#78350f';
    ctx.fillRect(-3 * charScale, -26 * charScale, 6 * charScale, 32 * charScale);
    ctx.fillStyle = '#fb923c';
    ctx.shadowColor = '#fbbf24';
    ctx.shadowBlur = 16 * charScale;
    ctx.beginPath();
    ctx.arc(0, -30 * charScale, 9 * charScale, 0, Math.PI * 2);
    ctx.fill();
  } else if (item.includes('phone')) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-8 * charScale, -22 * charScale, 16 * charScale, 26 * charScale);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(-6 * charScale, -19 * charScale, 12 * charScale, 19 * charScale);
  } else if (item.includes('sword') || item.includes('blade') || item.includes('trishul') || item.includes('staff') || item.includes('bow')) {
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 4.5 * charScale;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 8 * charScale);
    ctx.lineTo(0, -52 * charScale);
    ctx.stroke();
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(-9 * charScale, -6 * charScale, 18 * charScale, 5 * charScale);
  } else if (item.includes('scroll') || item.includes('book') || item.includes('note')) {
    ctx.fillStyle = '#fef3c7';
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 2 * charScale;
    ctx.fillRect(-13 * charScale, -18 * charScale, 26 * charScale, 20 * charScale);
    ctx.strokeRect(-13 * charScale, -18 * charScale, 26 * charScale, 20 * charScale);
  } else {
    // Glowing orb / coin / prop
    ctx.fillStyle = '#fbbf24';
    ctx.shadowColor = '#f59e0b';
    ctx.shadowBlur = 12 * charScale;
    ctx.beginPath();
    ctx.arc(0, -10 * charScale, 11 * charScale, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawMouthByViseme(
  ctx: ProceduralCanvas2DContext,
  viseme: VisemeId | null,
  emotion: CharacterEmotion,
  mouthY: number,
  charScale: number,
  isSpeaking: boolean,
  timeSec: number,
  strokeColor = '#09090b',
  openness = 1,
): void {
  ctx.save();
  ctx.strokeStyle = strokeColor;
  ctx.fillStyle = '#7f1d1d';
  ctx.lineWidth = 3 * charScale;

  if (isSpeaking) {
    const v = viseme ?? (Math.sin(timeSec * 22) > 0 ? 'wide_a' : 'closed_mbp');
    const openScale = 0.35 + 0.65 * clamp01(openness);
    if (v === 'closed_mbp') {
      ctx.beginPath();
      ctx.moveTo(-10 * charScale, mouthY);
      ctx.lineTo(10 * charScale, mouthY);
      ctx.stroke();
    } else if (v === 'round_ou') {
      ctx.beginPath();
      ctx.ellipse(0, mouthY + 1 * charScale, 6.5 * charScale, 8 * charScale * openScale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (v === 'wide_a') {
      ctx.beginPath();
      ctx.ellipse(0, mouthY + 1 * charScale, 10.5 * charScale, 10 * charScale * openScale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (v === 'spread_ei') {
      ctx.beginPath();
      ctx.ellipse(0, mouthY, 12.5 * charScale, 5.5 * charScale * openScale, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.stroke();
    } else if (v === 'dental_fv') {
      // Upper teeth resting on the lower lip
      ctx.beginPath();
      ctx.ellipse(0, mouthY, 10 * charScale, 4.5 * charScale * openScale, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-10 * charScale, mouthY - 1.2 * charScale * openScale);
      ctx.lineTo(10 * charScale, mouthY - 1.2 * charScale * openScale);
      ctx.stroke();
    } else if (v === 'alveolar_tdnl') {
      // Slightly open mouth with the tongue tip visible
      ctx.beginPath();
      ctx.ellipse(0, mouthY + 1 * charScale, 8.5 * charScale, 6.5 * charScale * openScale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(0, mouthY + (1 + 3 * openScale) * charScale, 5 * charScale, 2.6 * charScale * openScale, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#f472b6';
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(-9 * charScale, mouthY);
      ctx.quadraticCurveTo(0, mouthY + 4 * charScale * openScale, 9 * charScale, mouthY);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (emotion === 'surprised' || emotion === 'scared') {
    ctx.beginPath();
    ctx.ellipse(0, mouthY + 2 * charScale, 7 * charScale, 9 * charScale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (emotion === 'happy') {
    ctx.beginPath();
    ctx.arc(0, mouthY - 3 * charScale, 12 * charScale, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
  } else if (emotion === 'sad' || emotion === 'angry') {
    ctx.beginPath();
    ctx.arc(0, mouthY + 9 * charScale, 11 * charScale, 1.15 * Math.PI, 1.85 * Math.PI);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(-10 * charScale, mouthY);
    ctx.lineTo(10 * charScale, mouthY);
    ctx.stroke();
  }
  ctx.restore();
}

function drawCharacterSingle(
  ctx: ProceduralCanvas2DContext,
  char: ResolvedCharacter,
  traits: CharacterTraits,
  centerX: number,
  baseY: number,
  charScale: number,
  style: VisualStyle,
  timeSec: number,
  localTimeSec: number,
  isSpeaking: boolean,
  viseme: VisemeId | null,
  facingDir: 1 | -1,
  gazeXNorm: number,
  slotIndex: number,
  motion?: CharacterMotionState,
  openness = 1,
): void {
  const outlineW = style === 'comic' ? 5 * charScale : 2.5 * charScale;
  const outlineColor = '#09090b';
  const footGroundY = baseY + 62 * charScale;

  // Motion rhythms & action physics
  const isRunning = char.action === 'run';
  const isWalking = char.action === 'walk';
  const isDancing = char.action === 'dance';
  const isJumping = char.action === 'celebrate';
  const isCelebrating = char.action === 'celebrate';
  const isFightAction =
    char.action === 'fight' || char.action === 'punch' || char.action === 'kick';
  const isSquashAction =
    isJumping ||
    isFightAction ||
    char.action === 'shock' ||
    isCelebrating ||
    char.action === 'fall';

  const beatClockSec = motion?.hitStopLocalTimeSec ?? localTimeSec;
  const actionBeatProgress = (Math.max(0, beatClockSec) % 0.9) / 0.9;
  const baseSquash = isSquashAction
    ? evalSquashStretch(actionBeatProgress, isJumping ? 0.3 : 0.2)
    : { scaleX: 1, scaleY: 1 };
  const squash = motion
    ? {
        scaleX: baseSquash.scaleX * motion.squash.scaleX,
        scaleY: baseSquash.scaleY * motion.squash.scaleY,
      }
    : baseSquash;

  const bobAmp = isRunning ? 10 : isWalking ? 6 : isDancing ? 9 : isCelebrating ? 8 : 2.5;
  const bobSpeed = isRunning ? 12 : isWalking ? 7 : isDancing ? 9 : isCelebrating ? 8 : 3.0;
  const bobY = Math.sin(timeSec * bobSpeed + slotIndex) * bobAmp * charScale;
  const jumpArc = isJumping
    ? -Math.max(0, Math.sin(clamp01((actionBeatProgress - 0.18) / 0.65) * Math.PI)) * 68 * charScale
    : 0;
  const floatOffsetY = char.float
    ? -28 * charScale - Math.sin(timeSec * 2.6 + slotIndex) * 10 * charScale
    : 0;
  const totalVerticalShift = bobY + jumpArc + floatOffsetY + (motion?.liftPx ?? 0);
  const elevationPx = Math.max(0, -totalVerticalShift);

  // Proportional contact shadow under feet
  drawContactShadow(ctx, centerX, footGroundY, charScale, elevationPx);

  const springEnter = evalDampedSpring(Math.max(0.05, localTimeSec + 0.35), 240, 17);
  const leanRad =
    (isRunning
      ? 0.16 * facingDir
      : isWalking
        ? 0.06 * facingDir
        : isDancing
          ? Math.sin(timeSec * 6) * 0.09
          : isFightAction
            ? 0.2 * facingDir
            : char.action === 'think'
              ? -0.05
              : 0) +
    (motion?.leanRad ?? 0) +
    (motion?.tumbleRad ?? 0);

  ctx.save();
  // Pelvis / foot ground pivot so squash-and-stretch stays planted cleanly
  ctx.translate(centerX, footGroundY);
  ctx.scale(squash.scaleX * (0.9 + springEnter * 0.1), squash.scaleY * (0.9 + springEnter * 0.1));
  ctx.translate(0, -62 * charScale + totalVerticalShift);
  ctx.rotate(leanRad);

  if (style === 'paper_cutout') {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
    ctx.shadowBlur = 20 * charScale;
    ctx.shadowOffsetY = 10 * charScale;
  } else if (style === 'glow_sketch') {
    ctx.shadowColor = '#fbbf24';
    ctx.shadowBlur = 18 * charScale;
  }

  const headRadius = 46 * charScale;
  const torsoW = 74 * charScale;
  const torsoH = 98 * charScale;
  const breathY = Math.sin(timeSec * 2.8 + slotIndex) * 2.5 * charScale;
  const headY = -torsoH - headRadius * 0.85 + breathY;
  const heldItemName = char.hold ?? char.items?.[0];

  drawDeityAndSpeciesOverlays(
    ctx,
    char,
    charScale,
    headRadius,
    headY,
    -torsoH + breathY,
    timeSec,
    style,
  );

  // Pixel art blocky silhouette override when in pixel_art style
  if (style === 'pixel_art') {
    const px = Math.max(4, Math.round(7 * charScale));
    const snap = (v: number) => Math.round(v / px) * px;
    ctx.fillStyle = char.color ?? traits.outfitColor;
    ctx.fillRect(snap(-torsoW * 0.45), snap(-torsoH + breathY), snap(torsoW * 0.9), snap(torsoH));
    const stride = isRunning ? 12 : isWalking ? 7 : 0;
    const legOff = stride > 0 ? Math.round(Math.sin(timeSec * stride) * 3) * px : 0;
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(snap(-24 * charScale), snap(-4 + legOff * 0.4), px * 3, snap(54 * charScale));
    ctx.fillRect(snap(6 * charScale), snap(-4 - legOff * 0.4), px * 3, snap(54 * charScale));
    ctx.fillStyle = traits.skinTone;
    ctx.fillRect(snap(-headRadius * 0.85), snap(headY - headRadius * 0.85), snap(headRadius * 1.7), snap(headRadius * 1.7));
    ctx.fillStyle = '#09090b';
    ctx.fillRect(snap(-20 * charScale + gazeXNorm * 4), snap(headY - 8 * charScale), px * 1.5, px * 1.5);
    ctx.fillRect(snap(10 * charScale + gazeXNorm * 4), snap(headY - 8 * charScale), px * 1.5, px * 1.5);
    ctx.restore();
    return;
  }

  // Secondary trailing cape / flowing shawl behind torso
  if (char.cape || style === 'mythology') {
    const capeSway =
      Math.sin(timeSec * bobSpeed - 0.55) * 14 * charScale -
      facingDir * 18 * charScale +
      (motion?.secondaryLagRad ?? 0) * 40 * charScale;
    ctx.save();
    ctx.fillStyle = char.color ?? traits.accentColor;
    ctx.beginPath();
    ctx.moveTo(-torsoW * 0.35, -torsoH + 8 * charScale + breathY);
    ctx.lineTo(torsoW * 0.35, -torsoH + 8 * charScale + breathY);
    ctx.lineTo(torsoW * 0.58 + capeSway, 16 * charScale);
    ctx.lineTo(-torsoW * 0.58 + capeSway, 16 * charScale);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // 1. Hierarchical Legs from pelvis
  const gaitSpeed = isRunning ? 12 : isWalking ? 7 : 0;
  const gaitAmp = isRunning ? 26 : isWalking ? 15 : 0;
  const legSwing = gaitSpeed > 0 ? Math.sin(timeSec * gaitSpeed + slotIndex) * gaitAmp * charScale : 0;
  const kneeBend = isJumping ? 18 * charScale : 0;
  ctx.strokeStyle = style === 'horror' ? '#18181b' : '#0f172a';
  ctx.lineCap = 'round';
  ctx.lineWidth = 18 * charScale;

  ctx.beginPath();
  ctx.moveTo(-16 * charScale, -6 * charScale);
  ctx.lineTo(-20 * charScale - legSwing, 62 * charScale - kneeBend);
  ctx.moveTo(16 * charScale, -6 * charScale);
  ctx.lineTo(20 * charScale + legSwing, 62 * charScale - kneeBend * 0.6);
  ctx.stroke();

  // 2. Torso / Outfit with breathing phase
  ctx.save();
  ctx.translate(0, breathY);
  ctx.fillStyle = style === 'horror' ? '#27272a' : (char.color ?? traits.outfitColor);
  ctx.beginPath();
  ctx.roundRect(-torsoW / 2, -torsoH, torsoW, torsoH, 24 * charScale);
  ctx.fill();
  if (style === 'comic' || style === 'paper_cutout') {
    ctx.lineWidth = outlineW;
    ctx.strokeStyle = outlineColor;
    ctx.stroke();
  }

  // Accessory: tie or scarf (with subtle secondary trail)
  if (traits.accessory === 'tie') {
    const tieLag = Math.sin(timeSec * bobSpeed - 0.5) * 4 * charScale;
    ctx.fillStyle = traits.accentColor;
    ctx.beginPath();
    ctx.moveTo(0, -torsoH + 6 * charScale);
    ctx.lineTo(9 * charScale + tieLag * 0.5, -torsoH + 52 * charScale);
    ctx.lineTo(tieLag, -torsoH + 66 * charScale);
    ctx.lineTo(-9 * charScale + tieLag * 0.5, -torsoH + 52 * charScale);
    ctx.closePath();
    ctx.fill();
  } else if (traits.accessory === 'scarf') {
    ctx.fillStyle = traits.accentColor;
    ctx.fillRect(-torsoW * 0.44, -torsoH - 4 * charScale, torsoW * 0.88, 18 * charScale);
  }

  // 3. Hierarchical 2-bone Arms (`shoulder -> elbow -> hand -> heldItem`) lagging breath phase
  const shoulderY = -torsoH + 18 * charScale;
  const armLag = Math.sin(timeSec * bobSpeed - 0.45 + slotIndex) * 8 * charScale;
  const talkWave = isSpeaking ? Math.sin(timeSec * 9 - 0.35) * 14 * charScale : 0;

  let leftHand = { x: -torsoW * 0.64, y: shoulderY + 44 * charScale - talkWave * 0.6 + armLag * 0.3 };
  let rightHand = { x: torsoW * 0.64, y: shoulderY + 42 * charScale + talkWave - armLag * 0.3 };

  if (char.action === 'celebrate' || isJumping) {
    const cheer = Math.sin(timeSec * 10 - 0.3) * 10 * charScale;
    leftHand = { x: -torsoW * 0.84, y: shoulderY - 62 * charScale + cheer };
    rightHand = { x: torsoW * 0.84, y: shoulderY - 62 * charScale - cheer };
  } else if (char.action === 'point' || isFightAction) {
    leftHand = { x: -torsoW * 0.62, y: shoulderY + 46 * charScale };
    rightHand = {
      x: torsoW * (isFightAction ? 1.32 : 1.15) * facingDir,
      y: shoulderY - (isFightAction ? 24 : 12) * charScale,
    };
  } else if (char.action === 'think') {
    leftHand = { x: -torsoW * 0.56, y: shoulderY + 48 * charScale };
    rightHand = { x: 14 * charScale, y: -torsoH - 12 * charScale };
  } else if (char.action === 'shrug') {
    leftHand = { x: -torsoW * 0.92, y: shoulderY - 8 * charScale };
    rightHand = { x: torsoW * 0.92, y: shoulderY - 8 * charScale };
  } else if (char.action === 'facepalm') {
    leftHand = { x: -torsoW * 0.58, y: shoulderY + 48 * charScale };
    rightHand = { x: 12 * charScale, y: -torsoH - 26 * charScale };
  } else if (char.action === 'cry') {
    leftHand = { x: -22 * charScale, y: -torsoH - 22 * charScale };
    rightHand = { x: 22 * charScale, y: -torsoH - 22 * charScale };
  } else if (char.action === 'hug') {
    leftHand = { x: 36 * charScale * facingDir, y: shoulderY + 14 * charScale };
    rightHand = { x: 44 * charScale * facingDir, y: shoulderY + 26 * charScale };
  } else if (isDancing) {
    const groov = Math.sin(timeSec * 9) * 26 * charScale;
    leftHand = { x: -torsoW * 0.82, y: shoulderY - groov };
    rightHand = { x: torsoW * 0.82, y: shoulderY + groov };
  } else if (gaitSpeed > 0) {
    const armSwing = Math.sin(timeSec * gaitSpeed - 0.3) * (isRunning ? 32 : 18) * charScale;
    leftHand = { x: -torsoW * 0.68 + armSwing, y: shoulderY + 34 * charScale };
    rightHand = { x: torsoW * 0.68 - armSwing, y: shoulderY + 34 * charScale };
  }

  ctx.strokeStyle = style === 'horror' ? '#3f3f46' : (char.color ?? traits.outfitColor);
  ctx.lineWidth = 15 * charScale;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const drawLimb2Bone = (sx: number, sy: number, hx: number, hy: number, bendDir: number) => {
    const mx = (sx + hx) * 0.5 + bendDir * 10 * charScale;
    const my = (sy + hy) * 0.5 + 8 * charScale;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(mx, my);
    ctx.lineTo(hx, hy);
    ctx.stroke();
  };

  drawLimb2Bone(-torsoW * 0.45, shoulderY, leftHand.x, leftHand.y, -1);
  drawLimb2Bone(torsoW * 0.45, shoulderY, rightHand.x, rightHand.y, 1);

  if (heldItemName) {
    const handLagAngle =
      Math.sin(timeSec * bobSpeed - 0.7) * 0.14 + (motion?.secondaryLagRad ?? 0);
    drawHeldItem(ctx, heldItemName, rightHand.x, rightHand.y, handLagAngle, charScale, facingDir);
  }
  ctx.restore();

  // 4. Hierarchical Neck -> Head with rhythmic speech nod + secondary hair/crown lag
  const headNodRad = isSpeaking
    ? Math.sin(timeSec * 7.5 + slotIndex) * 0.048
    : char.action === 'shock'
      ? -0.09
      : 0;
  const hairLagY = Math.sin(timeSec * bobSpeed - 0.65 + slotIndex) * 3.5 * charScale;

  ctx.save();
  ctx.translate(0, headY);
  ctx.rotate(headNodRad);

  ctx.fillStyle = style === 'horror' ? '#d4d4d8' : traits.skinTone;
  ctx.beginPath();
  ctx.arc(0, 0, headRadius, 0, Math.PI * 2);
  ctx.fill();
  if (style === 'comic' || style === 'paper_cutout') {
    ctx.lineWidth = outlineW;
    ctx.strokeStyle = outlineColor;
    ctx.stroke();
  }

  // 5. Hair / Hood with spring-delayed follow-through
  ctx.save();
  ctx.translate(0, hairLagY);
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.fillStyle = traits.hairColor;
  ctx.beginPath();
  if (traits.hairStyle === 'spiky') {
    ctx.arc(0, -6 * charScale, headRadius * 1.02, Math.PI, Math.PI * 2);
    ctx.lineTo(headRadius * 0.85, -headRadius * 1.18);
    ctx.lineTo(0, -headRadius * 1.38);
    ctx.lineTo(-headRadius * 0.72, -headRadius * 1.14);
    ctx.closePath();
  } else if (traits.hairStyle === 'bun') {
    ctx.arc(0, -4 * charScale, headRadius * 1.02, Math.PI, Math.PI * 2);
    ctx.arc(0, -headRadius * 1.18, headRadius * 0.42, 0, Math.PI * 2);
  } else if (traits.hairStyle === 'hoodie') {
    ctx.arc(0, 0, headRadius * 1.15, Math.PI * 0.85, Math.PI * 2.15);
  } else {
    ctx.arc(0, -6 * charScale, headRadius * 1.04, Math.PI * 0.95, Math.PI * 2.05);
  }
  ctx.fill();
  ctx.restore();

  // 6. Eyes with gaze tracking + automatic blink
  const blinkPhase = (timeSec + (slotIndex * 1.37 + char.id.length * 0.4)) % 3.4;
  const isBlinking = blinkPhase < 0.13;
  const eyeY = -4 * charScale;
  const eyeOffsetX = 16 * charScale;
  const pupilShiftX = gazeXNorm * 3.4 * charScale;

  if (isBlinking) {
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 3 * charScale;
    ctx.beginPath();
    ctx.moveTo(-eyeOffsetX - 6 * charScale, eyeY);
    ctx.lineTo(-eyeOffsetX + 6 * charScale, eyeY);
    ctx.moveTo(eyeOffsetX - 6 * charScale, eyeY);
    ctx.lineTo(eyeOffsetX + 6 * charScale, eyeY);
    ctx.stroke();
  } else {
    const eyeR =
      char.emotion === 'surprised' || char.emotion === 'scared'
        ? 6.5 * charScale
        : 5 * charScale;
    ctx.fillStyle = '#09090b';
    ctx.beginPath();
    ctx.arc(-eyeOffsetX + pupilShiftX, eyeY, eyeR, 0, Math.PI * 2);
    ctx.arc(eyeOffsetX + pupilShiftX, eyeY, eyeR, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-eyeOffsetX + pupilShiftX + 1.8 * charScale, eyeY - 1.8 * charScale, 1.8 * charScale, 0, Math.PI * 2);
    ctx.arc(eyeOffsetX + pupilShiftX + 1.8 * charScale, eyeY - 1.8 * charScale, 1.8 * charScale, 0, Math.PI * 2);
    ctx.fill();
  }

  // Eyebrows driven by emotion
  ctx.strokeStyle = traits.hairColor;
  ctx.lineWidth = 3.5 * charScale;
  ctx.beginPath();
  if (char.emotion === 'angry') {
    ctx.moveTo(-eyeOffsetX - 8 * charScale, eyeY - 14 * charScale);
    ctx.lineTo(-eyeOffsetX + 7 * charScale, eyeY - 8 * charScale);
    ctx.moveTo(eyeOffsetX + 8 * charScale, eyeY - 14 * charScale);
    ctx.lineTo(eyeOffsetX - 7 * charScale, eyeY - 8 * charScale);
  } else if (char.emotion === 'sad' || char.emotion === 'scared') {
    ctx.moveTo(-eyeOffsetX - 8 * charScale, eyeY - 9 * charScale);
    ctx.lineTo(-eyeOffsetX + 7 * charScale, eyeY - 14 * charScale);
    ctx.moveTo(eyeOffsetX + 8 * charScale, eyeY - 9 * charScale);
    ctx.lineTo(eyeOffsetX - 7 * charScale, eyeY - 14 * charScale);
  } else {
    const lift = char.emotion === 'surprised' ? -16 * charScale : -12 * charScale;
    ctx.moveTo(-eyeOffsetX - 7 * charScale, eyeY + lift);
    ctx.lineTo(-eyeOffsetX + 7 * charScale, eyeY + lift);
    ctx.moveTo(eyeOffsetX - 7 * charScale, eyeY + lift);
    ctx.lineTo(eyeOffsetX + 7 * charScale, eyeY + lift);
  }
  ctx.stroke();

  // Glasses / Headphones accessories
  if (traits.accessory === 'glasses') {
    ctx.strokeStyle = '#18181b';
    ctx.lineWidth = 2.6 * charScale;
    ctx.strokeRect(-eyeOffsetX - 10 * charScale, eyeY - 8 * charScale, 20 * charScale, 16 * charScale);
    ctx.strokeRect(eyeOffsetX - 10 * charScale, eyeY - 8 * charScale, 20 * charScale, 16 * charScale);
    ctx.beginPath();
    ctx.moveTo(-eyeOffsetX + 10 * charScale, eyeY);
    ctx.lineTo(eyeOffsetX - 10 * charScale, eyeY);
    ctx.stroke();
  } else if (traits.accessory === 'headphones') {
    ctx.strokeStyle = traits.accentColor;
    ctx.lineWidth = 5 * charScale;
    ctx.beginPath();
    ctx.arc(0, headY, headRadius * 1.08, Math.PI, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = traits.accentColor;
    ctx.fillRect(-headRadius * 1.15, headY - 10 * charScale, 10 * charScale, 24 * charScale);
    ctx.fillRect(headRadius * 0.95, headY - 10 * charScale, 10 * charScale, 24 * charScale);
  }

  // 7. Viseme speech-synced mouth (local to head origin)
  drawMouthByViseme(
    ctx,
    viseme,
    char.emotion,
    18 * charScale,
    charScale,
    isSpeaking,
    timeSec,
    '#09090b',
    openness,
  );

  // 8. Action particle cues (tears for cry, sparkles for celebrate)
  if (char.action === 'cry') {
    ctx.fillStyle = '#38bdf8';
    for (let t = 0; t < 2; t += 1) {
      const dropY = ((timeSec * 75 + t * 22) % 36) * charScale;
      const side = t === 0 ? -eyeOffsetX : eyeOffsetX;
      ctx.beginPath();
      ctx.arc(side, eyeY + 8 * charScale + dropY, 4 * charScale, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (char.action === 'celebrate') {
    ctx.fillStyle = traits.accentColor;
    for (let s = 0; s < 4; s += 1) {
      const angle = timeSec * 3 + (s * Math.PI) / 2;
      const sx = Math.cos(angle) * 75 * charScale;
      const sy = -40 * charScale + Math.sin(angle * 2) * 16 * charScale;
      ctx.beginPath();
      ctx.arc(sx, sy, 4.5 * charScale, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore(); // End head transform
  ctx.restore(); // End pelvis transform
}

function clamp01(val: number): number {
  return Math.min(1, Math.max(0, val));
}

function drawSpeechBubble(
  ctx: ProceduralCanvas2DContext,
  text: string,
  anchorX: number,
  anchorY: number,
  charScale: number,
  style: VisualStyle,
  seed: number,
): void {
  const clean = text.trim();
  if (!clean) return;

  ctx.save();
  const fontSize = Math.round(28 * charScale);
  ctx.font = getStyleSpeechBubbleFont(style, fontSize);
  const measuredW = ctx.measureText(clean).width;
  const padX = 24 * charScale;
  const boxW = Math.max(120 * charScale, Math.min(340 * charScale, measuredW + padX * 2));
  const boxH = fontSize + 28 * charScale;
  const boxX = anchorX - boxW / 2;
  const boxY = anchorY - boxH - 18 * charScale;

  if (style === 'whiteboard_sketch' || style === 'stick_figure' || style === 'comic') {
    const gen = createRoughGenerator(seed + clean.length * 13);
    const bubble = gen.rectangle(boxX, boxY, boxW, boxH, {
      fill: '#ffffff',
      fillStyle: 'solid',
      stroke: '#09090b',
      strokeWidth: (style === 'comic' ? 4 : 2.8) * charScale,
      roughness: style === 'comic' ? 0.8 : 1.3,
    });
    drawRoughDrawable(ctx, bubble, 1);
  } else {
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 3 * charScale;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, 16 * charScale);
    ctx.fill();
    ctx.stroke();
  }

  // Pointer tail
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#09090b';
  ctx.lineWidth = 2.8 * charScale;
  ctx.beginPath();
  ctx.moveTo(anchorX - 10 * charScale, boxY + boxH - 2 * charScale);
  ctx.lineTo(anchorX, anchorY - 2 * charScale);
  ctx.lineTo(anchorX + 12 * charScale, boxY + boxH - 2 * charScale);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#09090b';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(clean, anchorX, boxY + boxH / 2 + 1 * charScale, boxW - padX);
  ctx.restore();
}

function drawRoughStickFigure(
  ctx: ProceduralCanvas2DContext,
  char: ResolvedCharacter,
  traits: CharacterTraits,
  centerX: number,
  baseY: number,
  charScale: number,
  style: VisualStyle,
  timeSec: number,
  inkProgress: number,
  isSpeaking: boolean,
  viseme: VisemeId | null,
  facingDir: 1 | -1,
  slotIndex: number,
  seed: number,
  motion?: CharacterMotionState,
  openness = 1,
): void {
  const gen = createRoughGenerator(seed);
  const isChalk = style === 'chalkboard';
  const stroke = isChalk ? '#f8fafc' : '#0f172a';
  const sw = Math.max(2.5, 5 * charScale);
  const isRunning = char.action === 'run';
  const bobY = Math.sin(timeSec * (isRunning ? 12 : 4) + slotIndex) * (isRunning ? 9 : 3) * charScale;

  ctx.save();
  ctx.translate(centerX, baseY + bobY + (motion?.liftPx ?? 0));
  if (motion) {
    ctx.rotate(motion.leanRad + motion.tumbleRad);
  }

  const headR = 42 * charScale;
  const torsoTopY = -112 * charScale;
  const hipY = -12 * charScale;
  const headY = torsoTopY - headR * 0.95;

  // Head
  const head = gen.circle(0, headY, headR * 2, {
    stroke,
    strokeWidth: sw,
    fill: isChalk ? '#132a1e' : '#ffffff',
    fillStyle: 'solid',
    roughness: 1.3,
  });
  drawRoughDrawable(ctx, head, inkProgress);

  // Torso line
  const torso = gen.line(0, torsoTopY, 0, hipY, {
    stroke,
    strokeWidth: sw,
    roughness: 1.2,
  });
  drawRoughDrawable(ctx, torso, inkProgress);

  // Legs
  const legSwing = isRunning ? Math.sin(timeSec * 12) * 28 * charScale : 0;
  drawRoughDrawable(
    ctx,
    gen.line(0, hipY, -24 * charScale - legSwing, 62 * charScale, {
      stroke,
      strokeWidth: sw,
    }),
    inkProgress,
  );
  drawRoughDrawable(
    ctx,
    gen.line(0, hipY, 24 * charScale + legSwing, 62 * charScale, {
      stroke,
      strokeWidth: sw,
    }),
    inkProgress,
  );

  // Arms in expressive pose
  const shY = torsoTopY + 18 * charScale;
  const talkWave = isSpeaking ? Math.sin(timeSec * 9) * 14 * charScale : 0;
  if (char.action === 'celebrate') {
    drawRoughDrawable(
      ctx,
      gen.line(0, shY, -54 * charScale, shY - 56 * charScale, { stroke, strokeWidth: sw }),
      inkProgress,
    );
    drawRoughDrawable(
      ctx,
      gen.line(0, shY, 54 * charScale, shY - 56 * charScale, { stroke, strokeWidth: sw }),
      inkProgress,
    );
  } else if (char.action === 'point') {
    drawRoughDrawable(
      ctx,
      gen.line(0, shY, -44 * charScale, shY + 38 * charScale, { stroke, strokeWidth: sw }),
      inkProgress,
    );
    drawRoughDrawable(
      ctx,
      gen.line(0, shY, 76 * charScale * facingDir, shY - 12 * charScale, {
        stroke,
        strokeWidth: sw,
      }),
      inkProgress,
    );
  } else if (char.action === 'think') {
    drawRoughDrawable(
      ctx,
      gen.line(0, shY, -42 * charScale, shY + 38 * charScale, { stroke, strokeWidth: sw }),
      inkProgress,
    );
    drawRoughDrawable(
      ctx,
      gen.line(0, shY, 16 * charScale, headY + headR * 0.8, { stroke, strokeWidth: sw }),
      inkProgress,
    );
  } else {
    drawRoughDrawable(
      ctx,
      gen.line(0, shY, -46 * charScale, shY + 38 * charScale - talkWave * 0.5, {
        stroke,
        strokeWidth: sw,
      }),
      inkProgress,
    );
    drawRoughDrawable(
      ctx,
      gen.line(0, shY, 46 * charScale, shY + 36 * charScale + talkWave, {
        stroke,
        strokeWidth: sw,
      }),
      inkProgress,
    );
  }

  // Expressive eyes + mouth
  const eyeY = headY - 6 * charScale;
  const blinkPhase = (timeSec + slotIndex * 1.37) % 3.4;
  ctx.fillStyle = stroke;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 3 * charScale;
  if (blinkPhase < 0.13) {
    ctx.beginPath();
    ctx.moveTo(-18 * charScale, eyeY);
    ctx.lineTo(-8 * charScale, eyeY);
    ctx.moveTo(8 * charScale, eyeY);
    ctx.lineTo(18 * charScale, eyeY);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(-13 * charScale, eyeY, 4.5 * charScale, 0, Math.PI * 2);
    ctx.arc(13 * charScale, eyeY, 4.5 * charScale, 0, Math.PI * 2);
    ctx.fill();
  }

  drawMouthByViseme(
    ctx,
    viseme,
    char.emotion,
    headY + 14 * charScale,
    charScale,
    isSpeaking,
    timeSec,
    stroke,
    openness,
  );

  // Animated callout glyph for explainer actions
  let glyph = '';
  if (char.action === 'think') glyph = '?';
  else if (char.action === 'point') glyph = '!';
  else if (char.action === 'celebrate') glyph = '★';
  else if (char.action === 'hug') glyph = '♥';
  if (glyph && inkProgress > 0.6) {
    ctx.fillStyle = traits.accentColor;
    ctx.font = `900 ${Math.round(34 * charScale)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(
      glyph,
      58 * charScale * facingDir,
      headY - 26 * charScale + Math.sin(timeSec * 4) * 5 * charScale,
    );
  }

  ctx.restore();

  if (char.speechBubble) {
    drawSpeechBubble(
      ctx,
      char.speechBubble,
      centerX,
      baseY + bobY + headY - headR - 14 * charScale,
      charScale,
      style,
      seed,
    );
  }
}

/**
 * Flagship articulated Stickman rig: 12fps hand-drawn ink boil, expressive
 * multi-joint poses, role accessories, and a shared ground line. Pure canvas.
 */
function drawStickmanFigure(
  ctx: ProceduralCanvas2DContext,
  char: ResolvedCharacter,
  traits: CharacterTraits,
  centerX: number,
  groundY: number,
  charScale: number,
  theme: Theme,
  timeSec: number,
  isSpeaking: boolean,
  viseme: VisemeId | null,
  facingDir: 1 | -1,
  slotIndex: number,
  seed: number,
  motion?: CharacterMotionState,
  openness = 1,
): void {
  const act = char.action;
  const isRun = act === 'run';
  const isWalk = act === 'walk';
  const isFight = act === 'fight' || act === 'punch' || act === 'kick';
  const isDodge = act === 'dodge';
  const isHappy = char.emotion === 'happy';
  const isSad = char.emotion === 'sad';
  const isAngry = char.emotion === 'angry';
  const isSurprised = char.emotion === 'surprised';
  const isScared = char.emotion === 'scared';

  const roleText = `${char.id} ${char.role ?? ''}`;
  const isVillain = /\b(villain|enemy|demon|devil|monster|nemesis|evil)\b/i.test(roleText);
  const isHero =
    !isVillain && (/\b(hero|champion|king|queen|legend|savior)\b/i.test(roleText) || char.id === 'hero');
  const glowColor = isVillain ? '#22d3ee' : isHero ? '#fbbf24' : null;
  const ink = theme === 'clean_light' ? '#111827' : '#f8fafc';
  const accent =
    theme === 'clean_light'
      ? '#b45309'
      : glowColor ?? traits.accentColor;
  const hasGlow = glowColor !== null && theme !== 'clean_light';

  // 12fps hand-drawn boil: deterministic micro-jitter per joint.
  const boilFrame = Math.floor(timeSec * 12);
  const boilCache = new Map<number, number>();
  const boil = (index: number): number => {
    const cached = boilCache.get(index);
    if (cached !== undefined) return cached;
    const raw =
      Math.sin(boilFrame * 12.9898 + index * 78.233 + (seed % 997) * 0.731) *
      43758.5453;
    const value = (raw - Math.floor(raw) - 0.5) * 1.9;
    boilCache.set(index, value);
    return value;
  };
  const jp = (x: number, y: number, idx: number): StickPoint => ({
    x: x + boil(idx),
    y: y + boil(idx + 0.5),
  });

  const cycle = timeSec + slotIndex * 1.7;
  const walkSwing = Math.sin(cycle * (isRun ? 12 : 7));
  const bob = isRun
    ? -Math.abs(Math.sin(cycle * 12)) * 8
    : isWalk
      ? -Math.abs(Math.sin(cycle * 7)) * 4
      : act === 'dance'
        ? Math.sin(cycle * 8) * 5
        : Math.sin(cycle * 2.4) * 1.8;
  const hop =
    act === 'celebrate' ? -Math.max(0, Math.sin(cycle * 5)) * 16 : 0;
  const floatY = char.float ? -30 - Math.sin(cycle * 2.4) * 8 : 0;
  const verticalOffset = (bob + hop + floatY) * charScale + (motion?.liftPx ?? 0);
  const elevation = Math.max(0, -verticalOffset);

  drawContactShadow(ctx, centerX, groundY, charScale, elevation);

  let lean = 0;
  if (isRun) lean = 0.16;
  else if (isWalk) lean = 0.05;
  else if (isDodge) lean = -0.46;
  else if (act === 'punch' || act === 'fight') lean = 0.12;
  else if (act === 'think') lean = 0.07;
  else if (act === 'facepalm' || isSad) lean = 0.05;
  const leanRad = lean * facingDir + (motion?.leanRad ?? 0);
  const leanShift = (depth: number): number => Math.tan(leanRad) * depth;

  ctx.save();
  ctx.translate(centerX, groundY + verticalOffset);
  if (act === 'fall') {
    ctx.rotate(motion ? motion.tumbleRad : -0.92 * facingDir);
  }
  ctx.scale(charScale, charScale);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;

  const applyInk = (lineWidth: number): void => {
    ctx.strokeStyle = ink;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = hasGlow ? glowColor : 'transparent';
    ctx.shadowBlur = hasGlow ? 7 : 0;
  };
  const drawPolyline = (points: StickPoint[], lineWidth = 4.6): void => {
    if (points.length < 2) return;
    applyInk(lineWidth);
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i].x, points[i].y);
    ctx.stroke();
    ctx.shadowBlur = 0;
  };
  const drawLine = (
    a: StickPoint,
    b: StickPoint,
    lineWidth = 4.6,
  ): void => drawPolyline([a, b], lineWidth);

  const hipY = isDodge ? -110 : isFight ? -116 : -124;
  const neckY = -244;
  const headR = 32;
  const headCY = -278;
  const shoulderY = -228;
  const shoulderSpread = 17;
  const hip = jp(0, hipY, 1);
  const neck = jp(leanShift(hipY - neckY), neckY, 2);
  const headC = jp(leanShift(hipY - headCY), headCY, 3);
  const shoulderL = jp(leanShift(hipY - shoulderY) - shoulderSpread, shoulderY, 4);
  const shoulderR = jp(leanShift(hipY - shoulderY) + shoulderSpread, shoulderY, 5);

  // ---- Legs (feet always land on local y = 0) ----
  let kneeL: StickPoint;
  let kneeR: StickPoint;
  let ankleL: StickPoint;
  let ankleR: StickPoint;
  const legWidth = 4.6;

  if (isWalk || isRun) {
    const swing = walkSwing * (isRun ? 36 : 22);
    const lift = isRun ? 30 : 16;
    const plantL = motion ? motion.foot.liftL * lift * 0.3 : 0;
    const plantR = motion ? motion.foot.liftR * lift * 0.3 : 0;
    const liftL = Math.max(0, walkSwing) * lift + plantL;
    const liftR = Math.max(0, -walkSwing) * lift + plantR;
    ankleL = jp(-12 + swing, -liftL, 6);
    ankleR = jp(12 - swing, -liftR, 7);
    kneeL = jp(ankleL.x * 0.55 - 4, -62 - liftL * 0.4, 8);
    kneeR = jp(ankleR.x * 0.55 + 4, -62 - liftR * 0.4, 9);
  } else if (act === 'kick') {
    const thrust = 0.45 + 0.55 * Math.max(0, Math.sin(cycle * 3.4));
    ankleL = jp(-14, 0, 6);
    kneeL = jp(-18, -60, 8);
    kneeR = jp(26 + thrust * 24, -86 - thrust * 10, 7);
    ankleR = jp(44 + thrust * 44, -58 - thrust * 34, 9);
  } else if (isDodge) {
    ankleL = jp(-34, 0, 6);
    ankleR = jp(30, 0, 7);
    kneeL = jp(-40, -54, 8);
    kneeR = jp(36, -52, 9);
  } else if (isFight) {
    ankleL = jp(-30, 0, 6);
    ankleR = jp(30, 0, 7);
    kneeL = jp(-24, -56, 8);
    kneeR = jp(24, -54, 9);
  } else if (act === 'dance') {
    const sway = Math.sin(cycle * 8) * 12;
    ankleL = jp(-26 + sway, 0, 6);
    ankleR = jp(26 + sway, 0, 7);
    kneeL = jp(-18 + sway, -60, 8);
    kneeR = jp(18 + sway, -60, 9);
  } else {
    const shuffle =
      act === 'celebrate'
        ? Math.sin(cycle * 10) * 3
        : act === 'talk'
          ? Math.sin(cycle * 4) * 1.5
          : 0;
    ankleL = jp(-18 - shuffle, 0, 6);
    ankleR = jp(18 + shuffle, 0, 7);
    kneeL = jp(-20, -62, 8);
    kneeR = jp(20, -62, 9);
  }

  const footDirection = facingDir;
  const footLine = (ankle: StickPoint): StickPoint => ({
    x: ankle.x + 12 * footDirection,
    y: ankle.y - 1,
  });

  // ---- Arms: two-bone kinematics + expressive hand overrides ----
  const armUpper = 50;
  const armLower = 46;
  const armAngles = (
    side: 1 | -1,
    upper: number,
    bend: number,
  ): { elbow: StickPoint; hand: StickPoint } => {
    const shoulder = side === 1 ? shoulderR : shoulderL;
    const elbow = jp(
      shoulder.x + side * Math.sin(upper) * armUpper,
      shoulder.y + Math.cos(upper) * armUpper,
      side === 1 ? 10 : 12,
    );
    const hand = jp(
      elbow.x + side * Math.sin(upper + bend) * armLower,
      elbow.y + Math.cos(upper + bend) * armLower,
      side === 1 ? 13 : 14,
    );
    return { elbow, hand };
  };
  const armIK = (
    side: 1 | -1,
    target: StickPoint,
  ): { elbow: StickPoint; hand: StickPoint } => {
    const shoulder = side === 1 ? shoulderR : shoulderL;
    const dx = target.x - shoulder.x;
    const dy = target.y - shoulder.y;
    const dist = Math.max(1, Math.hypot(dx, dy));
    const reach = Math.min(armUpper + armLower - 2, Math.max(14, dist));
    const along =
      (armUpper * armUpper - armLower * armLower + reach * reach) / (2 * reach);
    const bendHeight = Math.sqrt(Math.max(0, armUpper * armUpper - along * along));
    const ux = dx / dist;
    const uy = dy / dist;
    const elbow = jp(
      shoulder.x + ux * along - uy * bendHeight * side,
      shoulder.y + uy * along + ux * bendHeight * side,
      side === 1 ? 10 : 12,
    );
    return { elbow, hand: jp(target.x, target.y, side === 1 ? 13 : 14) };
  };

  let armL: { elbow: StickPoint; hand: StickPoint };
  let armR: { elbow: StickPoint; hand: StickPoint };
  const gestureWave = isSpeaking ? Math.sin(timeSec * 9) * 0.22 : 0;

  if (act === 'point') {
    armL = armAngles(-1, 0.28, 0.18);
    armR = armIK(1, { x: shoulderR.x + 78, y: shoulderY - 2 });
  } else if (act === 'punch') {
    const thrust = 0.35 + 0.65 * Math.max(0, Math.sin(cycle * 7));
    armL = armAngles(-1, 0.95, 2.6);
    armR = armAngles(1, 0.9 + thrust * 0.55, 2.7 - thrust * 2.55);
  } else if (act === 'fight') {
    const bobFists = Math.sin(cycle * 9) * 2.5;
    armL = armAngles(-1, 0.95, 2.7 + bobFists * 0.02);
    armR = armAngles(1, 0.95, 2.7 - bobFists * 0.02);
  } else if (act === 'kick') {
    armL = armAngles(-1, 1.05, 2.5);
    armR = armAngles(1, 1.15, 2.4);
  } else if (isDodge) {
    armL = armAngles(-1, 1.65, 1.1);
    armR = armAngles(1, 1.85, 1.25);
  } else if (act === 'celebrate') {
    const cheer = Math.sin(cycle * 10) * 0.16;
    armL = armAngles(-1, 2.42 + cheer, 0.18);
    armR = armAngles(1, 2.42 - cheer, 0.18);
  } else if (act === 'dance') {
    const groove = Math.sin(cycle * 9) * 0.55;
    armL = armAngles(-1, 1.7 + groove, 0.5);
    armR = armAngles(1, 1.7 - groove, 0.5);
  } else if (act === 'facepalm') {
    armL = armAngles(-1, 0.22, 0.16);
    armR = armIK(1, { x: headC.x + 14, y: headC.y + 4 });
  } else if (act === 'think') {
    armL = armAngles(-1, 0.24, 0.16);
    armR = armIK(1, { x: headC.x + 10, y: headC.y + 30 });
  } else if (act === 'shrug') {
    armL = armAngles(-1, 1.55, 1.02);
    armR = armAngles(1, 1.55, 1.02);
  } else if (act === 'hug') {
    armL = armAngles(-1, 1.38, 0.38);
    armR = armAngles(1, 1.38, 0.42);
  } else if (act === 'cry') {
    const sob = Math.sin(cycle * 11) * 2;
    armL = armIK(-1, { x: headC.x - 20, y: headC.y + 16 + sob });
    armR = armIK(1, { x: headC.x + 20, y: headC.y + 16 + sob });
  } else if (act === 'shock') {
    armL = armAngles(-1, 2.3, 0.4);
    armR = armAngles(1, 2.3, 0.4);
  } else if (act === 'talk') {
    armL = armAngles(-1, 0.3, 0.16);
    armR = armAngles(1, 1.42 + gestureWave, -0.55 - gestureWave * 0.5);
  } else if (isWalk || isRun) {
    const swing = walkSwing * (isRun ? 0.75 : 0.4);
    armL = armAngles(-1, 0.25 + swing, 0.18);
    armR = armAngles(1, 0.25 - swing, 0.18);
  } else {
    const idleSway = Math.sin(cycle * 2.6) * 0.06;
    armL = armAngles(-1, 0.24 + idleSway, 0.14);
    armR = armAngles(1, 0.24 - idleSway, 0.14);
  }

  // ---- Accessories resolved (explicit wins, then flags) ----
  let accessory: StickmanAccessory = char.stickmanAccessory ?? 'none';
  if (accessory === 'none' && char.crown) accessory = 'crown';
  if (accessory === 'none' && char.cape) accessory = 'cape';

  // Cape is drawn behind the body.
  if (accessory === 'cape') {
    const flap = Math.sin(timeSec * 5.2 + slotIndex) * 8;
    applyInk(3.4);
    ctx.fillStyle = hasGlow
      ? `${glowColor}44`
      : theme === 'clean_light'
        ? 'rgba(17, 24, 39, 0.10)'
        : 'rgba(248, 250, 252, 0.12)';
    ctx.beginPath();
    ctx.moveTo(shoulderL.x + 2, shoulderL.y + 4);
    ctx.quadraticCurveTo(-34 - 18 * facingDir, hipY + 24 + flap, -16 - 34 * facingDir, hipY + 66 + flap);
    ctx.quadraticCurveTo(0, hipY + 48, 16 - 34 * facingDir, hipY + 66 + flap);
    ctx.quadraticCurveTo(34 - 18 * facingDir, hipY + 24 + flap, shoulderR.x - 2, shoulderR.y + 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  // Legs then torso then arms then head keeps ink occlusion readable.
  drawPolyline([hip, kneeL, ankleL], legWidth);
  drawPolyline([hip, kneeR, ankleR], legWidth);
  drawLine(ankleL, footLine(ankleL), legWidth * 0.85);
  drawLine(ankleR, footLine(ankleR), legWidth * 0.85);
  drawPolyline([hip, neck], 4.8);
  drawPolyline([shoulderL, shoulderR], 4.2);

  drawPolyline([shoulderL, armL.elbow, armL.hand], 4.3);
  drawPolyline([shoulderR, armR.elbow, armR.hand], 4.3);

  // Hands: small ink knobs so fists/palms read clearly.
  applyInk(4.3);
  [armL.hand, armR.hand].forEach((hand) => {
    ctx.beginPath();
    ctx.arc(hand.x, hand.y, 3.4, 0, Math.PI * 2);
    ctx.fillStyle = ink;
    ctx.fill();
  });
  ctx.shadowBlur = 0;

  // Pointer stick accessory (or pointing gesture) extends the hand line.
  const pointerHand = armR.hand;
  const pointing = act === 'point' || act === 'talk';
  if (accessory === 'pointer_stick') {
    const dir = pointing ? 1 : 0.35;
    const stickEnd = {
      x: pointerHand.x + 58 * dir * facingDir,
      y: pointerHand.y - (pointing ? 2 : 30) + Math.sin(cycle * 3) * 2,
    };
    drawLine(pointerHand, stickEnd, 2.8);
    applyInk(2.8);
    ctx.beginPath();
    ctx.arc(stickEnd.x, stickEnd.y, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  // ---- Head + facial expression ----
  applyInk(5);
  ctx.beginPath();
  ctx.arc(headC.x, headC.y, headR + boil(15) * 0.4, 0, Math.PI * 2);
  ctx.stroke();
  ctx.shadowBlur = 0;

  const eyeY = headC.y - 5;
  const eyeSpread = 12;
  const blink = (timeSec + slotIndex * 0.83) % 3.9 < 0.12;
  const pupilTremble = isScared ? Math.sin(timeSec * 38) * 1.3 : 0;

  applyInk(3.1);
  if (blink) {
    [-1, 1].forEach((side) => {
      const ex = headC.x + side * eyeSpread;
      ctx.beginPath();
      ctx.moveTo(ex - 5, eyeY);
      ctx.lineTo(ex + 5, eyeY);
      ctx.stroke();
    });
  } else if (isHappy) {
    [-1, 1].forEach((side) => {
      const ex = headC.x + side * eyeSpread;
      ctx.beginPath();
      ctx.arc(ex, eyeY + 2, 5.5, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    });
  } else if (isAngry) {
    [-1, 1].forEach((side) => {
      const ex = headC.x + side * eyeSpread;
      ctx.beginPath();
      ctx.arc(ex, eyeY + 1, 3.4, 0, Math.PI * 2);
      ctx.fillStyle = ink;
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(ex - side * 7, eyeY - 8);
      ctx.lineTo(ex + side * 5, eyeY - 3);
      ctx.stroke();
    });
  } else if (isSurprised || isScared) {
    [-1, 1].forEach((side) => {
      const ex = headC.x + side * eyeSpread;
      ctx.beginPath();
      ctx.arc(ex, eyeY, 6.4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(ex + pupilTremble, eyeY, 2.1, 0, Math.PI * 2);
      ctx.fillStyle = ink;
      ctx.fill();
    });
  } else if (isSad) {
    [-1, 1].forEach((side) => {
      const ex = headC.x + side * eyeSpread;
      ctx.beginPath();
      ctx.arc(ex, eyeY + 2, 2.8, 0, Math.PI * 2);
      ctx.fillStyle = ink;
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(ex - side * 7, eyeY - 5);
      ctx.lineTo(ex + side * 4, eyeY - 8);
      ctx.stroke();
    });
  } else {
    [-1, 1].forEach((side) => {
      const ex = headC.x + side * eyeSpread;
      ctx.beginPath();
      ctx.arc(ex, eyeY, 2.9, 0, Math.PI * 2);
      ctx.fillStyle = ink;
      ctx.fill();
    });
  }

  // Mouth: viseme lipsync while speaking, else emotion-specific mouth.
  if (isSpeaking) {
    ctx.save();
    ctx.translate(headC.x, 0);
    drawMouthByViseme(
      ctx,
      viseme,
      char.emotion,
      headC.y + 20,
      1,
      true,
      timeSec,
      ink,
      openness,
    );
    ctx.restore();
  } else {
    applyInk(3.1);
    const mouthY = headC.y + 20;
    if (isAngry) {
      ctx.beginPath();
      ctx.rect(headC.x - 11, mouthY - 4, 22, 8);
      ctx.stroke();
      for (let i = -1; i <= 1; i += 1) {
        ctx.beginPath();
        ctx.moveTo(headC.x + i * 6, mouthY - 4);
        ctx.lineTo(headC.x + i * 6, mouthY + 4);
        ctx.stroke();
      }
    } else if (isHappy) {
      ctx.beginPath();
      ctx.arc(headC.x, mouthY - 3, 11, 0.12 * Math.PI, 0.88 * Math.PI);
      ctx.stroke();
    } else if (isSad) {
      ctx.beginPath();
      ctx.arc(headC.x, mouthY + 9, 10, 1.16 * Math.PI, 1.84 * Math.PI);
      ctx.stroke();
    } else if (isSurprised || isScared) {
      const wavy = isScared ? Math.sin(timeSec * 18) * 1.6 : 0;
      ctx.beginPath();
      ctx.ellipse(headC.x + wavy, mouthY, 5.5, 7.5, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(headC.x - 8, mouthY + (act === 'shrug' ? 2 : 0));
      ctx.quadraticCurveTo(headC.x, mouthY + 4, headC.x + 8, mouthY - 1);
      ctx.stroke();
    }
  }

  // Sweat drop for surprise/scared.
  if ((isSurprised || isScared) && act !== 'cry') {
    const drip = (timeSec * 1.4 + slotIndex) % 1;
    const sx = headC.x + headR * 0.86;
    const sy = headC.y - 6 + drip * 12;
    ctx.save();
    ctx.globalAlpha = Math.max(0.2, 1 - drip);
    applyInk(2.4);
    ctx.beginPath();
    ctx.moveTo(sx, sy - 7);
    ctx.quadraticCurveTo(sx + 5, sy + 1, sx, sy + 5);
    ctx.quadraticCurveTo(sx - 5, sy + 1, sx, sy - 7);
    ctx.stroke();
    ctx.restore();
  }

  // Tears for crying/sad beats.
  if (isSad || act === 'cry') {
    [-1, 1].forEach((side) => {
      const phase = (timeSec * 1.1 + (side === 1 ? 0.45 : 0)) % 1;
      const tx = headC.x + side * (eyeSpread + 2);
      const ty = eyeY + 8 + phase * 36;
      ctx.save();
      ctx.globalAlpha = Math.max(0.15, 1 - phase);
      applyInk(2.4);
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.quadraticCurveTo(tx + side * 4, ty + 8, tx, ty + 13);
      ctx.stroke();
      ctx.restore();
    });
  }

  // ---- Accessories ----
  if (accessory === 'crown') {
    applyInk(2.8);
    ctx.fillStyle = '#fbbf24';
    const cy = headC.y - headR - 7;
    ctx.beginPath();
    ctx.moveTo(headC.x - 20, cy);
    ctx.lineTo(headC.x - 17, cy - 18);
    ctx.lineTo(headC.x - 6, cy - 8);
    ctx.lineTo(headC.x, cy - 26);
    ctx.lineTo(headC.x + 6, cy - 8);
    ctx.lineTo(headC.x + 17, cy - 18);
    ctx.lineTo(headC.x + 20, cy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (accessory === 'horns') {
    applyInk(3.4);
    [-1, 1].forEach((side) => {
      ctx.beginPath();
      ctx.moveTo(headC.x + side * 14, headC.y - headR + 5);
      ctx.quadraticCurveTo(
        headC.x + side * 26,
        headC.y - headR - 12,
        headC.x + side * 19,
        headC.y - headR - 25,
      );
      ctx.stroke();
    });
  } else if (accessory === 'headband') {
    applyInk(4);
    ctx.beginPath();
    ctx.moveTo(headC.x - headR + 3, headC.y - 13);
    ctx.lineTo(headC.x + headR - 3, headC.y - 15);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(headC.x - headR + 2, headC.y - 13);
    ctx.lineTo(headC.x - headR - 15, headC.y - 4 + Math.sin(timeSec * 7) * 3);
    ctx.moveTo(headC.x - headR + 2, headC.y - 13);
    ctx.lineTo(headC.x - headR - 12, headC.y - 20 + Math.sin(timeSec * 6) * 2);
    ctx.stroke();
  } else if (accessory === 'glasses') {
    applyInk(2.6);
    [-1, 1].forEach((side) => {
      ctx.beginPath();
      ctx.arc(headC.x + side * eyeSpread, eyeY, 8.4, 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.beginPath();
    ctx.moveTo(headC.x - eyeSpread + 8.4, eyeY);
    ctx.lineTo(headC.x + eyeSpread - 8.4, eyeY);
    ctx.moveTo(headC.x - eyeSpread - 8.4, eyeY);
    ctx.lineTo(headC.x - headR + 2, eyeY - 2);
    ctx.moveTo(headC.x + eyeSpread + 8.4, eyeY);
    ctx.lineTo(headC.x + headR - 2, eyeY - 2);
    ctx.stroke();
  } else if (accessory === 'tie') {
    applyInk(2.4);
    ctx.fillStyle = theme === 'clean_light' ? '#dc2626' : '#fbbf24';
    ctx.beginPath();
    ctx.moveTo(neck.x - 4, neck.y + 4);
    ctx.lineTo(neck.x + 4, neck.y + 4);
    ctx.lineTo(neck.x + 6, neck.y + 20);
    ctx.lineTo(neck.x, neck.y + 44);
    ctx.lineTo(neck.x - 6, neck.y + 20);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // ---- Action glyphs / motion accents ----
  const glyphX = headC.x + 60 * facingDir;
  const glyphY = headC.y - 6;
  const glyphPop = Math.sin(cycle * 4) * 3;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = accent;
  ctx.strokeStyle = accent;
  ctx.shadowColor = accent;
  ctx.shadowBlur = hasGlow ? 8 : 0;
  if (act === 'think') {
    // Lightbulb
    const bx = glyphX;
    const by = glyphY - 18 + glyphPop;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(bx, by, 9, Math.PI * 0.15, Math.PI * 1.85);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(bx - 4, by + 9);
    ctx.lineTo(bx - 3, by + 15);
    ctx.lineTo(bx + 3, by + 15);
    ctx.lineTo(bx + 4, by + 9);
    ctx.stroke();
    for (let r = 0; r < 5; r += 1) {
      const angle = -Math.PI / 2 + (r - 2) * 0.55;
      ctx.beginPath();
      ctx.moveTo(bx + Math.cos(angle) * 15, by + Math.sin(angle) * 15);
      ctx.lineTo(bx + Math.cos(angle) * 21, by + Math.sin(angle) * 21);
      ctx.stroke();
    }
  } else {
    let glyph = '';
    if (act === 'shrug') glyph = '?';
    else if (act === 'point') glyph = '!';
    else if (act === 'celebrate') glyph = '★';
    else if (act === 'hug') glyph = '♥';
    else if (act === 'punch' || act === 'fight') glyph = '✹';
    else if (act === 'facepalm') glyph = '…';
    else if (act === 'dodge') glyph = '»';
    if (glyph) {
      ctx.font = '900 34px system-ui, sans-serif';
      ctx.fillText(glyph, glyphX, glyphY + glyphPop);
    }
  }
  ctx.restore();

  // Punch/kick motion arcs.
  if (act === 'punch' || act === 'kick') {
    ctx.save();
    ctx.globalAlpha = 0.65;
    applyInk(2.4);
    const origin = act === 'kick' ? ankleR : armR.hand;
    for (let a = 0; a < 3; a += 1) {
      ctx.beginPath();
      ctx.arc(
        origin.x - 14 * facingDir,
        origin.y + a * 6,
        16 + a * 6,
        -0.5 + Math.PI * (facingDir === 1 ? 0 : 1),
        0.5 + Math.PI * (facingDir === 1 ? 0 : 1),
      );
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.restore();

  if (char.speechBubble) {
    // Alternate bubbles sit higher so paired characters' tails don't collide.
    const bubbleStagger = slotIndex % 2 === 1 ? 54 * charScale : 0;
    drawSpeechBubble(
      ctx,
      char.speechBubble,
      centerX,
      groundY + (bob + hop + floatY + headCY - headR - 18) * charScale - bubbleStagger,
      charScale,
      'stick_figure',
      seed,
    );
  }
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
    style,
    theme,
    timeSec,
    localTimeSec,
    isSpeaking,
    actingMode,
    characterSeed,
    cast,
    voiceEnvelope = null,
  } = opts;

  const characters = resolveSceneCharacters(scene, actingMode, cast);
  if (characters.length === 0) {
    return;
  }

  const mouth = evalMouthShape(timeSec, scene.words, voiceEnvelope);
  const stickmanScaleBoost = style === 'stick_figure' ? 1.28 : 1;
  const charScale =
    scale * (characters.length > 1 ? 0.92 : 1.05) * stickmanScaleBoost;
  const stageBaseY = height * 0.6;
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
    const viseme = speaksNow ? mouth.viseme : null;

    const motion = buildCharacterMotion({
      char,
      scene,
      timeSec,
      localTimeSec: localTimeSec ?? Math.max(0, timeSec - scene.startSec),
      slotIndex: idx,
      facingDir,
      charScale,
    });

    if (style === 'stick_figure') {
      drawStickmanFigure(
        ctx,
        { ...char, speechBubble: effectiveBubble },
        traits,
        cx,
        height * 0.66,
        charScale,
        theme,
        timeSec,
        speaksNow,
        viseme,
        facingDir,
        idx,
        charSeed,
        motion,
        mouth.openness,
      );
      return;
    }

    if (style === 'whiteboard_sketch' || style === 'chalkboard') {
      drawContactShadow(
        ctx,
        cx,
        stageBaseY + 62 * charScale,
        charScale,
        Math.max(motion.elevationPx, char.float ? 26 * charScale : 0),
      );
      drawRoughStickFigure(
        ctx,
        { ...char, speechBubble: effectiveBubble },
        traits,
        cx,
        stageBaseY,
        charScale,
        style,
        timeSec,
        inkProgress,
        speaksNow,
        viseme,
        facingDir,
        idx,
        charSeed,
        motion,
        mouth.openness,
      );
      return;
    }

    drawCharacterSingle(
      ctx,
      char,
      traits,
      cx,
      stageBaseY,
      charScale,
      style,
      timeSec,
      localTimeSec ?? 0.5,
      speaksNow,
      viseme,
      facingDir,
      gazeXNorm,
      idx,
      motion,
      mouth.openness,
    );

    if (effectiveBubble) {
      drawSpeechBubble(
        ctx,
        effectiveBubble,
        cx,
        stageBaseY - 190 * charScale,
        charScale,
        style,
        charSeed,
      );
    } else if (idx === 0 && characters.length === 1 && scene.bubble2) {
      drawSpeechBubble(
        ctx,
        scene.bubble2,
        Math.min(width * 0.78, cx + 150 * charScale),
        stageBaseY - 235 * charScale,
        charScale * 0.92,
        style,
        charSeed + 7,
      );
    }
  });
}
