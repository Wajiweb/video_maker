import type {
  SceneSetting,
  Theme,
  VisualStyle,
  WeatherType,
} from '../types/script';
import type { SyncedScene } from '../types/timeline';
import { createRoughGenerator, drawRoughDrawable } from './roughCanvas';

export const WHITEBOARD_INK_REVEAL_SEC = 0.7;

export type ProceduralCanvas2DContext =
  | CanvasRenderingContext2D
  | OffscreenCanvasRenderingContext2D;

export interface ProceduralWorldOptions {
  width: number;
  height: number;
  scale: number;
  scene: SyncedScene;
  style: VisualStyle;
  theme: Theme;
  timeSec: number;
  localTimeSec?: number;
  sceneProgress: number;
  cameraOffsetXFrac: number;
  cameraZoom: number;
}

const SETTING_KEYWORDS: Array<{ setting: SceneSetting; pattern: RegExp }> = [
  {
    setting: 'ocean',
    pattern:
      /\b(ocean|sea|water|wave|waves|submarine|hydrophone|whale|ship|boat|glacier|iceberg|abyss|beach|coast|river|underwater|sonar|marine)\b/i,
  },
  {
    setting: 'office',
    pattern:
      /\b(office|desk|cubicle|laptop|computer|boardroom|meeting|corporate|server|workplace|monitor|lab|control room)\b/i,
  },
  {
    setting: 'city',
    pattern:
      /\b(city|street|building|skyscraper|urban|downtown|traffic|alley|tower|metro|subway|bridge|skyline|town)\b/i,
  },
  {
    setting: 'forest',
    pattern:
      /\b(forest|tree|trees|woods|jungle|pine|leaves|camp|trail|cabin|mountain|meadow|wilderness|park)\b/i,
  },
  {
    setting: 'room',
    pattern:
      /\b(room|bedroom|living room|kitchen|house|home|apartment|couch|sofa|bed|door|hallway|indoors)\b/i,
  },
  {
    setting: 'desert',
    pattern:
      /\b(desert|sand|dune|dunes|cactus|canyon|oasis|sahara|arid|pyramid|pyramids)\b/i,
  },
  {
    setting: 'stage',
    pattern:
      /\b(stage|spotlight|theater|concert|microphone|podium|arena|curtain|crowd|audience)\b/i,
  },
  {
    setting: 'night_sky',
    pattern:
      /\b(night|moon|star|stars|galaxy|space|planet|cosmos|midnight|eclipse|constellation|comet|twilight)\b/i,
  },
];

export function inferSceneSetting(
  visualPrompt: string,
  narration: string,
): SceneSetting {
  const combined = `${visualPrompt} ${narration}`;
  for (const entry of SETTING_KEYWORDS) {
    if (entry.pattern.test(combined)) {
      return entry.setting;
    }
  }
  return 'abstract';
}

export function inferSceneWeather(
  visualPrompt: string,
  narration: string,
  style: VisualStyle,
  setting: SceneSetting,
): WeatherType {
  const combined = `${visualPrompt} ${narration}`;
  if (/\b(rain|storm|drizzle|thunder|downpour|monsoon)\b/i.test(combined)) {
    return 'rain';
  }
  if (/\b(snow|blizzard|frost|winter|ice|glacier|icequake|freezing)\b/i.test(combined)) {
    return 'snow';
  }
  if (/\b(fire|flame|ember|embers|spark|burn|inferno|volcano|explosion|ash)\b/i.test(combined)) {
    return 'embers';
  }
  if (/\b(fog|mist|haze|smoke|eerie|ghost|haunted)\b/i.test(combined) || style === 'horror') {
    return 'fog';
  }
  if (setting === 'night_sky' || /\b(star|stars|galaxy|cosmos|midnight)\b/i.test(combined)) {
    return 'stars';
  }
  return 'none';
}

