import type {
  AspectRatio,
  CameraMove,
  CastMember,
  ShotType,
  Theme,
  VisualStyle,
} from '../types/script';
import type { SyncedScene, TimedWord } from '../types/timeline';
import { getPuzzleTextFont, getStyleCaptionFont, getStyleHeadingFont } from './fonts';
import {
  classifyWordViseme,
  evalCameraTrauma,
  evalDampedSpring,
  evalSquashStretch,
  getActiveSpeechState,
  type VisemeId,
} from './motionPhysics';
import {
  drawProceduralCharacters,
  type ActingMode,
} from './proceduralCharacters';
import {
  drawForegroundParallax,
  drawProceduralWorld,
} from './proceduralWorld';

export type { ActingMode, VisemeId };
export {
  classifyWordViseme,
  evalCameraTrauma,
  evalDampedSpring,
  evalSquashStretch,
  getActiveSpeechState,
};
export type VisualMode = 'procedural' | 'ai_images';
export type CameraMode = 'director_cuts' | 'slow_zoom';
export type RenderQuality = '1080p' | '720p';
export type Canvas2DContext =
  | CanvasRenderingContext2D
  | OffscreenCanvasRenderingContext2D;

export interface EndScreenConfig {
  enabled: boolean;
  ctaText: string;
}

export const TRANSITION_DURATION_SEC = 0.35;
export const HOOK_CARD_DURATION_SEC = 2.5;
export const END_SCREEN_DURATION_SEC = 2.5;

export interface CanvasDimensions {
  width: number;
  height: number;
}

export interface ActiveSceneLookup {
  scene: SyncedScene;
  sceneIndex: number;
  prevScene: SyncedScene | null;
  localTimeSec: number;
  sceneDuration: number;
  transitionProgress: number;
}

export interface CaptionChunk {
  words: TimedWord[];
  startSec: number;
  endSec: number;
}

export interface ActiveCaptionState {
  chunk: CaptionChunk;
  activeWordIndex: number;
}

export interface RenderFrameOptions {
  width: number;
  height: number;
  title: string;
  aspectRatio: AspectRatio;
  style: VisualStyle;
  theme: Theme;
  scenes: SyncedScene[];
  imagesBySceneId: ReadonlyMap<number, ImageBitmap> | Record<number, ImageBitmap | undefined>;
  visualMode?: VisualMode;
  actingMode?: ActingMode;
  characterSeed?: number;
  cameraMode?: CameraMode;
  endScreen?: EndScreenConfig;
  cast?: Record<string, CastMember>;
}

export interface BeatTimingInput {
  words: TimedWord[];
  sceneStartSec: number;
  sceneEndSec: number;
  onWord?: string | null;
  at?: number | null;
  estimatedDurSec?: number | null;
  fallbackOffsetSec?: number;
}

export function computeTotalExportDurationSec(
  scenes: SyncedScene[],
  audioDurationSec: number,
  endScreen?: EndScreenConfig,
): number {
  const baseEnd = Math.max(
    audioDurationSec,
    scenes.length > 0 ? scenes[scenes.length - 1].endSec : 0,
  );
  return endScreen?.enabled ? baseEnd + END_SCREEN_DURATION_SEC : baseEnd;
}

interface ThemePalette {
  bg: string;
  accent: string;
  accentSecondary: string;
  cardBg: string;
  cardBorder: string;
  captionText: string;
  captionActive: string;
  captionStroke: string;
  hookBadgeText: string;
}

const THEME_PALETTES: Record<Theme, ThemePalette> = {
  dark_gold: {
    bg: '#09090b',
    accent: '#f59e0b',
    accentSecondary: '#fef3c7',
    cardBg: 'rgba(12, 12, 16, 0.84)',
    cardBorder: 'rgba(245, 158, 11, 0.65)',
    captionText: '#ffffff',
    captionActive: '#fbbf24',
    captionStroke: '#09090b',
    hookBadgeText: '#09090b',
  },
  neon: {
    bg: '#050816',
    accent: '#22d3ee',
    accentSecondary: '#f472b6',
    cardBg: 'rgba(9, 13, 32, 0.84)',
    cardBorder: 'rgba(34, 211, 238, 0.72)',
    captionText: '#f8fafc',
    captionActive: '#22d3ee',
    captionStroke: '#030712',
    hookBadgeText: '#030712',
  },
  clean_light: {
    bg: '#f4f4f5',
    accent: '#2563eb',
    accentSecondary: '#f59e0b',
    cardBg: 'rgba(255, 255, 255, 0.90)',
    cardBorder: 'rgba(37, 99, 235, 0.55)',
    captionText: '#ffffff',
    captionActive: '#fde047',
    captionStroke: '#18181b',
    hookBadgeText: '#ffffff',
  },
};

export function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function easeOutCubic(t: number): number {
  const x = clamp(t, 0, 1);
  return 1 - (1 - x) ** 3;
}

export function easeInOutQuad(t: number): number {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2;
}

export function easeInOutCubic(t: number): number {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
}

export function getMaxCameraPanNormalized(zoom: number): number {
  if (!Number.isFinite(zoom) || zoom <= 1) {
    return 0;
  }
  return 0.5 * (1 - 1 / zoom);
}

/**
 * Clamps normalized camera focus offsets strictly inside `[-0.5 * (1 - 1/zoom), +0.5 * (1 - 1/zoom)]`
 * so zoom/pan never exposes black canvas edges across 9:16, 16:9, 4:5, or 1:1.
 */
export function clampCameraFocus(
  offsetXFrac: number,
  offsetYFrac: number,
  zoom: number,
): { offsetXFrac: number; offsetYFrac: number } {
  const maxPan = getMaxCameraPanNormalized(zoom);
  return {
    offsetXFrac: clamp(offsetXFrac, -maxPan, maxPan),
    offsetYFrac: clamp(offsetYFrac, -maxPan, maxPan),
  };
}

function normalizeWordToken(word: string): string {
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
function matchesWordStem(token: string, target: string): boolean {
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
        return clamp(exact.startSec, sceneStartSec, sceneEndSec);
      }
      const stemmed = words.find((w) =>
        matchesWordStem(normalizeWordToken(w.word), cleanTarget),
      );
      if (stemmed) {
        return clamp(stemmed.startSec, sceneStartSec, sceneEndSec);
      }
      const partial = words.find((w) => {
        const token = normalizeWordToken(w.word);
        return (
          token.length > 0 &&
          (token.includes(cleanTarget) || cleanTarget.includes(token))
        );
      });
      if (partial) {
        return clamp(partial.startSec, sceneStartSec, sceneEndSec);
      }
    }
  }

  if (typeof at === 'number' && Number.isFinite(at)) {
    const estDur =
      estimatedDurSec && estimatedDurSec > 0 ? estimatedDurSec : actualDur;
    const scaledOffset = at * (actualDur / estDur);
    return clamp(sceneStartSec + scaledOffset, sceneStartSec, sceneEndSec);
  }

  return clamp(sceneStartSec + fallbackOffsetSec, sceneStartSec, sceneEndSec);
}

export function getCanvasDimensions(
  aspectRatio: AspectRatio,
  quality: RenderQuality,
): CanvasDimensions {
  const is1080 = quality === '1080p';
  switch (aspectRatio) {
    case '9:16':
      return is1080 ? { width: 1080, height: 1920 } : { width: 720, height: 1280 };
    case '16:9':
      return is1080 ? { width: 1920, height: 1080 } : { width: 1280, height: 720 };
    case '4:5':
      return is1080 ? { width: 1080, height: 1350 } : { width: 720, height: 900 };
    case '1:1':
      return is1080 ? { width: 1080, height: 1080 } : { width: 720, height: 720 };
  }
}

