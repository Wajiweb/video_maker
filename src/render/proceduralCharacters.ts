import type {
  CastMember,
  CharacterAction,
  CharacterEmotion,
  CharacterSlot,
  Theme,
  VisualStyle,
} from '../types/script';
import type { SyncedScene } from '../types/timeline';
import { getStyleSpeechBubbleFont } from './fonts';
import {
  evalDampedSpring,
  evalSquashStretch,
  getActiveSpeechState,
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
  style: VisualStyle;
  theme: Theme;
  timeSec: number;
  localTimeSec?: number;
  isSpeaking: boolean;
  actingMode: ActingMode;
  characterSeed: number;
  cast?: Record<string, CastMember>;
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
    pattern: /\b(angry|furious|rage|scream|yell|betray|fight|hate)\b/i,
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

    const out: ResolvedCharacter = {
      id: base.id,
      role,
      emotion: base.emotion,
      action: base.action,
      ...(base.speechBubble !== undefined ? { speechBubble: base.speechBubble } : {}),
    };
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
): void {
  ctx.save();
  ctx.strokeStyle = strokeColor;
  ctx.fillStyle = '#7f1d1d';
  ctx.lineWidth = 3 * charScale;

  if (isSpeaking) {
    const v = viseme ?? (Math.sin(timeSec * 22) > 0 ? 'wide_a' : 'closed_mbp');
    if (v === 'closed_mbp') {
      ctx.beginPath();
      ctx.moveTo(-10 * charScale, mouthY);
      ctx.lineTo(10 * charScale, mouthY);
      ctx.stroke();
    } else if (v === 'round_ou') {
      ctx.beginPath();
      ctx.ellipse(0, mouthY + 1 * charScale, 6.5 * charScale, 8 * charScale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (v === 'wide_a') {
      ctx.beginPath();
      ctx.ellipse(0, mouthY + 1 * charScale, 10.5 * charScale, 10 * charScale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (v === 'spread_ei') {
      ctx.beginPath();
      ctx.ellipse(0, mouthY, 12.5 * charScale, 5.5 * charScale, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(-9 * charScale, mouthY);
      ctx.quadraticCurveTo(0, mouthY + 4 * charScale, 9 * charScale, mouthY);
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
): void {
  const outlineW = style === 'comic' ? 5 * charScale : 2.5 * charScale;
  const outlineColor = '#09090b';
  const footGroundY = baseY + 62 * charScale;

  // Motion rhythms & action physics
  const isRunning = char.action === 'run';
  const isWalking = char.action === 'walk';
  const isDancing = char.action === 'dance';
  const isJumping = char.action === 'jump';
  const isCelebrating = char.action === 'celebrate';
  const isSquashAction =
    isJumping ||
    char.action === 'attack' ||
    char.action === 'shock' ||
    isCelebrating ||
    char.action === 'fall';

  const actionBeatProgress = (Math.max(0, localTimeSec) % 0.9) / 0.9;
  const squash = isSquashAction
    ? evalSquashStretch(actionBeatProgress, isJumping ? 0.3 : 0.2)
    : { scaleX: 1, scaleY: 1 };

  const bobAmp = isRunning ? 10 : isWalking ? 6 : isDancing ? 9 : isCelebrating ? 8 : 2.5;
  const bobSpeed = isRunning ? 12 : isWalking ? 7 : isDancing ? 9 : isCelebrating ? 8 : 3.0;
  const bobY = Math.sin(timeSec * bobSpeed + slotIndex) * bobAmp * charScale;
  const jumpArc = isJumping
    ? -Math.max(0, Math.sin(clamp01((actionBeatProgress - 0.18) / 0.65) * Math.PI)) * 68 * charScale
    : 0;
  const floatOffsetY = char.float
    ? -28 * charScale - Math.sin(timeSec * 2.6 + slotIndex) * 10 * charScale
    : 0;
  const totalVerticalShift = bobY + jumpArc + floatOffsetY;
  const elevationPx = Math.max(0, -totalVerticalShift);

  // Proportional contact shadow under feet
  drawContactShadow(ctx, centerX, footGroundY, charScale, elevationPx);

  const springEnter = evalDampedSpring(Math.max(0.05, localTimeSec + 0.35), 240, 17);
  const leanRad = isRunning
    ? 0.16 * facingDir
    : isWalking
      ? 0.06 * facingDir
      : isDancing
        ? Math.sin(timeSec * 6) * 0.09
        : char.action === 'attack'
          ? 0.2 * facingDir
          : char.action === 'think'
            ? -0.05
            : 0;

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
    const capeSway = Math.sin(timeSec * bobSpeed - 0.55) * 14 * charScale - facingDir * 18 * charScale;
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
  } else if (char.action === 'point' || char.action === 'attack') {
    leftHand = { x: -torsoW * 0.62, y: shoulderY + 46 * charScale };
    rightHand = {
      x: torsoW * (char.action === 'attack' ? 1.32 : 1.15) * facingDir,
      y: shoulderY - (char.action === 'attack' ? 24 : 12) * charScale,
    };
  } else if (char.action === 'think') {
    leftHand = { x: -torsoW * 0.56, y: shoulderY + 48 * charScale };
    rightHand = { x: 14 * charScale, y: -torsoH - 12 * charScale };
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
    const handLagAngle = Math.sin(timeSec * bobSpeed - 0.7) * 0.14;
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

  // 7. 5-Viseme Speech-Synced Mouth (local to head origin)
  drawMouthByViseme(
    ctx,
    viseme,
    char.emotion,
    18 * charScale,
    charScale,
    isSpeaking,
    timeSec,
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
): void {
  const gen = createRoughGenerator(seed);
  const isChalk = style === 'chalkboard';
  const stroke = isChalk ? '#f8fafc' : '#0f172a';
  const sw = Math.max(2.5, 5 * charScale);
  const isRunning = char.action === 'run';
  const bobY = Math.sin(timeSec * (isRunning ? 12 : 4) + slotIndex) * (isRunning ? 9 : 3) * charScale;

  ctx.save();
  ctx.translate(centerX, baseY + bobY);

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
    timeSec,
    localTimeSec,
    isSpeaking,
    actingMode,
    characterSeed,
    cast,
  } = opts;

  const characters = resolveSceneCharacters(scene, actingMode, cast);
  if (characters.length === 0) {
    return;
  }

  const speech = getActiveSpeechState(scene.words, timeSec);
  const viseme = speech?.viseme ?? null;
  const charScale = scale * (characters.length > 1 ? 0.92 : 1.05);
  const stageBaseY = height * 0.6;
  const spread = width * (characters.length === 2 ? 0.2 : 0.25);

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

    if (style === 'stick_figure' || style === 'whiteboard_sketch' || style === 'chalkboard') {
      drawContactShadow(
        ctx,
        cx,
        stageBaseY + 62 * charScale,
        charScale,
        char.float ? 26 * charScale : 0,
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
        idx === 0 && isSpeaking,
        idx === 0 ? viseme : null,
        facingDir,
        idx,
        charSeed,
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
      idx === 0 && isSpeaking,
      idx === 0 ? viseme : null,
      facingDir,
      gazeXNorm,
      idx,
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