function hash01(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

interface WorldPalette {
  skyTop: string;
  skyBottom: string;
  farLayer: string;
  midLayer: string;
  nearLayer: string;
  accent: string;
  litWindow: string;
  outline: string;
}

function getWorldPalette(
  setting: SceneSetting,
  style: VisualStyle,
  theme: Theme,
): WorldPalette {
  if (style === 'whiteboard_sketch') {
    return {
      skyTop: '#fbf7ee',
      skyBottom: '#f2ead9',
      farLayer: '#d6cbb8',
      midLayer: '#94a3b8',
      nearLayer: '#1e293b',
      accent: '#2563eb',
      litWindow: '#fde047',
      outline: '#18181b',
    };
  }

  if (style === 'stick_figure') {
    return {
      skyTop: '#f8fafc',
      skyBottom: '#e2e8f0',
      farLayer: '#cbd5e1',
      midLayer: '#94a3b8',
      nearLayer: '#334155',
      accent: '#ef4444',
      litWindow: '#facc15',
      outline: '#0f172a',
    };
  }

  if (style === 'neon_cyber') {
    return {
      skyTop: '#050314',
      skyBottom: '#230b42',
      farLayer: '#1b1145',
      midLayer: '#120a2e',
      nearLayer: '#070418',
      accent: '#22d3ee',
      litWindow: '#f472b6',
      outline: '#22d3ee',
    };
  }

  if (style === 'horror') {
    return {
      skyTop: '#040609',
      skyBottom: '#1c1014',
      farLayer: '#11131a',
      midLayer: '#1b1d26',
      nearLayer: '#09090d',
      accent: '#dc2626',
      litWindow: '#fca5a5',
      outline: '#000000',
    };
  }

  if (style === 'chalkboard') {
    return {
      skyTop: '#132a1e',
      skyBottom: '#0c1c14',
      farLayer: '#1a3b2a',
      midLayer: '#143022',
      nearLayer: '#0a1610',
      accent: '#fde047',
      litWindow: '#f8fafc',
      outline: '#e2e8f0',
    };
  }

  if (style === 'glow_sketch') {
    return {
      skyTop: '#04060b',
      skyBottom: '#0e1324',
      farLayer: '#151c33',
      midLayer: '#0f1426',
      nearLayer: '#060811',
      accent: '#fbbf24',
      litWindow: '#fde68a',
      outline: '#fbbf24',
    };
  }

  if (style === 'pixel_art') {
    return {
      skyTop: '#1e1b4b',
      skyBottom: '#312e81',
      farLayer: '#4338ca',
      midLayer: '#15803d',
      nearLayer: '#14532d',
      accent: '#facc15',
      litWindow: '#38bdf8',
      outline: '#09090b',
    };
  }

  if (style === 'mythology') {
    return {
      skyTop: '#2a0800',
      skyBottom: '#7c2d12',
      farLayer: '#9a3412',
      midLayer: '#451a03',
      nearLayer: '#270e02',
      accent: '#fbbf24',
      litWindow: '#fef08a',
      outline: '#fbbf24',
    };
  }

  if (theme === 'clean_light' && style !== 'comic') {
    return {
      skyTop: setting === 'desert' ? '#fde68a' : '#bae6fd',
      skyBottom: setting === 'desert' ? '#fdba74' : '#e0f2fe',
      farLayer: '#94a3b8',
      midLayer: '#64748b',
      nearLayer: '#334155',
      accent: '#2563eb',
      litWindow: '#fef08a',
      outline: '#0f172a',
    };
  }

  switch (setting) {
    case 'desert':
      return {
        skyTop: '#451a03',
        skyBottom: '#d97706',
        farLayer: '#b45309',
        midLayer: '#92400e',
        nearLayer: '#451a03',
        accent: '#fbbf24',
        litWindow: '#fef3c7',
        outline: '#1c0a00',
      };
    case 'forest':
      return {
        skyTop: '#06202a',
        skyBottom: '#134e4a',
        farLayer: '#115e59',
        midLayer: '#064e3b',
        nearLayer: '#022c22',
        accent: theme === 'neon' ? '#22d3ee' : '#34d399',
        litWindow: '#fde68a',
        outline: '#03130f',
      };
    case 'ocean':
      return {
        skyTop: '#082f49',
        skyBottom: '#0369a1',
        farLayer: '#0c4a6e',
        midLayer: '#075985',
        nearLayer: '#042f4b',
        accent: theme === 'neon' ? '#38bdf8' : '#fbbf24',
        litWindow: '#e0f2fe',
        outline: '#020617',
      };
    case 'room':
    case 'office':
      return {
        skyTop: '#0f172a',
        skyBottom: '#1e293b',
        farLayer: '#334155',
        midLayer: '#1e293b',
        nearLayer: '#0f172a',
        accent: theme === 'neon' ? '#22d3ee' : '#f59e0b',
        litWindow: '#fde68a',
        outline: '#020617',
      };
    case 'stage':
      return {
        skyTop: '#09090b',
        skyBottom: '#27123a',
        farLayer: '#3b0764',
        midLayer: '#1e1b4b',
        nearLayer: '#09090b',
        accent: theme === 'neon' ? '#f472b6' : '#fbbf24',
        litWindow: '#fef08a',
        outline: '#000000',
      };
    default:
      return {
        skyTop: theme === 'neon' ? '#050816' : '#0b1021',
        skyBottom: theme === 'neon' ? '#1e1b4b' : '#1e293b',
        farLayer: '#1e293b',
        midLayer: '#111827',
        nearLayer: '#09090b',
        accent: theme === 'neon' ? '#22d3ee' : '#f59e0b',
        litWindow: '#fde047',
        outline: '#020617',
      };
  }
}

function applyLayerStyle(
  ctx: ProceduralCanvas2DContext,
  style: VisualStyle,
  scale: number,
  outlineColor: string,
  withFill = true,
  withStroke = true,
): void {
  if (style === 'paper_cutout') {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.48)';
    ctx.shadowBlur = 18 * scale;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 8 * scale;
  } else {
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
  }

  if (withFill) {
    ctx.fill();
  }

  if (withStroke && (style === 'comic' || style === 'paper_cutout')) {
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.lineJoin = 'round';
    ctx.lineWidth = (style === 'comic' ? 4.5 : 1.5) * scale;
    ctx.strokeStyle =
      style === 'paper_cutout' ? 'rgba(255, 255, 255, 0.14)' : outlineColor;
    ctx.stroke();
  }
}