export function findActiveSceneAtTime(
  scenes: SyncedScene[],
  timeSec: number,
): ActiveSceneLookup | null {
  if (scenes.length === 0) {
    return null;
  }

  const clampedTime = Math.max(0, timeSec);
  let matchedIndex = scenes.length - 1;

  for (let i = 0; i < scenes.length; i += 1) {
    if (clampedTime < scenes[i].endSec || i === scenes.length - 1) {
      matchedIndex = i;
      break;
    }
  }

  const scene = scenes[matchedIndex];
  const prevScene = matchedIndex > 0 ? scenes[matchedIndex - 1] : null;
  const sceneDuration = Math.max(0.05, scene.endSec - scene.startSec);
  const localTimeSec = clamp(clampedTime - scene.startSec, 0, sceneDuration);
  const transitionProgress = clamp(
    localTimeSec / Math.min(TRANSITION_DURATION_SEC, sceneDuration),
    0,
    1,
  );

  return {
    scene,
    sceneIndex: matchedIndex,
    prevScene,
    localTimeSec,
    sceneDuration,
    transitionProgress,
  };
}

/**
 * Splits timed words into retention caption chunks of 2–4 words without orphan 1-word tails.
 */
export function getCaptionChunks(
  words: TimedWord[],
  chunkSize = 3,
): CaptionChunk[] {
  if (words.length === 0) {
    return [];
  }

  const target = clamp(Math.round(chunkSize), 2, 4);
  const chunks: CaptionChunk[] = [];
  let idx = 0;

  while (idx < words.length) {
    const remaining = words.length - idx;
    let take = target;
    if (remaining === target + 1 && target >= 3) {
      // Avoid 1-word orphan at end: split 4 words as 2 + 2
      take = 2;
    } else if (remaining < target) {
      take = remaining;
    }

    const slice = words.slice(idx, idx + take);
    chunks.push({
      words: slice,
      startSec: slice[0].startSec,
      endSec: slice[slice.length - 1].endSec,
    });
    idx += take;
  }

  return chunks;
}

export function getActiveCaptionChunk(
  words: TimedWord[],
  timeSec: number,
): ActiveCaptionState | null {
  const chunks = getCaptionChunks(words, 3);
  if (chunks.length === 0) {
    return null;
  }

  let chosen = chunks[0];
  for (let i = 0; i < chunks.length; i += 1) {
    const candidate = chunks[i];
    if (timeSec < candidate.endSec) {
      chosen = candidate;
      break;
    }
    chosen = candidate;
  }

  let activeWordIndex = 0;
  for (let i = 0; i < chosen.words.length; i += 1) {
    const w = chosen.words[i];
    if (timeSec >= w.startSec) {
      activeWordIndex = i;
    }
  }

  return { chunk: chosen, activeWordIndex };
}

function lookupImage(
  mapOrRecord: RenderFrameOptions['imagesBySceneId'],
  sceneId: number,
): ImageBitmap | undefined {
  if (mapOrRecord instanceof Map) {
    return mapOrRecord.get(sceneId);
  }
  return (mapOrRecord as Record<number, ImageBitmap | undefined>)[sceneId];
}

function getCameraTransform(
  camera: CameraMove,
  progress: number,
): { scale: number; offsetXFrac: number; offsetYFrac: number } {
  const p = clamp(progress, 0, 1);
  switch (camera) {
    case 'punch_zoom_in': {
      // Fast kinetic punch-in during the first 25% then subtle settle
      const fast = easeOutCubic(clamp(p / 0.25, 0, 1));
      const drift = p * 0.04;
      return { scale: 1.04 + fast * 0.14 + drift, offsetXFrac: 0, offsetYFrac: 0 };
    }
    case 'slow_zoom_in': {
      const eased = easeInOutCubic(p);
      return { scale: 1.02 + eased * 0.12, offsetXFrac: 0, offsetYFrac: 0 };
    }
    case 'pan_left': {
      const eased = easeInOutCubic(p);
      const scale = 1.16;
      const clamped = clampCameraFocus(0.06 - eased * 0.12, 0, scale);
      return { scale, ...clamped };
    }
    case 'pan_right': {
      const eased = easeInOutCubic(p);
      const scale = 1.16;
      const clamped = clampCameraFocus(-0.06 + eased * 0.12, 0, scale);
      return { scale, ...clamped };
    }
    case 'shake': {
      const decay = 1 - p * 0.65;
      const scale = 1.12;
      const clamped = clampCameraFocus(
        Math.sin(p * 62) * 0.035 * decay,
        Math.cos(p * 51) * 0.025 * decay,
        scale,
      );
      return { scale, ...clamped };
    }
  }
}

export function getShotCameraTransform(
  shot: ShotType | undefined,
  camera: CameraMove,
  progress: number,
  cameraMode: CameraMode = 'director_cuts',
): { scale: number; offsetXFrac: number; offsetYFrac: number } {
  const p = clamp(progress, 0, 1);
  if (cameraMode === 'slow_zoom') {
    return {
      scale: 1.0 + easeInOutCubic(p) * 0.12,
      offsetXFrac: 0,
      offsetYFrac: 0,
    };
  }

  const base = getCameraTransform(camera, p);
  let targetScale = base.scale;
  let targetX = base.offsetXFrac;
  let targetY = base.offsetYFrac;

  switch (shot) {
    case 'wide':
      targetScale = Math.max(1.0, base.scale * 0.95);
      targetY = 0;
      break;
    case 'closeup':
      targetScale = Math.max(1.0, base.scale * 1.24);
      targetX = base.offsetXFrac * 0.6;
      targetY = 0.06;
      break;
    case 'split':
      targetScale = Math.max(1.0, base.scale * 1.04);
      targetX = base.offsetXFrac * 1.25;
      targetY = 0;
      break;
    case 'medium':
    default:
      break;
  }

  const clamped = clampCameraFocus(targetX, targetY, targetScale);
  return {
    scale: targetScale,
    offsetXFrac: clamped.offsetXFrac,
    offsetYFrac: clamped.offsetYFrac,
  };
}

function drawCoverImage(
  ctx: Canvas2DContext,
  bitmap: ImageBitmap,
  width: number,
  height: number,
  shot: ShotType | undefined,
  camera: CameraMove,
  progress: number,
  cameraMode: CameraMode,
): void {
  const { scale, offsetXFrac, offsetYFrac } = getShotCameraTransform(
    shot,
    camera,
    progress,
    cameraMode,
  );
  const safeScale = Math.max(1.0, scale);
  const imgRatio = bitmap.width / bitmap.height;
  const canvasRatio = width / height;

  let drawW: number;
  let drawH: number;
  if (imgRatio > canvasRatio) {
    drawH = height * safeScale;
    drawW = drawH * imgRatio;
  } else {
    drawW = width * safeScale;
    drawH = drawW / imgRatio;
  }

  const clamped = clampCameraFocus(offsetXFrac, offsetYFrac, safeScale);
  const dx = (width - drawW) / 2 + clamped.offsetXFrac * drawW;
  const dy = (height - drawH) / 2 + clamped.offsetYFrac * drawH;
  ctx.drawImage(bitmap, dx, dy, drawW, drawH);
}

function isSpeakingAtTime(scene: SyncedScene, timeSec: number): boolean {
  for (let i = 0; i < scene.words.length; i += 1) {
    const w = scene.words[i];
    if (timeSec >= w.startSec && timeSec <= w.endSec) {
      return true;
    }
  }
  return false;
}

function drawSceneVisualLayer(
  ctx: Canvas2DContext,
  scene: SyncedScene,
  bitmap: ImageBitmap | undefined,
  width: number,
  height: number,
  scale: number,
  style: VisualStyle,
  theme: Theme,
  progress: number,
  localTimeSec: number,
  timeSec: number,
  visualMode: VisualMode,
  actingMode: ActingMode,
  characterSeed: number,
  cameraMode: CameraMode,
  cast?: Record<string, CastMember>,
): void {
  if (visualMode !== 'procedural' && bitmap) {
    drawCoverImage(
      ctx,
      bitmap,
      width,
      height,
      scene.shot,
      scene.camera,
      progress,
      cameraMode,
    );
    return;
  }

  const cam = getShotCameraTransform(
    scene.shot,
    scene.camera,
    progress,
    cameraMode,
  );
  drawProceduralWorld(ctx, {
    width,
    height,
    scale,
    scene,
    style,
    theme,
    timeSec,
    localTimeSec,
    sceneProgress: progress,
    cameraOffsetXFrac: cam.offsetXFrac,
    cameraZoom: cam.scale,
  });

  // Apply shot framing zoom/offset cleanly around character stage
  ctx.save();
  if (cameraMode === 'director_cuts' && scene.shot === 'closeup') {
    ctx.translate(width / 2, height * 0.45);
    ctx.scale(1.22, 1.22);
    ctx.translate(-width / 2, -height * 0.45);
  } else if (cameraMode === 'director_cuts' && scene.shot === 'wide') {
    ctx.translate(width / 2, height * 0.55);
    ctx.scale(0.88, 0.88);
    ctx.translate(-width / 2, -height * 0.55);
  }

  drawProceduralCharacters(ctx, {
    width,
    height,
    scale,
    scene,
    style,
    theme,
    timeSec,
    localTimeSec,
    isSpeaking: isSpeakingAtTime(scene, timeSec),
    actingMode,
    characterSeed,
    cast,
  });
  ctx.restore();

  // 3rd Parallax Layer: foreground corner silhouettes & close-up particles at 1.4x pan speed
  drawForegroundParallax(ctx, {
    width,
    height,
    scale,
    scene,
    style,
    theme,
    timeSec,
    localTimeSec,
    sceneProgress: progress,
    cameraOffsetXFrac: cam.offsetXFrac,
    cameraZoom: cam.scale,
  });

  if (scene.shots && scene.shots.length > 0) {
    drawMythologyShots(ctx, scene, timeSec, width, height, scale);
  }

  if (style === 'comic' && scene.bubble2 && localTimeSec <= 0.45) {
    drawComicImpactBurst(ctx, width, height, localTimeSec, scale, theme);
  }

  if (cameraMode === 'director_cuts' && scene.shot === 'split') {
    ctx.save();
    ctx.strokeStyle = THEME_PALETTES[theme].accent;
    ctx.globalAlpha = 0.65;
    ctx.lineWidth = Math.max(3, 5 * scale);
    ctx.beginPath();
    ctx.moveTo(width / 2, 0);
    ctx.lineTo(width / 2, height);
    ctx.stroke();
    ctx.restore();
  }
}

function drawWhipPanMotionStreaks(
  ctx: Canvas2DContext,
  width: number,
  height: number,
  transitionProgress: number,
  scale: number,
): void {
  const intensity = Math.sin(clamp(transitionProgress, 0, 1) * Math.PI);
  if (intensity <= 0.05) return;

  ctx.save();
  ctx.globalAlpha = intensity * 0.42;
  ctx.strokeStyle = '#ffffff';
  for (let i = 0; i < 14; i += 1) {
    const y = ((i + 0.5) / 14) * height;
    const len = width * (0.35 + ((i * 37) % 5) * 0.11);
    const xStart = ((i * 197) % 100) * 0.01 * width - len * 0.35;
    ctx.lineWidth = (3 + (i % 3) * 2) * scale;
    ctx.beginPath();
    ctx.moveTo(xStart, y);
    ctx.lineTo(xStart + len, y);
    ctx.stroke();
  }
  ctx.restore();
}