function drawComicHalftoneCorners(
  ctx: ProceduralCanvas2DContext,
  width: number,
  height: number,
  scale: number,
  color: string,
): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.16;
  const step = Math.max(14, Math.round(24 * scale));
  const maxY = height * 0.28;
  for (let y = step; y < maxY; y += step) {
    const t = 1 - y / maxY;
    const radius = Math.max(1.5, 4.5 * scale * t);
    for (let x = step; x < width; x += step) {
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawWeatherParticles(
  ctx: ProceduralCanvas2DContext,
  weather: WeatherType,
  width: number,
  height: number,
  scale: number,
  timeSec: number,
  accent: string,
): void {
  if (weather === 'none') return;

  ctx.save();

  if (weather === 'stars') {
    const count = 48;
    for (let i = 0; i < count; i += 1) {
      const x = hash01(i * 11.3) * width;
      const y = hash01(i * 23.7) * height * 0.65;
      const twinkle = 0.35 + 0.65 * Math.abs(Math.sin(timeSec * (1.5 + hash01(i) * 2) + i));
      const r = (1.5 + hash01(i * 5.1) * 2.5) * scale;
      ctx.globalAlpha = twinkle;
      ctx.fillStyle = i % 5 === 0 ? accent : '#f8fafc';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (weather === 'rain') {
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.55)';
    ctx.lineWidth = Math.max(1.2, 2 * scale);
    const count = 64;
    for (let i = 0; i < count; i += 1) {
      const speed = 780 + hash01(i * 3.7) * 360;
      const xBase = hash01(i * 17.9) * width;
      const y = ((hash01(i * 29.1) * height + timeSec * speed) % (height + 80)) - 40;
      const x = (xBase - timeSec * 110) % width;
      const wrappedX = x < 0 ? x + width : x;
      const len = (20 + hash01(i * 7.3) * 18) * scale;
      ctx.beginPath();
      ctx.moveTo(wrappedX, y);
      ctx.lineTo(wrappedX - 6 * scale, y + len);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (weather === 'snow') {
    ctx.fillStyle = 'rgba(248, 250, 252, 0.85)';
    const count = 45;
    for (let i = 0; i < count; i += 1) {
      const speed = 60 + hash01(i * 4.3) * 75;
      const y = ((hash01(i * 13.7) * height + timeSec * speed) % (height + 20)) - 10;
      const drift = Math.sin(timeSec * 1.4 + i) * 24 * scale;
      const x = (hash01(i * 31.1) * width + drift + width) % width;
      const r = (2.5 + hash01(i * 8.9) * 3.5) * scale;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (weather === 'embers') {
    const count = 36;
    for (let i = 0; i < count; i += 1) {
      const speed = 95 + hash01(i * 6.1) * 110;
      const yProgress = (hash01(i * 19.3) * height + timeSec * speed) % (height + 40);
      const y = height + 20 - yProgress;
      const sway = Math.sin(timeSec * 3 + i * 1.7) * 28 * scale;
      const x = (hash01(i * 41.3) * width + sway + width) % width;
      const r = (2 + hash01(i * 2.9) * 3.2) * scale;
      ctx.globalAlpha = 0.65 + 0.35 * Math.sin(timeSec * 6 + i);
      ctx.fillStyle = i % 2 === 0 ? '#fb923c' : '#fde047';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  // fog
  for (let i = 0; i < 4; i += 1) {
    const driftX = Math.sin(timeSec * 0.35 + i * 1.5) * width * 0.12;
    const cx = width * (0.2 + i * 0.22) + driftX;
    const cy = height * (0.58 + (i % 2) * 0.15);
    const rad = Math.max(width, height) * 0.42;
    const fogGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
    fogGrad.addColorStop(0, 'rgba(203, 213, 225, 0.16)');
    fogGrad.addColorStop(1, 'rgba(203, 213, 225, 0)');
    ctx.fillStyle = fogGrad;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.restore();
}

function drawCityWorld(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
  pal: WorldPalette,
): void {
  const { width, height, scale, style, cameraOffsetXFrac } = opts;
  const px = cameraOffsetXFrac * width;

  // Moon / glowing orb
  ctx.save();
  ctx.fillStyle = pal.accent;
  ctx.globalAlpha = 0.85;
  ctx.beginPath();
  ctx.arc(width * 0.78 + px * 0.15, height * 0.18, 58 * scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const layers = [
    { count: 9, baseH: 0.46, color: pal.farLayer, parallax: 0.25, windows: false },
    { count: 7, baseH: 0.34, color: pal.midLayer, parallax: 0.55, windows: true },
    { count: 5, baseH: 0.22, color: pal.nearLayer, parallax: 0.85, windows: true },
  ];

  layers.forEach((layer, layerIdx) => {
    const stepW = (width * 1.3) / layer.count;
    const startX = -width * 0.15 + px * layer.parallax;
    for (let i = 0; i < layer.count; i += 1) {
      const bH = height * (layer.baseH + hash01(i * 9 + layerIdx * 31) * 0.16);
      const bx = startX + i * stepW;
      const bw = stepW * 0.94;
      const by = height - bH;

      ctx.save();
      ctx.fillStyle = layer.color;
      ctx.beginPath();
      ctx.rect(bx, by, bw, bH);
      applyLayerStyle(ctx, style, scale, pal.outline);

      if (layer.windows) {
        const cols = 3;
        const rows = Math.max(3, Math.floor(bH / (48 * scale)));
        const winW = bw * 0.16;
        const winH = 14 * scale;
        ctx.fillStyle = pal.litWindow;
        for (let r = 0; r < rows; r += 1) {
          for (let c = 0; c < cols; c += 1) {
            if (hash01(i * 13 + r * 7 + c * 3 + layerIdx) > 0.45) {
              ctx.globalAlpha = layerIdx === 1 ? 0.35 : 0.7;
              ctx.fillRect(
                bx + bw * (0.16 + c * 0.26),
                by + 24 * scale + r * 34 * scale,
                winW,
                winH,
              );
            }
          }
        }
      }
      ctx.restore();
    }
  });
}

function drawForestWorld(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
  pal: WorldPalette,
): void {
  const { width, height, scale, style, cameraOffsetXFrac } = opts;
  const px = cameraOffsetXFrac * width;

  // Distant hills
  ctx.save();
  ctx.fillStyle = pal.farLayer;
  ctx.beginPath();
  ctx.moveTo(-width * 0.2, height);
  ctx.lineTo(-width * 0.2, height * 0.56);
  ctx.quadraticCurveTo(width * 0.25 + px * 0.2, height * 0.4, width * 0.55 + px * 0.2, height * 0.55);
  ctx.quadraticCurveTo(width * 0.85 + px * 0.2, height * 0.42, width * 1.2, height * 0.58);
  ctx.lineTo(width * 1.2, height);
  ctx.closePath();
  applyLayerStyle(ctx, style, scale, pal.outline);
  ctx.restore();

  // Two parallax tree tiers
  [
    { count: 10, baseY: 0.72, h: 0.26, color: pal.midLayer, parallax: 0.45 },
    { count: 7, baseY: 0.85, h: 0.32, color: pal.nearLayer, parallax: 0.8 },
  ].forEach((tier, tIdx) => {
    const step = (width * 1.3) / tier.count;
    for (let i = 0; i < tier.count; i += 1) {
      const cx = -width * 0.15 + i * step + px * tier.parallax;
      const treeH = height * (tier.h + hash01(i * 5 + tIdx * 19) * 0.08);
      const baseLine = height * tier.baseY;
      const halfW = step * 0.52;

      ctx.save();
      ctx.fillStyle = tier.color;
      ctx.beginPath();
      ctx.moveTo(cx, baseLine - treeH);
      ctx.lineTo(cx + halfW, baseLine);
      ctx.lineTo(cx - halfW, baseLine);
      ctx.closePath();
      applyLayerStyle(ctx, style, scale, pal.outline);
      ctx.restore();
    }
  });

  // Ground
  ctx.save();
  ctx.fillStyle = pal.nearLayer;
  ctx.fillRect(0, height * 0.76, width, height * 0.24);
  ctx.restore();
}

function drawOceanWorld(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
  pal: WorldPalette,
): void {
  const { width, height, scale, style, timeSec, cameraOffsetXFrac } = opts;
  const px = cameraOffsetXFrac * width;

  // Horizon moon/sun
  ctx.save();
  ctx.fillStyle = pal.accent;
  ctx.globalAlpha = 0.85;
  ctx.beginPath();
  ctx.arc(width * 0.5 + px * 0.2, height * 0.42, 74 * scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Animated wave layers
  const waveTiers = [
    { yFrac: 0.52, amp: 14, freq: 0.008, speed: 1.4, color: pal.farLayer },
    { yFrac: 0.62, amp: 20, freq: 0.011, speed: -2.0, color: pal.midLayer },
    { yFrac: 0.74, amp: 26, freq: 0.013, speed: 2.6, color: pal.nearLayer },
  ];

  waveTiers.forEach((tier, idx) => {
    ctx.save();
    ctx.fillStyle = tier.color;
    ctx.beginPath();
    ctx.moveTo(-20, height + 20);
    const baseY = height * tier.yFrac;
    for (let x = -20; x <= width + 20; x += 24) {
      const y =
        baseY +
        Math.sin(x * tier.freq + timeSec * tier.speed + idx) * tier.amp * scale;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(width + 20, height + 20);
    ctx.closePath();
    applyLayerStyle(ctx, style, scale, pal.outline);
    ctx.restore();
  });
}

function drawRoomOrOfficeWorld(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
  pal: WorldPalette,
  isOffice: boolean,
): void {
  const { width, height, scale, style, cameraOffsetXFrac } = opts;
  const px = cameraOffsetXFrac * width * 0.35;

  // Back wall & floor
  ctx.save();
  ctx.fillStyle = pal.midLayer;
  ctx.fillRect(0, 0, width, height * 0.74);
  ctx.fillStyle = pal.nearLayer;
  ctx.fillRect(0, height * 0.74, width, height * 0.26);

  // Window showing outside sky
  const winW = width * 0.36;
  const winH = height * 0.26;
  const winX = width * 0.5 - winW / 2 + px;
  const winY = height * 0.16;

  ctx.fillStyle = pal.skyTop;
  ctx.beginPath();
  ctx.rect(winX, winY, winW, winH);
  applyLayerStyle(ctx, style, scale, pal.outline);

  // Window frame crossbars
  ctx.strokeStyle = pal.farLayer;
  ctx.lineWidth = 6 * scale;
  ctx.strokeRect(winX, winY, winW, winH);
  ctx.beginPath();
  ctx.moveTo(winX + winW / 2, winY);
  ctx.lineTo(winX + winW / 2, winY + winH);
  ctx.moveTo(winX, winY + winH / 2);
  ctx.lineTo(winX + winW, winY + winH / 2);
  ctx.stroke();

  // Desk / couch silhouette
  ctx.fillStyle = pal.farLayer;
  const propW = width * (isOffice ? 0.52 : 0.6);
  const propH = height * (isOffice ? 0.14 : 0.16);
  const propX = width * 0.5 - propW / 2 + px * 1.4;
  const propY = height * 0.64;
  ctx.beginPath();
  ctx.rect(propX, propY, propW, propH);
  applyLayerStyle(ctx, style, scale, pal.outline);

  if (isOffice) {
    // Glowing monitor on desk
    ctx.fillStyle = pal.accent;
    ctx.globalAlpha = 0.8;
    ctx.fillRect(
      propX + propW * 0.35,
      propY - 58 * scale,
      propW * 0.3,
      48 * scale,
    );
  }
  ctx.restore();
}

function drawDesertWorld(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
  pal: WorldPalette,
): void {
  const { width, height, scale, style, cameraOffsetXFrac } = opts;
  const px = cameraOffsetXFrac * width;

  // Giant desert sun
  ctx.save();
  ctx.fillStyle = pal.accent;
  ctx.beginPath();
  ctx.arc(width * 0.5 + px * 0.15, height * 0.32, 92 * scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Sweeping dunes
  [
    { y: 0.54, peak: 0.44, color: pal.farLayer, parallax: 0.25 },
    { y: 0.68, peak: 0.57, color: pal.midLayer, parallax: 0.55 },
    { y: 0.8, peak: 0.72, color: pal.nearLayer, parallax: 0.85 },
  ].forEach((dune, idx) => {
    ctx.save();
    ctx.fillStyle = dune.color;
    ctx.beginPath();
    ctx.moveTo(-40, height + 20);
    ctx.lineTo(-40, height * dune.y);
    ctx.quadraticCurveTo(
      width * (idx % 2 === 0 ? 0.35 : 0.68) + px * dune.parallax,
      height * dune.peak,
      width + 40,
      height * dune.y,
    );
    ctx.lineTo(width + 40, height + 20);
    ctx.closePath();
    applyLayerStyle(ctx, style, scale, pal.outline);
    ctx.restore();
  });
}

function drawStageWorld(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
  pal: WorldPalette,
): void {
  const { width, height, scale, style, timeSec } = opts;

  ctx.save();
  // Stage floor
  ctx.fillStyle = pal.nearLayer;
  ctx.beginPath();
  ctx.rect(0, height * 0.72, width, height * 0.28);
  applyLayerStyle(ctx, style, scale, pal.outline);

  // Sweeping spotlights
  [-1, 1].forEach((dir, idx) => {
    const sway = Math.sin(timeSec * 1.2 + idx * 1.4) * width * 0.1;
    const topX = width * (dir < 0 ? 0.22 : 0.78);
    const botX = width * 0.5 + sway;
    ctx.globalAlpha = 0.2;
    ctx.fillStyle = pal.accent;
    ctx.beginPath();
    ctx.moveTo(topX, 0);
    ctx.lineTo(botX - width * 0.22, height * 0.82);
    ctx.lineTo(botX + width * 0.22, height * 0.82);
    ctx.closePath();
    ctx.fill();
  });
  ctx.restore();
}

function drawNightSkyOrAbstractWorld(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
  pal: WorldPalette,
  isNightSky: boolean,
): void {
  const { width, height, scale, style, sceneProgress, cameraOffsetXFrac } = opts;
  const px = cameraOffsetXFrac * width;

  if (isNightSky) {
    ctx.save();
    ctx.fillStyle = '#fef3c7';
    ctx.beginPath();
    ctx.arc(width * 0.74 + px * 0.2, height * 0.2, 54 * scale, 0, Math.PI * 2);
    ctx.fill();

    // Rolling hills
    ctx.fillStyle = pal.nearLayer;
    ctx.beginPath();
    ctx.moveTo(-20, height);
    ctx.lineTo(-20, height * 0.72);
    ctx.quadraticCurveTo(width * 0.5 + px * 0.5, height * 0.62, width + 20, height * 0.74);
    ctx.lineTo(width + 20, height);
    ctx.closePath();
    applyLayerStyle(ctx, style, scale, pal.outline);
    ctx.restore();
    return;
  }

  // Abstract layered geometric stage
  ctx.save();
  ctx.globalAlpha = 0.24;
  const cx = width * 0.5 + Math.sin(sceneProgress * Math.PI) * 35 * scale + px * 0.4;
  const cy = height * 0.42;
  const rad = Math.max(width, height) * 0.44;
  const orb = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
  orb.addColorStop(0, pal.accent);
  orb.addColorStop(1, 'transparent');
  ctx.fillStyle = orb;
  ctx.fillRect(0, 0, width, height);

  ctx.globalAlpha = 0.14;
  ctx.strokeStyle = pal.accent;
  ctx.lineWidth = 2 * scale;
  for (let i = 1; i <= 3; i += 1) {
    ctx.beginPath();
    ctx.arc(cx, cy, i * 130 * scale, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

function drawComicSpeedLines(
  ctx: ProceduralCanvas2DContext,
  width: number,
  height: number,
  scale: number,
  timeSec: number,
  color: string,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.22;
  const cx = width / 2;
  const cy = height * 0.48;
  const outer = Math.hypot(width, height) * 0.65;
  const inner = Math.min(width, height) * 0.34;
  const count = 26;
  const rotOffset = Math.sin(timeSec * 8) * 0.04;

  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2 + rotOffset;
    const lenJitter = 0.85 + hash01(i * 19.3) * 0.25;
    ctx.lineWidth = (2 + hash01(i * 7.1) * 4) * scale;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * inner * lenJitter, cy + Math.sin(angle) * inner * lenJitter);
    ctx.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer);
    ctx.stroke();
  }
  ctx.restore();
}

function drawNeonCyberBackdrop(
  ctx: ProceduralCanvas2DContext,
  width: number,
  height: number,
  scale: number,
  timeSec: number,
): void {
  const horizonY = height * 0.56;

  // Retro synthwave sun with scanline stripes
  ctx.save();
  const sunR = Math.min(width, height) * 0.17;
  const sunGrad = ctx.createLinearGradient(0, horizonY - sunR, 0, horizonY + sunR * 0.2);
  sunGrad.addColorStop(0, '#fde047');
  sunGrad.addColorStop(0.5, '#f472b6');
  sunGrad.addColorStop(1, '#7c3aed');
  ctx.fillStyle = sunGrad;
  ctx.beginPath();
  ctx.arc(width / 2, horizonY - sunR * 0.15, sunR, Math.PI, Math.PI * 2);
  ctx.fill();

  // Horizontal grid floor receding into horizon
  ctx.fillStyle = '#070418';
  ctx.fillRect(0, horizonY, width, height - horizonY);

  ctx.strokeStyle = '#22d3ee';
  ctx.lineWidth = Math.max(1.5, 2 * scale);
  ctx.globalAlpha = 0.55;

  // Perspective rays
  const rayCount = 12;
  for (let i = -rayCount; i <= rayCount; i += 1) {
    const xBottom = width / 2 + i * (width * 0.11);
    ctx.beginPath();
    ctx.moveTo(width / 2, horizonY);
    ctx.lineTo(xBottom, height);
    ctx.stroke();
  }

  // Animated scrolling horizontal grid bars
  const scroll = (timeSec * 0.65) % 1;
  ctx.strokeStyle = '#f472b6';
  for (let i = 0; i < 10; i += 1) {
    const t = ((i + scroll) / 10) ** 2;
    const y = horizonY + t * (height - horizonY);
    ctx.globalAlpha = 0.2 + t * 0.65;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // HUD corner brackets
  const pad = 28 * scale;
  const arm = 42 * scale;
  ctx.globalAlpha = 0.8;
  ctx.strokeStyle = '#22d3ee';
  ctx.lineWidth = 3 * scale;
  ctx.beginPath();
  // Top-left
  ctx.moveTo(pad, pad + arm);
  ctx.lineTo(pad, pad);
  ctx.lineTo(pad + arm, pad);
  // Top-right
  ctx.moveTo(width - pad - arm, pad);
  ctx.lineTo(width - pad, pad);
  ctx.lineTo(width - pad, pad + arm);
  // Bottom-left
  ctx.moveTo(pad, height - pad - arm);
  ctx.lineTo(pad, height - pad);
  ctx.lineTo(pad + arm, height - pad);
  // Bottom-right
  ctx.moveTo(width - pad - arm, height - pad);
  ctx.lineTo(width - pad, height - pad);
  ctx.lineTo(width - pad, height - pad - arm);
  ctx.stroke();
  ctx.restore();
}

function drawChalkboardBackdrop(
  ctx: ProceduralCanvas2DContext,
  width: number,
  height: number,
  scale: number,
  timeSec: number,
  sceneId: number,
): void {
  ctx.save();
  const boardGrad = ctx.createRadialGradient(
    width * 0.5,
    height * 0.42,
    40 * scale,
    width * 0.5,
    height * 0.45,
    Math.max(width, height) * 0.72,
  );
  boardGrad.addColorStop(0, '#193828');
  boardGrad.addColorStop(1, '#0b1a12');
  ctx.fillStyle = boardGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle chalk smudges & grid hairlines
  ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
  for (let i = 0; i < 18; i += 1) {
    const cx = hash01(i * 19 + sceneId) * width;
    const cy = hash01(i * 37 + 3) * height * 0.85;
    const r = (24 + hash01(i * 11) * 54) * scale;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Faint geometric chalk doodles in upper corners
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 2 * scale;
  ctx.beginPath();
  ctx.arc(width * 0.14, height * 0.18 + Math.sin(timeSec) * 2 * scale, 26 * scale, 0, Math.PI * 2);
  ctx.stroke();

  // Bottom wooden chalk tray ledge
  const trayY = height * 0.76;
  ctx.fillStyle = '#451a03';
  ctx.fillRect(0, trayY, width, 16 * scale);
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(width * 0.18, trayY - 5 * scale, 34 * scale, 6 * scale);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(width * 0.24, trayY - 5 * scale, 42 * scale, 6 * scale);
  ctx.restore();
}

function drawGlowSketchBackdrop(
  ctx: ProceduralCanvas2DContext,
  width: number,
  height: number,
  scale: number,
  timeSec: number,
): void {
  ctx.save();
  const radial = ctx.createRadialGradient(
    width * 0.5,
    height * 0.44,
    20 * scale,
    width * 0.5,
    height * 0.44,
    Math.max(width, height) * 0.68,
  );
  radial.addColorStop(0, 'rgba(251, 191, 36, 0.12)');
  radial.addColorStop(0.55, 'rgba(15, 23, 42, 0.45)');
  radial.addColorStop(1, 'rgba(4, 6, 11, 0.96)');
  ctx.fillStyle = radial;
  ctx.fillRect(0, 0, width, height);

  // Subtle orbiting golden dust motes
  for (let i = 0; i < 20; i += 1) {
    const x = hash01(i * 41 + 5) * width;
    const y =
      ((hash01(i * 13 + 7) * height - timeSec * 16 * scale) % height + height) %
      height;
    const rad = (1.5 + hash01(i * 23) * 2.5) * scale;
    ctx.fillStyle = 'rgba(251, 191, 36, 0.38)';
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawPixelArtWorld(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
): void {
  const { width, height, scale, scene, timeSec } = opts;
  const biome = scene.worldBiome ?? 'forest';
  const block = Math.max(8, Math.round(16 * scale));
  const horizonY = Math.round((height * 0.68) / block) * block;

  const biomePalettes = {
    forest: { sky1: '#1d4ed8', sky2: '#38bdf8', ground: '#15803d', top: '#22c55e', accent: '#fde047' },
    desert: { sky1: '#9a3412', sky2: '#fb923c', ground: '#b45309', top: '#f59e0b', accent: '#fef08a' },
    snow: { sky1: '#0f172a', sky2: '#334155', ground: '#cbd5e1', top: '#f8fafc', accent: '#7dd3fc' },
    cave: { sky1: '#09090b', sky2: '#1f2937', ground: '#374151', top: '#4b5563', accent: '#a855f7' },
    cyber: { sky1: '#090418', sky2: '#3b0764', ground: '#0f172a', top: '#22d3ee', accent: '#f472b6' },
    space: { sky1: '#020617', sky2: '#0f172a', ground: '#1e293b', top: '#6366f1', accent: '#facc15' },
  };
  const bp = biomePalettes[biome];

  ctx.save();
  ctx.fillStyle = bp.sky1;
  ctx.fillRect(0, 0, width, horizonY * 0.55);
  ctx.fillStyle = bp.sky2;
  ctx.fillRect(0, horizonY * 0.55, width, horizonY * 0.45);

  // Pixel stars / clouds
  for (let i = 0; i < 14; i += 1) {
    const px =
      Math.round(((hash01(i * 29) * width + timeSec * 14 * scale) % width) / block) *
      block;
    const py = Math.round((hash01(i * 17) * horizonY * 0.55) / block) * block;
    ctx.fillStyle = i % 3 === 0 ? bp.accent : 'rgba(255,255,255,0.65)';
    ctx.fillRect(px, py, block * (biome === 'forest' ? 3 : 1), block);
  }

  // Pixel terrain blocks
  ctx.fillStyle = bp.ground;
  ctx.fillRect(0, horizonY, width, height - horizonY);
  ctx.fillStyle = bp.top;
  ctx.fillRect(0, horizonY, width, block * 2);

  // Stepped pixel hills / pillars
  for (let i = 0; i < 6; i += 1) {
    const x = Math.round(((i * width) / 5) / block) * block;
    const h = (2 + (i % 3)) * block * 2;
    ctx.fillStyle = bp.ground;
    ctx.fillRect(x, horizonY - h, block * 4, h);
    ctx.fillStyle = bp.top;
    ctx.fillRect(x, horizonY - h, block * 4, block);
  }
  ctx.restore();
}

function drawMythologyWorldAndProps(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
): void {
  const { width, height, scale, scene, timeSec } = opts;
  const cx = width * 0.5;
  const stageY = height * 0.64;

  ctx.save();
  // Celestial temple arch & spinning mandala rays
  const rayCx = cx;
  const rayCy = height * 0.34;
  ctx.save();
  ctx.translate(rayCx, rayCy);
  ctx.rotate(timeSec * 0.12);
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.18)';
  ctx.lineWidth = 3 * scale;
  for (let r = 0; r < 12; r += 1) {
    const a = (r * Math.PI) / 6;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 60 * scale, Math.sin(a) * 60 * scale);
    ctx.lineTo(Math.cos(a) * 320 * scale, Math.sin(a) * 320 * scale);
    ctx.stroke();
  }
  ctx.restore();

  const props = scene.props ?? [];

  if (props.includes('mountain')) {
    ctx.fillStyle = '#431407';
    ctx.beginPath();
    ctx.moveTo(0, stageY);
    ctx.lineTo(width * 0.25, height * 0.36);
    ctx.lineTo(width * 0.52, stageY);
    ctx.lineTo(width * 0.78, height * 0.4);
    ctx.lineTo(width, stageY);
    ctx.closePath();
    ctx.fill();
  }

  if (props.includes('sheshnaag')) {
    // Stylized 5-hood golden-navy serpent canopy behind central deity
    ctx.fillStyle = '#1e1b4b';
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2.5 * scale;
    for (let h = -2; h <= 2; h += 1) {
      const hx = cx + h * 46 * scale;
      const hy = stageY - 220 * scale + Math.abs(h) * 16 * scale;
      ctx.beginPath();
      ctx.ellipse(hx, hy, 22 * scale, 34 * scale, h * 0.14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  if (props.includes('throne')) {
    ctx.fillStyle = '#78350f';
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 3 * scale;
    ctx.fillRect(cx - 110 * scale, stageY - 175 * scale, 220 * scale, 185 * scale);
    ctx.strokeRect(cx - 110 * scale, stageY - 175 * scale, 220 * scale, 185 * scale);
  }

  // Stone/gold temple floor
  ctx.fillStyle = '#270e02';
  ctx.fillRect(0, stageY, width, height - stageY);
  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(0, stageY, width, 4 * scale);

  if (props.includes('lotus')) {
    // Sacred lotus pedestal
    for (let p = -3; p <= 3; p += 1) {
      ctx.fillStyle = p % 2 === 0 ? '#f472b6' : '#fb7185';
      ctx.beginPath();
      ctx.ellipse(
        cx + p * 26 * scale,
        stageY + 12 * scale,
        24 * scale,
        14 * scale,
        p * 0.22,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  }

  if (props.includes('havan')) {
    // Sacred fire altar
    const fx = width * 0.22;
    const fy = stageY + 12 * scale;
    ctx.fillStyle = '#78350f';
    ctx.fillRect(fx - 46 * scale, fy, 92 * scale, 28 * scale);
    const flicker = 1 + Math.sin(timeSec * 14) * 0.14;
    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.ellipse(fx, fy - 18 * scale * flicker, 26 * scale, 34 * scale * flicker, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.ellipse(fx, fy - 12 * scale, 13 * scale, 18 * scale * flicker, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  if (props.includes('kalash')) {
    const kx = width * 0.78;
    const ky = stageY + 4 * scale;
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(kx, ky, 22 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#16a34a';
    ctx.beginPath();
    ctx.arc(kx, ky - 24 * scale, 12 * scale, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawRoughSketchWorld(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
  setting: SceneSetting,
  pal: WorldPalette,
  inkProgress: number,
): void {
  const { width, height, scale, style, cameraOffsetXFrac } = opts;
  const px = cameraOffsetXFrac * width * 0.4;
  const seed = opts.scene.id * 97 + (style === 'whiteboard_sketch' ? 13 : 29);
  const gen = createRoughGenerator(seed);
  const stroke = pal.outline;
  const sw = Math.max(2, 3.2 * scale);

  // Subtle ruled notebook lines on whiteboard
  if (style === 'whiteboard_sketch') {
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = Math.max(1, scale);
    const step = 48 * scale;
    for (let y = step; y < height; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Horizon / ground line
  const horizonY = height * 0.68;
  const horizonLine = gen.line(-20, horizonY, width + 20, horizonY, {
    stroke,
    strokeWidth: sw,
    roughness: 1.6,
  });
  drawRoughDrawable(ctx, horizonLine, inkProgress);

  // Setting-specific RoughJS props
  if (setting === 'city') {
    const count = 6;
    const stepW = width / count;
    for (let i = 0; i < count; i += 1) {
      const bH = height * (0.18 + hash01(i * 11 + opts.scene.id) * 0.18);
      const bx = i * stepW + 8 * scale + px * 0.5;
      const bw = stepW - 16 * scale;
      const building = gen.rectangle(bx, horizonY - bH, bw, bH, {
        stroke,
        strokeWidth: sw * 0.9,
        fill: pal.farLayer,
        fillStyle: 'hachure',
        hachureGap: 14 * scale,
        roughness: 1.8,
      });
      drawRoughDrawable(ctx, building, inkProgress);
    }
  } else if (setting === 'forest') {
    for (let i = 0; i < 5; i += 1) {
      const tx = width * (0.12 + i * 0.19) + px * 0.5;
      const th = height * (0.18 + hash01(i * 7) * 0.08);
      const trunk = gen.line(tx, horizonY, tx, horizonY - th * 0.35, {
        stroke,
        strokeWidth: sw * 1.4,
      });
      const canopy = gen.circle(tx, horizonY - th * 0.65, th * 0.65, {
        stroke,
        strokeWidth: sw,
        fill: '#86efac',
        fillStyle: 'hachure',
        hachureGap: 12 * scale,
      });
      drawRoughDrawable(ctx, trunk, inkProgress);
      drawRoughDrawable(ctx, canopy, inkProgress);
    }
  } else if (setting === 'ocean') {
    for (let w = 0; w < 3; w += 1) {
      const y = horizonY + w * 42 * scale;
      const wave = gen.curve(
        [
          [0, y],
          [width * 0.25, y - 16 * scale],
          [width * 0.5, y + 14 * scale],
          [width * 0.75, y - 16 * scale],
          [width, y],
        ],
        { stroke: pal.accent, strokeWidth: sw, roughness: 1.2 },
      );
      drawRoughDrawable(ctx, wave, inkProgress);
    }
  } else if (setting === 'office' || setting === 'room') {
    const win = gen.rectangle(width * 0.32 + px * 0.3, height * 0.15, width * 0.36, height * 0.22, {
      stroke,
      strokeWidth: sw,
      fill: '#bae6fd',
      fillStyle: 'hachure',
      hachureGap: 16 * scale,
    });
    const desk = gen.rectangle(width * 0.22 + px * 0.6, horizonY - 68 * scale, width * 0.56, 68 * scale, {
      stroke,
      strokeWidth: sw,
      fill: pal.farLayer,
      fillStyle: 'cross-hatch',
      hachureGap: 14 * scale,
    });
    drawRoughDrawable(ctx, win, inkProgress);
    drawRoughDrawable(ctx, desk, inkProgress);
  } else if (setting === 'desert') {
    const sun = gen.circle(width * 0.74 + px * 0.2, height * 0.2, 110 * scale, {
      stroke: '#ea580c',
      strokeWidth: sw,
      fill: '#fde047',
      fillStyle: 'hachure',
      hachureGap: 10 * scale,
    });
    const dune = gen.curve(
      [
        [0, horizonY],
        [width * 0.32, horizonY - 85 * scale],
        [width * 0.68, horizonY - 35 * scale],
        [width, horizonY - 70 * scale],
      ],
      { stroke: '#9a3412', strokeWidth: sw },
    );
    drawRoughDrawable(ctx, sun, inkProgress);
    drawRoughDrawable(ctx, dune, inkProgress);
  } else {
    const sunOrOrb = gen.circle(width * 0.76 + px * 0.2, height * 0.2, 96 * scale, {
      stroke: pal.accent,
      strokeWidth: sw,
      fill: pal.litWindow,
      fillStyle: 'hachure',
      hachureGap: 11 * scale,
    });
    drawRoughDrawable(ctx, sunOrOrb, inkProgress);
  }
}

/**
 * Pure Canvas 2D multi-layered parallax world + weather particle renderer (zero DOM).
 */
export function drawProceduralWorld(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
): void {
  const { width, height, scale, scene, style, theme, timeSec, cameraZoom } = opts;
  const setting =
    scene.setting ?? inferSceneSetting(scene.visualPrompt, scene.narration);
  const weather =
    scene.weather ??
    inferSceneWeather(scene.visualPrompt, scene.narration, style, setting);
  const pal = getWorldPalette(setting, style, theme);

  // Sky gradient fill
  const skyGrad = ctx.createLinearGradient(0, 0, 0, height);
  skyGrad.addColorStop(0, pal.skyTop);
  skyGrad.addColorStop(1, pal.skyBottom);
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, width, height);

  if (style === 'whiteboard_sketch' || style === 'stick_figure') {
    const localTime = opts.localTimeSec ?? WHITEBOARD_INK_REVEAL_SEC;
    const inkProgress =
      style === 'whiteboard_sketch'
        ? Math.max(0.08, Math.min(1, localTime / WHITEBOARD_INK_REVEAL_SEC))
        : 1;
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.scale(cameraZoom, cameraZoom);
    ctx.translate(-width / 2, -height / 2);
    drawRoughSketchWorld(ctx, opts, setting, pal, inkProgress);
    ctx.restore();
    drawWeatherParticles(ctx, weather, width, height, scale, timeSec, pal.accent);
    return;
  }

  if (style === 'neon_cyber') {
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.scale(cameraZoom, cameraZoom);
    ctx.translate(-width / 2, -height / 2);
    drawNeonCyberBackdrop(ctx, width, height, scale, timeSec);
    ctx.restore();
    drawWeatherParticles(ctx, weather, width, height, scale, timeSec, pal.accent);
    return;
  }

  if (style === 'chalkboard') {
    drawChalkboardBackdrop(ctx, width, height, scale, timeSec, scene.id);
    drawWeatherParticles(ctx, weather, width, height, scale, timeSec, pal.accent);
    return;
  }

  if (style === 'glow_sketch') {
    drawGlowSketchBackdrop(ctx, width, height, scale, timeSec);
    drawWeatherParticles(ctx, weather, width, height, scale, timeSec, pal.accent);
    return;
  }

  if (style === 'pixel_art') {
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.scale(cameraZoom, cameraZoom);
    ctx.translate(-width / 2, -height / 2);
    drawPixelArtWorld(ctx, opts);
    ctx.restore();
    drawWeatherParticles(ctx, weather, width, height, scale, timeSec, pal.accent);
    return;
  }

  if (style === 'mythology') {
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.scale(cameraZoom, cameraZoom);
    ctx.translate(-width / 2, -height / 2);
    drawMythologyWorldAndProps(ctx, opts);
    ctx.restore();
    drawWeatherParticles(ctx, weather, width, height, scale, timeSec, pal.accent);
    return;
  }

  if (style === 'comic') {
    drawComicHalftoneCorners(ctx, width, height, scale, pal.accent);
    if (scene.type === 'hook' || scene.camera === 'punch_zoom_in') {
      drawComicSpeedLines(ctx, width, height, scale, timeSec, pal.accent);
    }
  }

  // Apply subtle camera zoom around screen center for world geometry
  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.scale(cameraZoom, cameraZoom);
  ctx.translate(-width / 2, -height / 2);

  switch (setting) {
    case 'city':
      drawCityWorld(ctx, opts, pal);
      break;
    case 'forest':
      drawForestWorld(ctx, opts, pal);
      break;
    case 'ocean':
      drawOceanWorld(ctx, opts, pal);
      break;
    case 'room':
      drawRoomOrOfficeWorld(ctx, opts, pal, false);
      break;
    case 'office':
      drawRoomOrOfficeWorld(ctx, opts, pal, true);
      break;
    case 'desert':
      drawDesertWorld(ctx, opts, pal);
      break;
    case 'stage':
      drawStageWorld(ctx, opts, pal);
      break;
    case 'night_sky':
      drawNightSkyOrAbstractWorld(ctx, opts, pal, true);
      break;
    case 'abstract':
      drawNightSkyOrAbstractWorld(ctx, opts, pal, false);
      break;
  }

  ctx.restore();

  // Weather & atmospheric particles in screen space
  drawWeatherParticles(ctx, weather, width, height, scale, timeSec, pal.accent);

  // Volumetric god-rays & time-of-day rim light
  drawVolumetricGodRaysAndRimLight(
    ctx,
    width,
    height,
    scale,
    style,
    setting,
    timeSec,
  );

  // Subtle horror flicker
  if (style === 'horror') {
    const flicker =
      Math.max(0, Math.sin(timeSec * 19.3) * Math.cos(timeSec * 7.1)) * 0.12;
    if (flicker > 0.02) {
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 1)';
      ctx.globalAlpha = flicker;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
  }
}

function drawVolumetricGodRaysAndRimLight(
  ctx: ProceduralCanvas2DContext,
  width: number,
  height: number,
  scale: number,
  style: VisualStyle,
  setting: SceneSetting,
  timeSec: number,
): void {
  if (
    style === 'whiteboard_sketch' ||
    style === 'stick_figure' ||
    style === 'chalkboard' ||
    style === 'pixel_art'
  ) {
    return;
  }

  const isHorror = style === 'horror';
  const isNightOrGlow =
    setting === 'night_sky' || style === 'glow_sketch' || style === 'neon_cyber';
  const rayColor = isHorror
    ? 'rgba(220, 38, 38, 0.07)'
    : isNightOrGlow
      ? 'rgba(34, 211, 238, 0.08)'
      : 'rgba(253, 224, 71, 0.09)';

  ctx.save();
  // Diagonal volumetric light shafts drifting subtly
  for (let i = 0; i < 3; i += 1) {
    const sway = Math.sin(timeSec * 0.55 + i * 1.9) * 38 * scale;
    const xTop = width * (0.18 + i * 0.28) + sway;
    const beamW = (110 + i * 35) * scale;
    const grad = ctx.createLinearGradient(xTop, 0, xTop + beamW * 1.4, height * 0.78);
    grad.addColorStop(0, rayColor);
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(xTop, 0);
    ctx.lineTo(xTop + beamW, 0);
    ctx.lineTo(xTop + beamW * 2.2, height * 0.85);
    ctx.lineTo(xTop + beamW * 0.5, height * 0.85);
    ctx.closePath();
    ctx.fill();
  }

  // Subtle rim-light atmospheric glow from side/horizon
  const rimGrad = ctx.createRadialGradient(
    width * 0.5,
    height * 0.48,
    Math.min(width, height) * 0.22,
    width * 0.5,
    height * 0.48,
    Math.max(width, height) * 0.72,
  );
  rimGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
  rimGrad.addColorStop(
    1,
    isHorror
      ? 'rgba(185, 28, 28, 0.14)'
      : isNightOrGlow
        ? 'rgba(56, 189, 248, 0.10)'
        : 'rgba(245, 158, 11, 0.10)',
  );
  ctx.fillStyle = rimGrad;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}

/**
 * 3rd Parallax Layer rendered AFTER characters (1.4x camera pan speed):
 * subtle outer-edge silhouettes + close-up drifting particles for 2.5D depth.
 */
export function drawForegroundParallax(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
): void {
  const { width, height, scale, scene, style, timeSec, cameraOffsetXFrac } = opts;
  if (
    style === 'whiteboard_sketch' ||
    style === 'stick_figure' ||
    style === 'chalkboard'
  ) {
    return;
  }

  const setting =
    scene.setting ?? inferSceneSetting(scene.visualPrompt, scene.narration);
  const weather =
    scene.weather ??
    inferSceneWeather(scene.visualPrompt, scene.narration, style, setting);
  const shiftX = cameraOffsetXFrac * 1.4 * width;

  ctx.save();
  // Framing silhouettes strictly along outer edges so center stage stays clean
  if (setting === 'forest') {
    ctx.fillStyle = 'rgba(2, 24, 14, 0.65)';
    for (let side = 0; side < 2; side += 1) {
      const baseX = side === 0 ? -18 * scale + shiftX : width + 18 * scale + shiftX;
      const dir = side === 0 ? 1 : -1;
      for (let leaf = 0; leaf < 3; leaf += 1) {
        const y = height * (0.64 + leaf * 0.11);
        ctx.beginPath();
        ctx.ellipse(
          baseX + dir * 36 * scale,
          y,
          66 * scale,
          20 * scale,
          dir * (0.32 - leaf * 0.12),
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
    }
  } else if (style === 'mythology') {
    ctx.fillStyle = 'rgba(39, 14, 2, 0.72)';
    const pillarW = 46 * scale;
    ctx.fillRect(-12 * scale + shiftX, 0, pillarW, height);
    ctx.fillRect(width - pillarW + 12 * scale + shiftX, 0, pillarW, height);
  } else if (style === 'horror') {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.78)';
    ctx.beginPath();
    ctx.moveTo(0 + shiftX * 0.4, 0);
    ctx.lineTo(width * 0.14 + shiftX * 0.4, 0);
    ctx.quadraticCurveTo(width * 0.05 + shiftX * 0.4, height * 0.4, 0, height);
    ctx.closePath();
    ctx.fill();
  }

  // Close-up 1.4x parallax foreground bokeh dust / embers / rain streaks
  const particleCount = 12;
  for (let i = 0; i < particleCount; i += 1) {
    const px =
      (((hash01(i * 43 + 11) * width + shiftX + timeSec * (weather === 'rain' ? 120 : 28) * scale) %
        width) +
        width) %
      width;
    const py =
      (((hash01(i * 29 + 7) * height + timeSec * (weather === 'rain' ? 680 : -34) * scale) %
        height) +
        height) %
      height;

    if (weather === 'rain') {
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.28)';
      ctx.lineWidth = 2.5 * scale;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px - 8 * scale, py + 34 * scale);
      ctx.stroke();
    } else if (weather === 'embers' || style === 'mythology') {
      ctx.fillStyle = 'rgba(251, 191, 36, 0.42)';
      ctx.beginPath();
      ctx.arc(px, py, (4 + (i % 3) * 2) * scale, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.beginPath();
      ctx.arc(px, py, (5 + (i % 4) * 2) * scale, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}