function drawComicImpactBurst(
  ctx: Canvas2DContext,
  width: number,
  height: number,
  localTimeSec: number,
  scale: number,
  theme: Theme,
): void {
  const p = clamp(localTimeSec / 0.45, 0, 1);
  const alpha = 1 - p;
  if (alpha <= 0.02) return;

  const cx = width * 0.65;
  const cy = height * 0.38;
  const outerR = (75 + p * 120) * scale;
  const innerR = outerR * 0.58;

  ctx.save();
  ctx.globalAlpha = alpha * 0.82;
  ctx.strokeStyle = THEME_PALETTES[theme].accent;
  ctx.lineWidth = 4 * scale;
  ctx.beginPath();
  const points = 12;
  for (let i = 0; i < points * 2; i += 1) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = (i * Math.PI) / points;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

function resolveActiveTraumaTriggerSec(
  scene: SyncedScene,
  timeSec: number,
  localTimeSec: number,
): number | null {
  const estDur = Math.max(2.5, scene.narration.split(/\s+/).length / 2.5);
  let latestTrigger: number | null = null;

  if (scene.scare) {
    const scareSec = resolveBeatTime({
      words: scene.words,
      sceneStartSec: scene.startSec,
      sceneEndSec: scene.endSec,
      onWord: scene.scare.on,
      at: scene.scare.at,
      estimatedDurSec: estDur,
      fallbackOffsetSec: Math.min(1.5, Math.max(0.3, localTimeSec)),
    });
    if (timeSec >= scareSec && timeSec - scareSec <= 0.5) {
      latestTrigger = scareSec;
    }
  }

  if (scene.shots?.length) {
    for (let i = 0; i < scene.shots.length; i += 1) {
      const shot = scene.shots[i];
      const launchSec = resolveBeatTime({
        words: scene.words,
        sceneStartSec: scene.startSec,
        sceneEndSec: scene.endSec,
        onWord: shot.on,
        at: shot.at,
        estimatedDurSec: estDur,
        fallbackOffsetSec: 0.4 + i * 0.6,
      });
      const impactSec = launchSec + 0.85;
      if (timeSec >= impactSec && timeSec - impactSec <= 0.5) {
        if (latestTrigger === null || impactSec > latestTrigger) {
          latestTrigger = impactSec;
        }
      }
    }
  }

  return latestTrigger;
}

function drawMythologyShots(
  ctx: Canvas2DContext,
  scene: SyncedScene,
  timeSec: number,
  width: number,
  height: number,
  scale: number,
): void {
  const shots = scene.shots ?? [];
  const estDur = Math.max(2.5, scene.narration.split(/\s+/).length / 2.5);

  for (let i = 0; i < shots.length; i += 1) {
    const shot = shots[i];
    const triggerSec = resolveBeatTime({
      words: scene.words,
      sceneStartSec: scene.startSec,
      sceneEndSec: scene.endSec,
      onWord: shot.on,
      at: shot.at,
      estimatedDurSec: estDur,
      fallbackOffsetSec: 0.4 + i * 0.6,
    });
    const elapsed = timeSec - triggerSec;
    if (elapsed < 0 || elapsed > 1.25) continue;

    const flightDur = 0.85;
    const p = clamp(elapsed / flightDur, 0, 1);
    const reverse = String(shot.from ?? '').toLowerCase() === 'rival';
    const startX = reverse ? width * 0.78 : width * 0.22;
    const endX = reverse ? width * 0.2 : width * 0.82;
    const x = startX + (endX - startX) * p;
    const y = height * (0.42 + (i % 2) * 0.08) - Math.sin(p * Math.PI) * 32 * scale;
    const dir = endX >= startX ? 1 : -1;

    const kind = shot.type.toLowerCase();
    const primary =
      kind.includes('agni')
        ? '#f97316'
        : kind.includes('vajra') || kind.includes('brahm')
          ? '#38bdf8'
          : '#fbbf24';

    // 1. Multi-point glowing motion trail while in flight
    if (elapsed <= flightDur + 0.04) {
      for (let t = 5; t >= 1; t -= 1) {
        const tp = clamp(p - t * 0.045, 0, 1);
        const tx = startX + (endX - startX) * tp;
        const ty =
          height * (0.42 + (i % 2) * 0.08) - Math.sin(tp * Math.PI) * 32 * scale;
        ctx.save();
        ctx.globalAlpha = (6 - t) * 0.14;
        ctx.fillStyle = primary;
        ctx.beginPath();
        ctx.arc(tx, ty, (13 - t * 1.6) * scale, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // 2. 0.14s expanding Impact Shockwave Ring upon projectile arrival
    const impactElapsed = elapsed - flightDur;
    if (impactElapsed >= 0 && impactElapsed <= 0.16) {
      const sp = clamp(impactElapsed / 0.14, 0, 1);
      const shockR = (28 + sp * 115) * scale;
      ctx.save();
      ctx.globalAlpha = 1 - sp;
      ctx.strokeStyle = '#ffffff';
      ctx.shadowColor = primary;
      ctx.shadowBlur = 24 * scale;
      ctx.lineWidth = (9 - sp * 6) * scale;
      ctx.beginPath();
      ctx.arc(endX, height * (0.42 + (i % 2) * 0.08), shockR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = primary;
      ctx.lineWidth = (5 - sp * 3) * scale;
      ctx.beginPath();
      ctx.arc(endX, height * (0.42 + (i % 2) * 0.08), shockR * 0.68, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    if (elapsed > flightDur + 0.02) {
      continue;
    }

    ctx.save();
    ctx.translate(x, y);
    if (dir < 0) ctx.scale(-1, 1);

    ctx.shadowColor = primary;
    ctx.shadowBlur = 20 * scale;

    const grad = ctx.createLinearGradient(-150 * scale, 0, 16 * scale, 0);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(1, primary);
    ctx.strokeStyle = grad;
    ctx.lineWidth = 8 * scale;
    ctx.beginPath();
    ctx.moveTo(-150 * scale, 0);
    ctx.lineTo(14 * scale, 0);
    ctx.stroke();

    if (kind.includes('chakra')) {
      ctx.rotate(timeSec * 18);
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 5 * scale;
      ctx.beginPath();
      ctx.arc(0, 0, 24 * scale, 0, Math.PI * 2);
      ctx.stroke();
      for (let t = 0; t < 8; t += 1) {
        const a = (t * Math.PI) / 4;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 20 * scale, Math.sin(a) * 20 * scale);
        ctx.lineTo(Math.cos(a) * 32 * scale, Math.sin(a) * 32 * scale);
        ctx.stroke();
      }
    } else if (kind.includes('trishul')) {
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 5 * scale;
      ctx.beginPath();
      ctx.moveTo(-42 * scale, 0);
      ctx.lineTo(26 * scale, 0);
      ctx.moveTo(10 * scale, -18 * scale);
      ctx.lineTo(26 * scale, -18 * scale);
      ctx.moveTo(10 * scale, 18 * scale);
      ctx.lineTo(26 * scale, 18 * scale);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(28 * scale, 0);
      ctx.lineTo(-10 * scale, -11 * scale);
      ctx.lineTo(-4 * scale, 0);
      ctx.lineTo(-10 * scale, 11 * scale);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawChalkCircleHighlight(
  ctx: Canvas2DContext,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  scale: number,
): void {
  ctx.save();
  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = Math.max(3, 4.5 * scale);
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, -0.04, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawExplainerLayout(
  ctx: Canvas2DContext,
  scene: SyncedScene,
  timeSec: number,
  localTimeSec: number,
  sceneDuration: number,
  width: number,
  height: number,
  scale: number,
  style: VisualStyle,
  theme: Theme,
): void {
  const palette = THEME_PALETTES[theme];
  const isChalk = style === 'chalkboard';
  const isGlow = style === 'glow_sketch';
  const isPixel = style === 'pixel_art';
  const estDur = Math.max(2.5, scene.narration.split(/\s+/).length / 2.5);
  const cardBg = isChalk
    ? 'rgba(13, 38, 26, 0.86)'
    : isGlow
      ? 'rgba(8, 10, 18, 0.88)'
      : palette.cardBg;
  const accent = isChalk || isGlow ? '#fde047' : palette.accent;
  const boardW = Math.min(width * 0.86, 860 * scale);
  const boardX = (width - boardW) / 2;

  if (scene.layout === 'number' || scene.number) {
    const num = scene.number;
    if (num) {
      const triggerSec = resolveBeatTime({
        words: scene.words,
        sceneStartSec: scene.startSec,
        sceneEndSec: scene.endSec,
        onWord: num.on,
        at: num.at,
        estimatedDurSec: estDur,
        fallbackOffsetSec: 0,
      });
      const countProg = easeOutCubic(
        clamp((timeSec - triggerSec + 0.35) / 0.85, 0, 1),
      );
      const valNow = Math.round(num.value * countProg);
      const display = `${num.prefix ?? ''}${valNow.toLocaleString()}${num.suffix ?? ''}`;
      const cy = height * 0.36;
      const boxH = 210 * scale;

      ctx.save();
      if (isGlow || num.accent || scene.accent) {
        ctx.shadowColor = '#fbbf24';
        ctx.shadowBlur = 26 * scale;
      }
      ctx.fillStyle = cardBg;
      drawRoundedRect(
        ctx,
        boardX,
        cy - boxH / 2,
        boardW,
        boxH,
        isPixel ? 4 * scale : 24 * scale,
      );
      ctx.fill();
      ctx.lineWidth = 3 * scale;
      ctx.strokeStyle = num.accent || scene.accent ? accent : palette.cardBorder;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = accent;
      ctx.font = getStyleHeadingFont(style, Math.round(86 * scale));
      ctx.fillText(display, width / 2, cy - 18 * scale, boardW - 40 * scale);

      if (num.label) {
        ctx.fillStyle =
          theme === 'clean_light' && !isChalk ? '#1e293b' : '#e4e4e7';
        ctx.font = getPuzzleTextFont(Math.round(28 * scale), 700);
        ctx.fillText(
          num.label.toUpperCase(),
          width / 2,
          cy + 56 * scale,
          boardW - 48 * scale,
        );
      }
      ctx.restore();

      if (isChalk && (num.accent || scene.accent)) {
        drawChalkCircleHighlight(
          ctx,
          width / 2,
          cy - 18 * scale,
          boardW * 0.38,
          62 * scale,
          scale,
        );
      }
      return;
    }
  }

  if (
    (scene.layout === 'bars' || (scene.bars && scene.bars.length > 0)) &&
    scene.bars?.length
  ) {
    const bars = scene.bars.slice(0, 6);
    const maxVal = Math.max(1, ...bars.map((b) => Math.abs(b.value)));
    const topY = height * 0.25;
    const areaH = 340 * scale;
    const rowH = Math.min(
      62 * scale,
      (areaH - (bars.length - 1) * 14 * scale) / bars.length,
    );

    ctx.save();
    ctx.fillStyle = cardBg;
    drawRoundedRect(
      ctx,
      boardX,
      topY - 24 * scale,
      boardW,
      bars.length * (rowH + 14 * scale) + 34 * scale,
      isPixel ? 4 * scale : 22 * scale,
    );
    ctx.fill();
    ctx.strokeStyle = palette.cardBorder;
    ctx.lineWidth = 2.5 * scale;
    ctx.stroke();

    bars.forEach((bar, idx) => {
      const y = topY + idx * (rowH + 14 * scale);
      const anim = easeOutCubic(clamp((localTimeSec - idx * 0.1) / 0.55, 0, 1));
      const frac = clamp(Math.abs(bar.value) / maxVal, 0.05, 1) * anim;
      const isPeak = Boolean(bar.accent) || bar.value === maxVal;
      const labelW = boardW * 0.28;
      const trackX = boardX + labelW + 18 * scale;
      const trackW = boardW - labelW - 44 * scale;

      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = isPeak ? accent : '#e4e4e7';
      ctx.font = getPuzzleTextFont(Math.round(24 * scale), 800);
      ctx.fillText(bar.label, boardX + labelW, y + rowH / 2, labelW - 14 * scale);

      ctx.fillStyle = 'rgba(255,255,255,0.1)';
      drawRoundedRect(
        ctx,
        trackX,
        y + 6 * scale,
        trackW,
        rowH - 12 * scale,
        isPixel ? 2 * scale : 12 * scale,
      );
      ctx.fill();

      ctx.save();
      if (isPeak && (isGlow || isChalk)) {
        ctx.shadowColor = accent;
        ctx.shadowBlur = 16 * scale;
      }
      ctx.fillStyle = isPeak ? accent : '#38bdf8';
      drawRoundedRect(
        ctx,
        trackX,
        y + 6 * scale,
        Math.max(18 * scale, trackW * frac),
        rowH - 12 * scale,
        isPixel ? 2 * scale : 12 * scale,
      );
      ctx.fill();
      ctx.restore();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffffff';
      ctx.font = getPuzzleTextFont(Math.round(22 * scale), 900);
      ctx.fillText(String(bar.value), trackX + 12 * scale, y + rowH / 2);

      if (isChalk && isPeak) {
        drawChalkCircleHighlight(
          ctx,
          trackX + trackW * 0.5,
          y + rowH / 2,
          trackW * 0.54,
          rowH * 0.62,
          scale,
        );
      }
    });
    ctx.restore();
    return;
  }

  if (
    ((scene.layout === 'list' || scene.layout === 'flow') && scene.list?.length) ||
    (scene.list && scene.list.length > 0)
  ) {
    const items = scene.list.slice(0, 5);
    const startY = height * 0.24;
    const itemH = 74 * scale;
    const gap = 14 * scale;

    ctx.save();
    items.forEach((item, idx) => {
      const triggerSec = resolveBeatTime({
        words: scene.words,
        sceneStartSec: scene.startSec,
        sceneEndSec: scene.endSec,
        onWord: item.on,
        at: item.at,
        estimatedDurSec: estDur,
        fallbackOffsetSec: (idx * sceneDuration) / Math.max(items.length + 1, 2),
      });
      if (timeSec < triggerSec) return;

      const enter = easeOutCubic(clamp((timeSec - triggerSec) / 0.28, 0, 1));
      const y = startY + idx * (itemH + gap);

      ctx.save();
      ctx.globalAlpha = enter;
      ctx.translate(
        boardX + boardW / 2,
        y + itemH / 2 + (1 - enter) * 16 * scale,
      );
      if (item.accent && isGlow) {
        ctx.shadowColor = '#fbbf24';
        ctx.shadowBlur = 18 * scale;
      }

      ctx.fillStyle = cardBg;
      drawRoundedRect(
        ctx,
        -boardW / 2,
        -itemH / 2,
        boardW,
        itemH,
        isPixel ? 4 * scale : 16 * scale,
      );
      ctx.fill();
      ctx.lineWidth = (item.accent ? 3 : 2) * scale;
      ctx.strokeStyle = item.accent ? accent : palette.cardBorder;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = item.accent ? accent : '#34d399';
      ctx.font = getPuzzleTextFont(Math.round(28 * scale), 900);
      ctx.fillText(
        scene.layout === 'flow' ? `${idx + 1} →` : '✓',
        -boardW / 2 + 22 * scale,
        1 * scale,
      );

      ctx.fillStyle =
        theme === 'clean_light' && !isChalk ? '#0f172a' : '#f8fafc';
      ctx.font = getPuzzleTextFont(Math.round(26 * scale), 800);
      ctx.fillText(
        item.text,
        -boardW / 2 + 78 * scale,
        1 * scale,
        boardW - 100 * scale,
      );
      ctx.restore();

      if (isChalk && item.accent) {
        drawChalkCircleHighlight(
          ctx,
          boardX + boardW / 2,
          y + itemH / 2,
          boardW * 0.51,
          itemH * 0.62,
          scale,
        );
      }
    });
    ctx.restore();
    return;
  }

  if (scene.layout === 'quote' || scene.quote) {
    const qText =
      typeof scene.quote === 'string'
        ? scene.quote
        : scene.quote?.text ?? scene.overlayText ?? '';
    const qAuthor =
      typeof scene.quote === 'object' ? scene.quote?.author : undefined;
    if (!qText) return;

    const enter = easeOutCubic(clamp(localTimeSec / 0.35, 0, 1));
    ctx.save();
    ctx.globalAlpha = enter;
    if (isGlow || scene.accent) {
      ctx.shadowColor = '#fbbf24';
      ctx.shadowBlur = 22 * scale;
    }
    const fontSize = Math.round(36 * scale);
    ctx.font = getStyleHeadingFont(style, fontSize);
    const lines = wrapLines(ctx, `“${qText}”`, boardW - 68 * scale).slice(0, 4);
    const boxH = lines.length * fontSize * 1.28 + (qAuthor ? 90 : 60) * scale;
    const cy = height * 0.36;

    ctx.fillStyle = cardBg;
    drawRoundedRect(ctx, boardX, cy - boxH / 2, boardW, boxH, 20 * scale);
    ctx.fill();
    ctx.lineWidth = 3 * scale;
    ctx.strokeStyle = accent;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isGlow || scene.accent ? '#fef08a' : '#ffffff';
    lines.forEach((line, idx) => {
      const ly =
        cy -
        ((lines.length - 1) * fontSize * 1.28) / 2 +
        idx * fontSize * 1.28;
      ctx.fillText(line, width / 2, ly);
    });
    if (qAuthor) {
      ctx.fillStyle = accent;
      ctx.font = getPuzzleTextFont(Math.round(24 * scale), 800);
      ctx.fillText(`— ${qAuthor}`, width / 2, cy + boxH / 2 - 28 * scale);
    }
    ctx.restore();
  }
}

function drawHorrorOverlays(
  ctx: Canvas2DContext,
  scene: SyncedScene,
  timeSec: number,
  localTimeSec: number,
  width: number,
  height: number,
  scale: number,
): void {
  const estDur = Math.max(2.5, scene.narration.split(/\s+/).length / 2.5);

  if (scene.lights && scene.lights !== 'normal') {
    ctx.save();
    if (scene.lights === 'off') {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.92)';
      ctx.fillRect(0, 0, width, height);
      const blink = timeSec % 3.2 > 0.14;
      if (blink) {
        ctx.fillStyle = '#fde047';
        ctx.shadowColor = '#f59e0b';
        ctx.shadowBlur = 14 * scale;
        ctx.beginPath();
        ctx.arc(width * 0.47, height * 0.43, 5 * scale, 0, Math.PI * 2);
        ctx.arc(width * 0.53, height * 0.43, 5 * scale, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (
      scene.lights === 'torch' ||
      scene.lights === 'candle' ||
      scene.lights === 'lantern'
    ) {
      const bx = width * 0.5 + Math.sin(timeSec * 1.3) * width * 0.14;
      const by = height * 0.46 + Math.cos(timeSec * 0.9) * height * 0.08;
      const rOuter = Math.min(width, height) * 0.58;
      const spot = ctx.createRadialGradient(bx, by, 30 * scale, bx, by, rOuter);
      spot.addColorStop(
        0,
        scene.lights === 'candle'
          ? 'rgba(251, 146, 60, 0.14)'
          : 'rgba(255, 255, 255, 0.04)',
      );
      spot.addColorStop(0.55, 'rgba(0, 0, 0, 0.52)');
      spot.addColorStop(1, 'rgba(0, 0, 0, 0.92)');
      ctx.fillStyle = spot;
      ctx.fillRect(0, 0, width, height);
    } else if (scene.lights === 'red') {
      ctx.fillStyle = 'rgba(185, 28, 28, 0.28)';
      ctx.fillRect(0, 0, width, height);
    } else if (scene.lights === 'lightning') {
      const flash = Math.pow(Math.max(0, Math.sin(timeSec * 3.7)), 14) * 0.72;
      if (flash > 0.02) {
        ctx.fillStyle = `rgba(224, 242, 254, ${flash})`;
        ctx.fillRect(0, 0, width, height);
      }
    } else if (scene.lights === 'flicker') {
      const dark =
        Math.max(0, Math.sin(timeSec * 27) * Math.cos(timeSec * 13)) * 0.65;
      if (dark > 0.08) {
        ctx.fillStyle = `rgba(0, 0, 0, ${dark})`;
        ctx.fillRect(0, 0, width, height);
      }
    }
    ctx.restore();
  }

  if (scene.lurk) {
    const lurkTime = resolveBeatTime({
      words: scene.words,
      sceneStartSec: scene.startSec,
      sceneEndSec: scene.endSec,
      onWord: scene.lurk.on,
      at: scene.lurk.at,
      estimatedDurSec: estDur,
      fallbackOffsetSec: 0.7,
    });
    if (timeSec >= lurkTime) {
      const lx = width * 0.85;
      const ly = height * 0.44;
      ctx.save();
      ctx.fillStyle = 'rgba(2, 6, 12, 0.92)';
      ctx.beginPath();
      ctx.ellipse(lx, ly + 80 * scale, 48 * scale, 95 * scale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(lx, ly - 10 * scale, 34 * scale, 0, Math.PI * 2);
      ctx.fill();
      if (scene.lurk.blink !== false && timeSec % 2.4 > 0.12) {
        ctx.fillStyle = '#e5e7eb';
        ctx.beginPath();
        ctx.arc(lx - 10 * scale, ly - 14 * scale, 3.5 * scale, 0, Math.PI * 2);
        ctx.arc(lx + 8 * scale, ly - 14 * scale, 3.5 * scale, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  if (scene.rule) {
    const ruleTime = resolveBeatTime({
      words: scene.words,
      sceneStartSec: scene.startSec,
      sceneEndSec: scene.endSec,
      onWord: scene.rule.on,
      at: scene.rule.at,
      estimatedDurSec: estDur,
      fallbackOffsetSec: 0.25,
    });
    if (timeSec >= ruleTime) {
      const enter = easeOutCubic(clamp((timeSec - ruleTime) / 0.28, 0, 1));
      const cardW = Math.min(width * 0.84, 780 * scale);
      const cardH = 148 * scale;
      const cx = (width - cardW) / 2;
      const cy = height * 0.26;
      ctx.save();
      ctx.globalAlpha = enter;
      ctx.fillStyle = '#f5ebd6';
      drawRoundedRect(ctx, cx, cy, cardW, cardH, 10 * scale);
      ctx.fill();
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 3 * scale;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#991b1b';
      ctx.font = getPuzzleTextFont(Math.round(24 * scale), 900);
      ctx.fillText(`RULE #${scene.rule.n}`, cx + 26 * scale, cy + 36 * scale);

      ctx.fillStyle = '#1c1917';
      ctx.font = getPuzzleTextFont(Math.round(28 * scale), 700);
      const lines = wrapLines(ctx, scene.rule.text, cardW - 52 * scale).slice(0, 2);
      lines.forEach((l, i) => {
        ctx.fillText(l, cx + 26 * scale, cy + 78 * scale + i * 34 * scale);
      });
      ctx.restore();
    }
  }

  if (scene.message) {
    const msgTime = resolveBeatTime({
      words: scene.words,
      sceneStartSec: scene.startSec,
      sceneEndSec: scene.endSec,
      onWord: scene.message.on,
      at: scene.message.at,
      estimatedDurSec: estDur,
      fallbackOffsetSec: 0.35,
    });
    if (timeSec >= msgTime) {
      const enter = easeOutCubic(clamp((timeSec - msgTime) / 0.22, 0, 1));
      const boxW = Math.min(width * 0.86, 760 * scale);
      const boxH = 122 * scale;
      const bx = (width - boxW) / 2;
      const by = height * 0.14 - (1 - enter) * 40 * scale;
      ctx.save();
      ctx.globalAlpha = enter;
      ctx.fillStyle = 'rgba(24, 24, 27, 0.94)';
      drawRoundedRect(ctx, bx, by, boxW, boxH, 20 * scale);
      ctx.fill();
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.65)';
      ctx.lineWidth = 2.5 * scale;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#fda4af';
      ctx.font = getPuzzleTextFont(Math.round(21 * scale), 800);
      ctx.fillText(
        `💬 ${scene.message.from.toUpperCase()} · NOW`,
        bx + 24 * scale,
        by + 34 * scale,
      );

      ctx.fillStyle = '#f8fafc';
      ctx.font = getPuzzleTextFont(Math.round(27 * scale), 700);
      ctx.fillText(
        scene.message.text,
        bx + 24 * scale,
        by + 78 * scale,
        boxW - 48 * scale,
      );
      ctx.restore();
    }
  }

  if (scene.rec || scene.clock) {
    ctx.save();
    const hudY = Math.round(48 * scale);
    if (scene.rec) {
      const dotOn = Math.floor(timeSec * 2) % 2 === 0;
      ctx.fillStyle = dotOn ? '#ef4444' : 'rgba(239, 68, 68, 0.35)';
      ctx.beginPath();
      ctx.arc(46 * scale, hudY, 9 * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${Math.round(24 * scale)}px "Courier New", monospace`;
      ctx.fillText('REC', 64 * scale, hudY + 1 * scale);
    }
    if (scene.clock) {
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#e2e8f0';
      ctx.font = `800 ${Math.round(24 * scale)}px "Courier New", monospace`;
      ctx.fillText(scene.clock, width - 38 * scale, hudY + 1 * scale);
    }
    ctx.restore();
  }

  if (scene.scare) {
    const scareTime = resolveBeatTime({
      words: scene.words,
      sceneStartSec: scene.startSec,
      sceneEndSec: scene.endSec,
      onWord: scene.scare.on,
      at: scene.scare.at,
      estimatedDurSec: estDur,
      fallbackOffsetSec: Math.min(1.5, Math.max(0.3, localTimeSec)),
    });
    const elapsed = timeSec - scareTime;
    if (elapsed >= 0 && elapsed <= 0.42) {
      const intensity = clamp(1 - elapsed / 0.42, 0, 1);
      ctx.save();
      ctx.fillStyle = `rgba(220, 38, 38, ${intensity * 0.45})`;
      ctx.fillRect(0, 0, width, height);
      const scalePop = 1 + intensity * 0.4;
      ctx.translate(width / 2, height * 0.46);
      ctx.scale(scalePop, scalePop);
      ctx.fillStyle = `rgba(0, 0, 0, ${intensity * 0.85})`;
      ctx.beginPath();
      ctx.ellipse(0, 40 * scale, 110 * scale, 180 * scale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-32 * scale, -24 * scale, 12 * scale, 0, Math.PI * 2);
      ctx.arc(32 * scale, -24 * scale, 12 * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}

function drawPixelHudBadge(
  ctx: Canvas2DContext,
  hudBadge: string,
  localTimeSec: number,
  width: number,
  scale: number,
): void {
  const enter = easeOutCubic(clamp(localTimeSec / 0.25, 0, 1));
  const label = hudBadge.trim().toUpperCase();
  if (!label) return;
  ctx.save();
  ctx.globalAlpha = enter;
  ctx.font = `900 ${Math.round(28 * scale)}px "Courier New", ui-monospace, monospace`;
  const w = Math.min(width * 0.65, ctx.measureText(label).width + 44 * scale);
  const h = 56 * scale;
  const x = width - w - 34 * scale;
  const y = 78 * scale - (1 - enter) * 18 * scale;

  ctx.fillStyle = '#09090b';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 4 * scale;
  ctx.strokeRect(x, y, w, h);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#facc15';
  ctx.fillText(label, x + w / 2, y + h / 2 + 1 * scale, w - 18 * scale);
  ctx.restore();
}

function drawStyleGrading(
  ctx: Canvas2DContext,
  width: number,
  height: number,
  style: VisualStyle,
  scale: number,
): void {
  ctx.save();
  // Keep whiteboard_sketch and stick_figure paper bright; add caption legibility gradient on dark/cinematic styles
  if (style !== 'whiteboard_sketch' && style !== 'stick_figure') {
    const bottomGrad = ctx.createLinearGradient(0, height * 0.55, 0, height);
    bottomGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    bottomGrad.addColorStop(1, 'rgba(0, 0, 0, 0.72)');
    ctx.fillStyle = bottomGrad;
    ctx.fillRect(0, height * 0.55, width, height * 0.45);
  }

  if (style === 'story_ai' || style === 'horror' || style === 'glow_sketch') {
    const vignette = ctx.createRadialGradient(
      width / 2,
      height / 2,
      Math.min(width, height) * 0.3,
      width / 2,
      height / 2,
      Math.max(width, height) * 0.75,
    );
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(
      1,
      style === 'horror' ? 'rgba(0, 0, 0, 0.68)' : 'rgba(0, 0, 0, 0.42)',
    );
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, width, height);
  } else if (style === 'comic') {
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
    ctx.lineWidth = 14 * scale;
    ctx.strokeRect(7 * scale, 7 * scale, width - 14 * scale, height - 14 * scale);
  }
  ctx.restore();
}

function drawRoundedRect(
  ctx: Canvas2DContext,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapLines(
  ctx: Canvas2DContext,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i += 1) {
    const next = `${current} ${words[i]}`;
    if (ctx.measureText(next).width <= maxWidth) {
      current = next;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

function drawOverlayCards(
  ctx: Canvas2DContext,
  lookup: ActiveSceneLookup,
  title: string,
  width: number,
  height: number,
  scale: number,
  style: VisualStyle,
  theme: Theme,
): void {
  const palette = THEME_PALETTES[theme];
  const { scene, sceneIndex, localTimeSec } = lookup;

  // 1. Dedicated animated Hook title card during first 2.5s of Scene 1
  if (sceneIndex === 0 && scene.type === 'hook' && localTimeSec <= HOOK_CARD_DURATION_SEC) {
    const enter = easeOutCubic(clamp(localTimeSec / 0.3, 0, 1));
    const exit =
      localTimeSec > HOOK_CARD_DURATION_SEC - 0.3
        ? clamp((HOOK_CARD_DURATION_SEC - localTimeSec) / 0.3, 0, 1)
        : 1;
    const alpha = enter * exit;
    const hookText = (scene.overlayText ?? title).toUpperCase();

    ctx.save();
    ctx.globalAlpha = alpha;
    const cardScale = 0.88 + enter * 0.12;
    ctx.translate(width / 2, height * 0.24);
    ctx.scale(cardScale, cardScale);

    const fontSize = Math.round(52 * scale);
    ctx.font = getStyleHeadingFont(style, fontSize);
    const maxTextWidth = width * 0.78;
    const lines = wrapLines(ctx, hookText, maxTextWidth);
    const lineHeight = fontSize * 1.18;
    const boxW = Math.min(
      width * 0.88,
      Math.max(...lines.map((l) => ctx.measureText(l).width), 220 * scale) + 64 * scale,
    );
    const boxH = lines.length * lineHeight + 48 * scale;

    ctx.fillStyle = palette.cardBg;
    drawRoundedRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, 22 * scale);
    ctx.fill();
    ctx.lineWidth = 3 * scale;
    ctx.strokeStyle = palette.cardBorder;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = palette.accent;
    const startY = -((lines.length - 1) * lineHeight) / 2;
    lines.forEach((line, idx) => {
      ctx.fillText(line, 0, startY + idx * lineHeight);
    });
    ctx.restore();
    return;
  }

  // 2. Stat callout badge, Quote card, or generic overlayText pill
  if (!scene.overlayText) {
    return;
  }

  const enter = easeOutCubic(clamp(localTimeSec / 0.28, 0, 1));
  ctx.save();
  ctx.globalAlpha = enter;
  const centerY = height * 0.2;
  ctx.translate(width / 2, centerY + (1 - enter) * 18 * scale);

  if (scene.type === 'stat') {
    const fontSize = Math.round(46 * scale);
    ctx.font = getStyleHeadingFont(style, fontSize);
    const textW = ctx.measureText(scene.overlayText.toUpperCase()).width;
    const boxW = Math.min(width * 0.86, textW + 64 * scale);
    const boxH = fontSize + 36 * scale;

    ctx.fillStyle = palette.accent;
    drawRoundedRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, 16 * scale);
    ctx.fill();

    ctx.fillStyle = palette.hookBadgeText;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(scene.overlayText.toUpperCase(), 0, 2 * scale, width * 0.8);
  } else {
    const fontSize = Math.round((scene.type === 'quote' ? 38 : 34) * scale);
    ctx.font = getStyleHeadingFont(style, fontSize);
    const lines = wrapLines(ctx, scene.overlayText, width * 0.78);
    const lineHeight = fontSize * 1.24;
    const boxW = Math.min(
      width * 0.88,
      Math.max(...lines.map((l) => ctx.measureText(l).width), 180 * scale) + 56 * scale,
    );
    const boxH = lines.length * lineHeight + 36 * scale;

    ctx.fillStyle = palette.cardBg;
    drawRoundedRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, 18 * scale);
    ctx.fill();
    ctx.lineWidth = 2.5 * scale;
    ctx.strokeStyle = palette.cardBorder;
    ctx.stroke();

    ctx.fillStyle = theme === 'clean_light' ? '#18181b' : '#f4f4f5';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const startY = -((lines.length - 1) * lineHeight) / 2;
    lines.forEach((line, idx) => {
      ctx.fillText(line, 0, startY + idx * lineHeight);
    });
  }

  ctx.restore();
}

function drawKaraokeCaptions(
  ctx: Canvas2DContext,
  scene: SyncedScene,
  timeSec: number,
  width: number,
  height: number,
  aspectRatio: AspectRatio,
  scale: number,
  style: VisualStyle,
  theme: Theme,
): void {
  const activeState = getActiveCaptionChunk(scene.words, timeSec);
  if (!activeState) {
    return;
  }

  const palette = THEME_PALETTES[theme];
  const { chunk, activeWordIndex } = activeState;
  const baseFontSize = Math.round((aspectRatio === '16:9' ? 54 : 60) * scale);
  const gap = 18 * scale;
  const safeBottomY = aspectRatio === '9:16' ? height * 0.75 : height * 0.82;

  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';

  const measurements = chunk.words.map((item, idx) => {
    const isActive = idx === activeWordIndex;
    const wordScale = isActive ? 1.15 : 1.0;
    const fontSize = Math.round(baseFontSize * wordScale);
    ctx.font = getStyleCaptionFont(style, fontSize);
    const wordText = item.word.toUpperCase();
    return {
      wordText,
      fontSize,
      isActive,
      width: ctx.measureText(wordText).width,
    };
  });

  // Wrap into 2 lines automatically if horizontal chunk exceeds 88% canvas width
  const maxLineW = width * 0.88;
  const lines: Array<typeof measurements> = [[]];
  let runningW = 0;

  for (const item of measurements) {
    const currentLine = lines[lines.length - 1];
    const extraGap = currentLine.length > 0 ? gap : 0;
    if (currentLine.length > 0 && runningW + extraGap + item.width > maxLineW) {
      lines.push([item]);
      runningW = item.width;
    } else {
      currentLine.push(item);
      runningW += extraGap + item.width;
    }
  }

  const lineHeight = baseFontSize * 1.28;
  const startY = safeBottomY - ((lines.length - 1) * lineHeight) / 2;

  lines.forEach((line, lineIdx) => {
    const totalLineW =
      line.reduce((sum, w) => sum + w.width, 0) +
      Math.max(0, line.length - 1) * gap;
    let cursorX = (width - totalLineW) / 2;
    const y = startY + lineIdx * lineHeight;

    for (const item of line) {
      const centerX = cursorX + item.width / 2;
      ctx.font = getStyleCaptionFont(style, item.fontSize);
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(6, item.fontSize * 0.22);
      ctx.strokeStyle = palette.captionStroke;
      ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
      ctx.shadowBlur = 14 * scale;
      ctx.shadowOffsetY = 4 * scale;

      ctx.strokeText(item.wordText, centerX, y);
      ctx.fillStyle = item.isActive ? palette.captionActive : palette.captionText;
      ctx.fillText(item.wordText, centerX, y);

      cursorX += item.width + gap;
    }
  });

  ctx.restore();
}

function drawTopProgressBar(
  ctx: Canvas2DContext,
  timeSec: number,
  totalDurationSec: number,
  width: number,
  scale: number,
  theme: Theme,
): void {
  const palette = THEME_PALETTES[theme];
  const barH = Math.max(4, Math.round(6 * scale));
  const ratio = totalDurationSec > 0 ? clamp(timeSec / totalDurationSec, 0, 1) : 0;

  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.fillRect(0, 0, width, barH);
  ctx.fillStyle = palette.accent;
  ctx.fillRect(0, 0, width * ratio, barH);
  ctx.restore();
}

function drawAnimatedEndScreen(
  ctx: Canvas2DContext,
  params: {
    width: number;
    height: number;
    scale: number;
    style: VisualStyle;
    theme: Theme;
    title: string;
    ctaText: string;
    localTimeSec: number;
  },
): void {
  const { width, height, scale, style, theme, title, ctaText, localTimeSec } = params;
  const palette = THEME_PALETTES[theme];
  const enter = easeOutCubic(clamp(localTimeSec / 0.4, 0, 1));
  const pulse = 1 + Math.sin(localTimeSec * 5) * 0.035;

  const grad = ctx.createLinearGradient(0, 0, width, height);
  if (theme === 'clean_light') {
    grad.addColorStop(0, '#f8fafc');
    grad.addColorStop(1, '#dbeafe');
  } else if (theme === 'neon' || style === 'neon_cyber') {
    grad.addColorStop(0, '#050314');
    grad.addColorStop(1, '#230b42');
  } else {
    grad.addColorStop(0, '#09090b');
    grad.addColorStop(1, '#271705');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.globalAlpha = enter;
  ctx.translate(width / 2, height * 0.48 + (1 - enter) * 28 * scale);

  const cardW = width * 0.84;
  const cardH = Math.min(height * 0.42, 460 * scale);
  ctx.fillStyle = palette.cardBg;
  drawRoundedRect(ctx, -cardW / 2, -cardH / 2, cardW, cardH, 28 * scale);
  ctx.fill();
  ctx.lineWidth = 4 * scale;
  ctx.strokeStyle = palette.cardBorder;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const subSize = Math.round(30 * scale);
  ctx.font = getStyleHeadingFont(style, subSize);
  ctx.fillStyle = theme === 'clean_light' ? '#334155' : '#d4d4d8';
  const titleLines = wrapLines(ctx, title, cardW * 0.85).slice(0, 2);
  titleLines.forEach((line, i) => {
    ctx.fillText(line, 0, -cardH * 0.24 + i * subSize * 1.25);
  });

  // Pulsing CTA Pill
  const ctaDisplay = (ctaText.trim() || 'Follow for Part 2!').toUpperCase();
  const ctaSize = Math.round(44 * scale);
  ctx.font = getStyleHeadingFont(style, ctaSize);
  const pillW = Math.min(cardW * 0.9, ctx.measureText(ctaDisplay).width + 72 * scale);
  const pillH = ctaSize + 44 * scale;

  ctx.save();
  ctx.translate(0, cardH * 0.14);
  ctx.scale(pulse, pulse);
  ctx.fillStyle = palette.accent;
  drawRoundedRect(ctx, -pillW / 2, -pillH / 2, pillW, pillH, 20 * scale);
  ctx.fill();
  ctx.fillStyle = palette.hookBadgeText;
  ctx.fillText(ctaDisplay, 0, 2 * scale, pillW - 32 * scale);
  ctx.restore();

  ctx.restore();
}

/**
 * Pure deterministic Canvas 2D frame renderer (zero DOM dependencies).
 * Works on both main-thread HTMLCanvasElement and Web Worker OffscreenCanvas.
 */
export function renderFrame(
  ctx: Canvas2DContext,
  timeSec: number,
  options: RenderFrameOptions,
): void {
  const {
    width,
    height,
    title,
    aspectRatio,
    style,
    theme,
    scenes,
    imagesBySceneId,
    visualMode = 'ai_images',
    actingMode = 'auto',
    characterSeed = 1,
    cameraMode = 'director_cuts',
    endScreen,
    cast,
  } = options;
  const palette = THEME_PALETTES[theme];
  const scale = Math.min(width, height) / 1080;

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, width, height);

  if (scenes.length === 0) {
    return;
  }

  const baseEndSec = scenes[scenes.length - 1].endSec;
  const totalDurationSec = computeTotalExportDurationSec(
    scenes,
    baseEndSec,
    endScreen,
  );

  if (endScreen?.enabled && timeSec >= baseEndSec) {
    drawAnimatedEndScreen(ctx, {
      width,
      height,
      scale,
      style,
      theme,
      title,
      ctaText: endScreen.ctaText,
      localTimeSec: timeSec - baseEndSec,
    });
    drawTopProgressBar(ctx, timeSec, totalDurationSec, width, scale, theme);
    return;
  }

  const lookup = findActiveSceneAtTime(scenes, timeSec);
  if (!lookup) {
    return;
  }

  const { scene, prevScene, localTimeSec, sceneDuration, transitionProgress } = lookup;
  const sceneProgress = clamp(localTimeSec / sceneDuration, 0, 1);
  const currentBitmap = lookupImage(imagesBySceneId, scene.id);
  const prevBitmap = prevScene ? lookupImage(imagesBySceneId, prevScene.id) : undefined;

  const traumaTrigger = resolveActiveTraumaTriggerSec(scene, timeSec, localTimeSec);
  const trauma =
    traumaTrigger !== null
      ? evalCameraTrauma(timeSec, traumaTrigger, 1.0)
      : { offsetX: 0, offsetY: 0, angleRad: 0 };
  const hasTrauma =
    trauma.offsetX !== 0 || trauma.offsetY !== 0 || trauma.angleRad !== 0;

  ctx.save();
  if (hasTrauma) {
    // 1.05x overscan prevents any black canvas edges during decaying trauma shake
    ctx.translate(width / 2 + trauma.offsetX * width, height / 2 + trauma.offsetY * height);
    ctx.rotate(trauma.angleRad);
    ctx.scale(1.05, 1.05);
    ctx.translate(-width / 2, -height / 2);
  }

  // 1. Visual layer + transition handling during first 0.35s
  if (transitionProgress < 1 && scene.transition === 'cross_dissolve') {
    if (prevScene) {
      drawSceneVisualLayer(
        ctx,
        prevScene,
        prevBitmap,
        width,
        height,
        scale,
        style,
        theme,
        1,
        prevScene.endSec - prevScene.startSec,
        prevScene.endSec,
        visualMode,
        actingMode,
        characterSeed,
        cameraMode,
        cast,
      );
    }
    ctx.save();
    ctx.globalAlpha = easeInOutQuad(transitionProgress);
    drawSceneVisualLayer(
      ctx,
      scene,
      currentBitmap,
      width,
      height,
      scale,
      style,
      theme,
      sceneProgress,
      localTimeSec,
      timeSec,
      visualMode,
      actingMode,
      characterSeed,
      cameraMode,
      cast,
    );
    ctx.restore();
  } else if (transitionProgress < 1 && scene.transition === 'whip_pan') {
    const slide = easeOutCubic(transitionProgress);
    if (prevScene) {
      ctx.save();
      ctx.translate(-slide * width, 0);
      drawSceneVisualLayer(
        ctx,
        prevScene,
        prevBitmap,
        width,
        height,
        scale,
        style,
        theme,
        1,
        prevScene.endSec - prevScene.startSec,
        prevScene.endSec,
        visualMode,
        actingMode,
        characterSeed,
        cameraMode,
        cast,
      );
      ctx.restore();
    }
    ctx.save();
    ctx.translate((1 - slide) * width, 0);
    drawSceneVisualLayer(
      ctx,
      scene,
      currentBitmap,
      width,
      height,
      scale,
      style,
      theme,
      sceneProgress,
      localTimeSec,
      timeSec,
      visualMode,
      actingMode,
      characterSeed,
      cameraMode,
      cast,
    );
    ctx.restore();
    drawWhipPanMotionStreaks(ctx, width, height, transitionProgress, scale);
  } else {
    drawSceneVisualLayer(
      ctx,
      scene,
      currentBitmap,
      width,
      height,
      scale,
      style,
      theme,
      sceneProgress,
      localTimeSec,
      timeSec,
      visualMode,
      actingMode,
      characterSeed,
      cameraMode,
      cast,
    );

    if (transitionProgress < 1 && scene.transition === 'flash_cut') {
      const flashAlpha = clamp(1 - transitionProgress / 0.55, 0, 1) * 0.55;
      if (flashAlpha > 0.01) {
        ctx.save();
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = flashAlpha;
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
      }
    }
  }

  // 2. Style grading & caption legibility vignette
  drawStyleGrading(ctx, width, height, style, scale);
  ctx.restore(); // Close optional camera trauma frame transform before crisp HUD/captions

  // 2b. Explainer layouts (number, bars, list, flow, quote) + Horror overlays + Pixel HUD
  drawExplainerLayout(
    ctx,
    scene,
    timeSec,
    localTimeSec,
    sceneDuration,
    width,
    height,
    scale,
    style,
    theme,
  );
  drawHorrorOverlays(ctx, scene, timeSec, localTimeSec, width, height, scale);
  if (scene.hudBadge) {
    drawPixelHudBadge(ctx, scene.hudBadge, localTimeSec, width, scale);
  }

  // 3. Hook / Stat / Quote overlay cards
  drawOverlayCards(ctx, lookup, title, width, height, scale, style, theme);

  // 4. High-retention karaoke captions
  drawKaraokeCaptions(
    ctx,
    scene,
    timeSec,
    width,
    height,
    aspectRatio,
    scale,
    style,
    theme,
  );

  // 5. Top retention progress bar
  drawTopProgressBar(ctx, timeSec, totalDurationSec, width, scale, theme);
}
