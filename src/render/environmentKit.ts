import type { KitSceneSetting, SceneSetting, Theme, VisualStyle } from '../types/script';
import { resolveGroundY } from './stageContract';

/**
 * Environment kit: the 40 story locations added on top of the original set.
 *
 * Every world here is a closed-form function of (geometry, palette, timeSec,
 * cameraOffsetXFrac) — no accumulators, no state between frames — so preview
 * seeks and sequential export produce identical pixels.
 */

export type KitCanvas2DContext =
  | CanvasRenderingContext2D
  | OffscreenCanvasRenderingContext2D;

export interface KitPalette {
  skyTop: string;
  skyBottom: string;
  farLayer: string;
  midLayer: string;
  nearLayer: string;
  accent: string;
  litWindow: string;
  outline: string;
}

export interface KitWorldOptions {
  width: number;
  height: number;
  scale: number;
  scene: { id: number };
  style: VisualStyle;
  theme: Theme;
  timeSec: number;
  cameraOffsetXFrac: number;
}

interface KitCtx {
  ctx: KitCanvas2DContext;
  width: number;
  height: number;
  scale: number;
  px: number;
  timeSec: number;
  style: VisualStyle;
  pal: KitPalette;
  seed: number;
}

const KIT_SETTING_SET: ReadonlySet<string> = new Set<string>([
  'kitchen',
  'library',
  'laboratory',
  'factory',
  'garage',
  'cafe',
  'courtroom',
  'temple',
  'alley',
  'construction',
  'highway',
  'airport',
  'train_station',
  'subway',
  'bridge',
  'harbor',
  'cyber_city',
  'park',
  'jungle',
  'cave',
  'waterfall',
  'farm',
  'village',
  'river',
  'tundra',
  'volcano',
  'canyon',
  'swamp',
  'palace',
  'battlefield',
  'castle',
  'ruins',
  'pyramid',
  'graveyard',
  'dungeon',
  'spaceship',
  'space',
  'moon_surface',
  'vr_grid',
  'abyss',
]);

export function isKitSceneSetting(setting: SceneSetting): setting is KitSceneSetting {
  return KIT_SETTING_SET.has(setting);
}

function hash01(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function mixHex(a: string, b: string, t: number): string {
  const parse = (hex: string): [number, number, number] => [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
  const [ar, ag, ab] = parse(a);
  const [br, bg, bb] = parse(b);
  const channel = (from: number, to: number): string =>
    Math.round(from + (to - from) * t)
      .toString(16)
      .padStart(2, '0');
  return `#${channel(ar, br)}${channel(ag, bg)}${channel(ab, bb)}`;
}

const KIT_PALETTES: Record<KitSceneSetting, KitPalette> = {
  kitchen: {
    skyTop: '#2b1d14', skyBottom: '#7c4a21', farLayer: '#5b3a22', midLayer: '#3f2a1a',
    nearLayer: '#231710', accent: '#fbbf24', litWindow: '#fde68a', outline: '#120a05',
  },
  library: {
    skyTop: '#1c140d', skyBottom: '#5a3d1f', farLayer: '#4a3219', midLayer: '#33220f',
    nearLayer: '#1e1308', accent: '#f59e0b', litWindow: '#fde68a', outline: '#0d0703',
  },
  laboratory: {
    skyTop: '#06131f', skyBottom: '#0f3f4f', farLayer: '#164e63', midLayer: '#0e3a4a',
    nearLayer: '#08222c', accent: '#22d3ee', litWindow: '#a5f3fc', outline: '#020b11',
  },
  factory: {
    skyTop: '#16110f', skyBottom: '#5b3b26', farLayer: '#3f2f25', midLayer: '#2a211b',
    nearLayer: '#17110d', accent: '#f97316', litWindow: '#fed7aa', outline: '#090605',
  },
  garage: {
    skyTop: '#111418', skyBottom: '#3a4350', farLayer: '#2b333e', midLayer: '#1f2630',
    nearLayer: '#12161b', accent: '#fbbf24', litWindow: '#fef3c7', outline: '#05070a',
  },
  cafe: {
    skyTop: '#2a1810', skyBottom: '#8a5a33', farLayer: '#6b4427', midLayer: '#4a2e1a',
    nearLayer: '#2a180d', accent: '#fb923c', litWindow: '#fde68a', outline: '#140a04',
  },
  courtroom: {
    skyTop: '#1a1410', skyBottom: '#6b4f33', farLayer: '#553f2a', midLayer: '#3a2b1d',
    nearLayer: '#211810', accent: '#eab308', litWindow: '#fef3c7', outline: '#0c0805',
  },
  temple: {
    skyTop: '#3b0d0d', skyBottom: '#c2410c', farLayer: '#9a3412', midLayer: '#7c2d12',
    nearLayer: '#431407', accent: '#fbbf24', litWindow: '#fef08a', outline: '#1f0602',
  },
  alley: {
    skyTop: '#070a12', skyBottom: '#1e293b', farLayer: '#0f172a', midLayer: '#0b1220',
    nearLayer: '#05080e', accent: '#f59e0b', litWindow: '#fde68a', outline: '#02040a',
  },
  construction: {
    skyTop: '#0e1726', skyBottom: '#7c2d12', farLayer: '#475569', midLayer: '#334155',
    nearLayer: '#1e293b', accent: '#f97316', litWindow: '#fed7aa', outline: '#0b0f17',
  },
  highway: {
    skyTop: '#081226', skyBottom: '#1d4ed8', farLayer: '#1e293b', midLayer: '#0f172a',
    nearLayer: '#111827', accent: '#fde047', litWindow: '#fef9c3', outline: '#030712',
  },
  airport: {
    skyTop: '#0b1b33', skyBottom: '#3b6ea8', farLayer: '#334155', midLayer: '#1e293b',
    nearLayer: '#0f172a', accent: '#38bdf8', litWindow: '#e0f2fe', outline: '#040b16',
  },
  train_station: {
    skyTop: '#141a26', skyBottom: '#6b5a48', farLayer: '#4b443c', midLayer: '#2f2b26',
    nearLayer: '#1a1815', accent: '#fbbf24', litWindow: '#fde68a', outline: '#080706',
  },
  subway: {
    skyTop: '#0a0d10', skyBottom: '#232a31', farLayer: '#1b2127', midLayer: '#12161a',
    nearLayer: '#0a0c0e', accent: '#facc15', litWindow: '#fef9c3', outline: '#030405',
  },
  bridge: {
    skyTop: '#0a1a2f', skyBottom: '#7c3aed', farLayer: '#1e293b', midLayer: '#0f172a',
    nearLayer: '#1e3a5f', accent: '#fbbf24', litWindow: '#fde68a', outline: '#020617',
  },
  harbor: {
    skyTop: '#0a1b2b', skyBottom: '#b45309', farLayer: '#334155', midLayer: '#1e293b',
    nearLayer: '#0c2d45', accent: '#fbbf24', litWindow: '#fde68a', outline: '#03111c',
  },
  cyber_city: {
    skyTop: '#050314', skyBottom: '#3b0764', farLayer: '#1e1b4b', midLayer: '#170f3a',
    nearLayer: '#0b0620', accent: '#22d3ee', litWindow: '#f472b6', outline: '#030108',
  },
  park: {
    skyTop: '#0b2a3a', skyBottom: '#7dd3fc', farLayer: '#14532d', midLayer: '#166534',
    nearLayer: '#15803d', accent: '#fde047', litWindow: '#fef9c3', outline: '#052e16',
  },
  jungle: {
    skyTop: '#031a14', skyBottom: '#0f5132', farLayer: '#064e3b', midLayer: '#022c22',
    nearLayer: '#011710', accent: '#34d399', litWindow: '#bbf7d0', outline: '#010b07',
  },
  cave: {
    skyTop: '#05060a', skyBottom: '#161c2b', farLayer: '#111827', midLayer: '#0b111d',
    nearLayer: '#060910', accent: '#38bdf8', litWindow: '#bae6fd', outline: '#020308',
  },
  waterfall: {
    skyTop: '#06202a', skyBottom: '#134e4a', farLayer: '#1f2937', midLayer: '#111827',
    nearLayer: '#0b3b45', accent: '#e0f2fe', litWindow: '#f0f9ff', outline: '#020b0f',
  },
  farm: {
    skyTop: '#1e3a5f', skyBottom: '#fbbf24', farLayer: '#65a30d', midLayer: '#4d7c0f',
    nearLayer: '#3f6212', accent: '#fef08a', litWindow: '#fef9c3', outline: '#1a2e05',
  },
  village: {
    skyTop: '#1e293b', skyBottom: '#f59e0b', farLayer: '#57534e', midLayer: '#44403c',
    nearLayer: '#292524', accent: '#fde047', litWindow: '#fde68a', outline: '#0c0a09',
  },
  river: {
    skyTop: '#0c2b3a', skyBottom: '#7dd3fc', farLayer: '#155e75', midLayer: '#0e7490',
    nearLayer: '#1e3a2f', accent: '#e0f2fe', litWindow: '#f0f9ff', outline: '#04212c',
  },
  tundra: {
    skyTop: '#0b1630', skyBottom: '#93c5fd', farLayer: '#cbd5e1', midLayer: '#e2e8f0',
    nearLayer: '#f8fafc', accent: '#34d399', litWindow: '#ecfdf5', outline: '#0f172a',
  },
  volcano: {
    skyTop: '#170604', skyBottom: '#9a3412', farLayer: '#451a03', midLayer: '#2b0f04',
    nearLayer: '#140703', accent: '#f97316', litWindow: '#fed7aa', outline: '#070201',
  },
  canyon: {
    skyTop: '#3b1a0a', skyBottom: '#d97706', farLayer: '#9a3412', midLayer: '#7c2d12',
    nearLayer: '#431407', accent: '#fde68a', litWindow: '#fef3c7', outline: '#1a0a03',
  },
  swamp: {
    skyTop: '#0a1710', skyBottom: '#365314', farLayer: '#1a2e05', midLayer: '#142611',
    nearLayer: '#0b1a10', accent: '#a3e635', litWindow: '#d9f99d', outline: '#050c06',
  },
  palace: {
    skyTop: '#1e1b4b', skyBottom: '#b45309', farLayer: '#78350f', midLayer: '#92400e',
    nearLayer: '#451a03', accent: '#fbbf24', litWindow: '#fef08a', outline: '#1c0a00',
  },
  battlefield: {
    skyTop: '#140806', skyBottom: '#7f1d1d', farLayer: '#451a03', midLayer: '#2b1206',
    nearLayer: '#170a04', accent: '#f97316', litWindow: '#fca5a5', outline: '#070302',
  },
  castle: {
    skyTop: '#0f172a', skyBottom: '#64748b', farLayer: '#334155', midLayer: '#1e293b',
    nearLayer: '#0f172a', accent: '#fbbf24', litWindow: '#fde68a', outline: '#020617',
  },
  ruins: {
    skyTop: '#1f1a14', skyBottom: '#a16207', farLayer: '#57534e', midLayer: '#44403c',
    nearLayer: '#292524', accent: '#84cc16', litWindow: '#fde68a', outline: '#0c0a09',
  },
  pyramid: {
    skyTop: '#451a03', skyBottom: '#f59e0b', farLayer: '#b45309', midLayer: '#92400e',
    nearLayer: '#78350f', accent: '#fef08a', litWindow: '#fef9c3', outline: '#1c0a00',
  },
  graveyard: {
    skyTop: '#05070d', skyBottom: '#1e293b', farLayer: '#111827', midLayer: '#0b101b',
    nearLayer: '#06090f', accent: '#93c5fd', litWindow: '#dbeafe', outline: '#020409',
  },
  dungeon: {
    skyTop: '#07060a', skyBottom: '#1c1512', farLayer: '#18120e', midLayer: '#100c09',
    nearLayer: '#080605', accent: '#f97316', litWindow: '#fed7aa', outline: '#020101',
  },
  spaceship: {
    skyTop: '#05070f', skyBottom: '#1e293b', farLayer: '#0f172a', midLayer: '#0b1220',
    nearLayer: '#070b14', accent: '#22d3ee', litWindow: '#a5f3fc', outline: '#02040a',
  },
  space: {
    skyTop: '#01020a', skyBottom: '#1e1b4b', farLayer: '#312e81', midLayer: '#0f172a',
    nearLayer: '#020617', accent: '#a78bfa', litWindow: '#e0e7ff', outline: '#000005',
  },
  moon_surface: {
    skyTop: '#02040c', skyBottom: '#0b1220', farLayer: '#94a3b8', midLayer: '#64748b',
    nearLayer: '#475569', accent: '#38bdf8', litWindow: '#e0f2fe', outline: '#020617',
  },
  vr_grid: {
    skyTop: '#040014', skyBottom: '#4c1d95', farLayer: '#2e1065', midLayer: '#1e1b4b',
    nearLayer: '#090418', accent: '#f472b6', litWindow: '#22d3ee', outline: '#05010f',
  },
  abyss: {
    skyTop: '#010308', skyBottom: '#042f2e', farLayer: '#021f1f', midLayer: '#011414',
    nearLayer: '#000808', accent: '#2dd4bf', litWindow: '#99f6e4', outline: '#000202',
  },
};

function toLightPalette(pal: KitPalette): KitPalette {
  return {
    skyTop: mixHex(pal.skyTop, '#f8fafc', 0.74),
    skyBottom: mixHex(pal.skyBottom, '#f8fafc', 0.6),
    farLayer: mixHex(pal.farLayer, '#f8fafc', 0.56),
    midLayer: mixHex(pal.midLayer, '#f8fafc', 0.4),
    nearLayer: mixHex(pal.nearLayer, '#f8fafc', 0.24),
    accent: pal.accent,
    litWindow: mixHex(pal.litWindow, '#ffffff', 0.4),
    outline: mixHex(pal.outline, '#0f172a', 0.3),
  };
}

export function getKitPalette(
  setting: SceneSetting,
  theme: Theme,
): KitPalette | null {
  if (!isKitSceneSetting(setting)) {
    return null;
  }
  const pal = KIT_PALETTES[setting];
  return theme === 'clean_light' ? toLightPalette(pal) : pal;
}

/** Mirrors the shared environment layer treatment used by the original worlds. */
function layer(k: KitCtx): void {
  const { ctx, style, scale, pal } = k;
  if (style === 'chalkboard') {
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = Math.max(1.5, 2 * scale);
    ctx.stroke();
    return;
  }
  if (style === 'glow_sketch') {
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = Math.max(1.2, 1.6 * scale);
    ctx.stroke();
    return;
  }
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
  ctx.fill();
  if (style === 'comic' || style === 'paper_cutout') {
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.lineJoin = 'round';
    ctx.lineWidth = (style === 'comic' ? 4.5 : 1.5) * scale;
    ctx.strokeStyle =
      style === 'paper_cutout' ? 'rgba(255, 255, 255, 0.14)' : pal.outline;
    ctx.stroke();
  }
}

function fill(k: KitCtx, color: string, build: () => void): void {
  k.ctx.save();
  k.ctx.fillStyle = color;
  k.ctx.beginPath();
  build();
  layer(k);
  k.ctx.restore();
}

function orb(k: KitCtx, x: number, y: number, r: number, color: string, alpha = 0.85): void {
  k.ctx.save();
  k.ctx.fillStyle = color;
  k.ctx.globalAlpha = alpha;
  k.ctx.beginPath();
  k.ctx.arc(x, y, r, 0, Math.PI * 2);
  k.ctx.fill();
  k.ctx.restore();
}

function glow(
  k: KitCtx,
  x: number,
  y: number,
  inner: number,
  outer: number,
  color: string,
  alpha: number,
): void {
  const grad = k.ctx.createRadialGradient(x, y, inner, x, y, outer);
  grad.addColorStop(0, color);
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  k.ctx.save();
  k.ctx.globalAlpha = alpha;
  k.ctx.fillStyle = grad;
  k.ctx.fillRect(x - outer, y - outer, outer * 2, outer * 2);
  k.ctx.restore();
}

function starfield(
  k: KitCtx,
  count: number,
  maxYFrac: number,
  color: string,
  alpha: number,
  seedBase: number,
): void {
  const { ctx, width, height, scale, timeSec } = k;
  ctx.save();
  ctx.fillStyle = color;
  for (let i = 0; i < count; i += 1) {
    const sx = hash01(i * 3.1 + seedBase) * width;
    const sy = hash01(i * 7.7 + seedBase + 2) * height * maxYFrac;
    const twinkle = 0.6 + 0.4 * Math.sin(timeSec * (1.2 + hash01(i * 5.3) * 2) + i);
    ctx.globalAlpha = alpha * twinkle;
    ctx.beginPath();
    ctx.arc(sx, sy, (1 + hash01(i * 11.9 + seedBase) * 2.2) * scale, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

interface RidgeOptions {
  baseY: number;
  amp: number;
  points: number;
  color: string;
  parallax: number;
  seed: number;
  jag?: number;
}

function ridge(k: KitCtx, o: RidgeOptions): void {
  const { width, height, px } = k;
  const jag = o.jag ?? 0;
  const step = (width * 1.3) / o.points;
  const startX = -width * 0.15 + px * o.parallax;
  fill(k, o.color, () => {
    k.ctx.moveTo(startX, height + 20);
    for (let i = 0; i <= o.points; i += 1) {
      const x = startX + i * step;
      const bump = hash01(i * 9.7 + o.seed);
      const y = o.baseY - bump * o.amp - (jag > 0 && i % 2 === 1 ? jag : 0);
      k.ctx.lineTo(x, y);
    }
    k.ctx.lineTo(startX + o.points * step, height + 20);
    k.ctx.closePath();
  });
}

interface SkylineOptions {
  baseY: number;
  count: number;
  minH: number;
  maxH: number;
  color: string;
  parallax: number;
  seed: number;
  windows?: boolean;
  windowColor?: string;
}

function skyline(k: KitCtx, o: SkylineOptions): void {
  const { ctx, width, scale, px } = k;
  const step = (width * 1.3) / o.count;
  const startX = -width * 0.15 + px * o.parallax;
  for (let i = 0; i < o.count; i += 1) {
    const h = (o.minH + hash01(i * 13.3 + o.seed) * (o.maxH - o.minH)) * k.height;
    const bx = startX + i * step;
    const bw = step * 0.92;
    const by = o.baseY - h;
    fill(k, o.color, () => {
      ctx.rect(bx, by, bw, h);
    });
    if (o.windows) {
      const rows = Math.max(2, Math.floor(h / (46 * scale)));
      ctx.save();
      ctx.fillStyle = o.windowColor ?? k.pal.litWindow;
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < 3; c += 1) {
          if (hash01(i * 17 + r * 7 + c * 3 + o.seed) > 0.5) {
            ctx.globalAlpha = 0.35 + hash01(i + r * 3 + c) * 0.45;
            ctx.fillRect(
              bx + bw * (0.16 + c * 0.26),
              by + 20 * scale + r * 34 * scale,
              bw * 0.16,
              13 * scale,
            );
          }
        }
      }
      ctx.restore();
    }
  }
}

interface WaveOptions {
  y: number;
  amp: number;
  freq: number;
  speed: number;
  color: string;
  bottom: number;
}

function waveBand(k: KitCtx, o: WaveOptions): void {
  const { ctx, width, scale, timeSec } = k;
  fill(k, o.color, () => {
    ctx.moveTo(-20, o.bottom);
    for (let x = -20; x <= width + 20; x += 24 * scale) {
      ctx.lineTo(
        x,
        o.y + Math.sin(x * o.freq + timeSec * o.speed) * o.amp * scale,
      );
    }
    ctx.lineTo(width + 20, o.bottom);
    ctx.closePath();
  });
}

function groundBand(
  k: KitCtx,
  y: number,
  color: string,
  curve = 0,
): void {
  const { ctx, width, height, scale, px } = k;
  fill(k, color, () => {
    ctx.moveTo(-20, y);
    ctx.quadraticCurveTo(width * 0.5 + px * 0.2, y - curve * scale, width + 20, y + 4 * scale);
    ctx.lineTo(width + 20, height + 20);
    ctx.lineTo(-20, height + 20);
    ctx.closePath();
  });
}

type ColumnKind = 'pillar' | 'tree' | 'cone' | 'spire' | 'cross' | 'slab';

interface ColumnOptions {
  count: number;
  baseY: number;
  minH: number;
  maxH: number;
  widthFrac: number;
  color: string;
  parallax: number;
  seed: number;
  kind: ColumnKind;
}

function columns(k: KitCtx, o: ColumnOptions): void {
  const { ctx, width, px } = k;
  const step = (width * 1.3) / o.count;
  const startX = -width * 0.15 + px * o.parallax;
  for (let i = 0; i < o.count; i += 1) {
    const h = (o.minH + hash01(i * 7.9 + o.seed) * (o.maxH - o.minH)) * k.height;
    const cx = startX + i * step + step * 0.5;
    const halfW = step * o.widthFrac * 0.5;
    const top = o.baseY - h;
    fill(k, o.color, () => {
      switch (o.kind) {
        case 'pillar':
          ctx.rect(cx - halfW, top, halfW * 2, h);
          break;
        case 'slab':
          ctx.rect(cx - halfW, top + h * 0.12, halfW * 2, h * 0.88);
          break;
        case 'cone':
          ctx.moveTo(cx, top);
          ctx.lineTo(cx + halfW, o.baseY);
          ctx.lineTo(cx - halfW, o.baseY);
          ctx.closePath();
          break;
        case 'tree':
          ctx.moveTo(cx, top);
          ctx.quadraticCurveTo(cx + halfW * 1.4, top + h * 0.4, cx + halfW * 0.3, o.baseY);
          ctx.lineTo(cx - halfW * 0.3, o.baseY);
          ctx.quadraticCurveTo(cx - halfW * 1.4, top + h * 0.4, cx, top);
          ctx.closePath();
          break;
        case 'spire':
          ctx.moveTo(cx, top);
          ctx.lineTo(cx + halfW * 0.55, top + h * 0.28);
          ctx.lineTo(cx + halfW, o.baseY);
          ctx.lineTo(cx - halfW, o.baseY);
          ctx.lineTo(cx - halfW * 0.55, top + h * 0.28);
          ctx.closePath();
          break;
        case 'cross':
          ctx.rect(cx - halfW * 0.18, top, halfW * 0.36, h);
          ctx.rect(cx - halfW * 0.6, top + h * 0.18, halfW * 1.2, h * 0.1);
          break;
      }
    });
  }
}

interface ShellOptions {
  floorY: number;
  wallColor: string;
  floorColor: string;
  trimColor?: string;
}

function interiorShell(k: KitCtx, o: ShellOptions): void {
  const { ctx, width, height } = k;
  ctx.save();
  ctx.fillStyle = o.wallColor;
  ctx.fillRect(0, 0, width, o.floorY);
  ctx.fillStyle = o.floorColor;
  ctx.fillRect(0, o.floorY, width, height - o.floorY);
  if (o.trimColor) {
    ctx.fillStyle = o.trimColor;
    ctx.fillRect(0, o.floorY - 6 * k.scale, width, 6 * k.scale);
  }
  ctx.restore();
}

interface ShelfOptions {
  x: number;
  y: number;
  w: number;
  h: number;
  rows: number;
  color: string;
  seed: number;
  itemColor: string;
}

function shelves(k: KitCtx, o: ShelfOptions): void {
  const { ctx, scale } = k;
  const rowH = o.h / o.rows;
  for (let r = 0; r < o.rows; r += 1) {
    const ry = o.y + r * rowH;
    fill(k, o.color, () => {
      ctx.rect(o.x, ry + rowH - 10 * scale, o.w, 10 * scale);
    });
    const slots = Math.max(4, Math.floor(o.w / (26 * scale)));
    const slotW = o.w / slots;
    ctx.save();
    ctx.fillStyle = o.itemColor;
    for (let s = 0; s < slots; s += 1) {
      const tall = hash01(r * 13 + s * 5 + o.seed);
      const bh = rowH * (0.42 + tall * 0.36);
      const bw = slotW * (0.52 + hash01(s * 3 + r) * 0.3);
      ctx.globalAlpha = 0.55 + tall * 0.4;
      ctx.fillRect(
        o.x + s * slotW + (slotW - bw) * 0.5,
        ry + rowH - 10 * scale - bh,
        bw,
        bh,
      );
    }
    ctx.restore();
  }
}

function gridFloor(
  k: KitCtx,
  horizonY: number,
  color: string,
  lines: number,
): void {
  const { ctx, width, height, scale, timeSec } = k;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, 1.6 * scale);
  ctx.globalAlpha = 0.75;
  const depth = height - horizonY;
  const scroll = (timeSec * 0.35) % 1;
  for (let i = 0; i < lines; i += 1) {
    const t = (i + scroll) / lines;
    const y = horizonY + depth * t * t;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
  for (let i = -8; i <= 8; i += 1) {
    ctx.beginPath();
    ctx.moveTo(width * 0.5 + i * width * 0.03, horizonY);
    ctx.lineTo(width * 0.5 + i * width * 0.32, height);
    ctx.stroke();
  }
  ctx.restore();
}

function lightCone(
  k: KitCtx,
  x: number,
  y: number,
  spread: number,
  length: number,
  color: string,
  alpha: number,
): void {
  const { ctx } = k;
  const grad = ctx.createLinearGradient(x, y, x, y + length);
  grad.addColorStop(0, color);
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(x - spread * 0.12, y);
  ctx.lineTo(x + spread * 0.12, y);
  ctx.lineTo(x + spread, y + length);
  ctx.lineTo(x - spread, y + length);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function fogBand(k: KitCtx, y: number, h: number, color: string, alpha: number): void {
  const { ctx, width } = k;
  const grad = ctx.createLinearGradient(0, y, 0, y + h);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
  grad.addColorStop(0.5, color);
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = grad;
  ctx.fillRect(0, y, width, h);
  ctx.restore();
}

function smokeColumn(
  k: KitCtx,
  x: number,
  baseY: number,
  rise: number,
  color: string,
  seed: number,
): void {
  const { ctx, scale, timeSec } = k;
  ctx.save();
  ctx.fillStyle = color;
  for (let i = 0; i < 6; i += 1) {
    const t = ((timeSec * 0.22 + i / 6 + hash01(seed + i)) % 1 + 1) % 1;
    const y = baseY - t * rise;
    const r = (14 + t * 44) * scale;
    ctx.globalAlpha = 0.42 * (1 - t);
    ctx.beginPath();
    ctx.arc(x + Math.sin(t * 4 + seed) * 26 * scale, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function stringLights(
  k: KitCtx,
  y: number,
  count: number,
  color: string,
  seed: number,
): void {
  const { ctx, width, scale, timeSec, px } = k;
  ctx.save();
  ctx.lineWidth = Math.max(1, 1.4 * scale);
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.9)';
  ctx.beginPath();
  ctx.moveTo(-20, y);
  ctx.quadraticCurveTo(width * 0.5 + px * 0.5, y + 60 * scale, width + 20, y);
  ctx.stroke();
  for (let i = 0; i < count; i += 1) {
    const t = (i + 0.5) / count;
    const bx = -20 + t * (width + 40);
    const sag = 4 * t * (1 - t);
    const by = y + sag * 60 * scale + 8 * scale;
    const twinkle = 0.55 + 0.45 * Math.sin(timeSec * 2.4 + i * 1.7 + seed);
    ctx.fillStyle = color;
    ctx.globalAlpha = twinkle;
    ctx.beginPath();
    ctx.arc(bx, by, 6 * scale, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function flame(
  k: KitCtx,
  x: number,
  y: number,
  size: number,
  seed: number,
): void {
  const { ctx, scale, timeSec } = k;
  const flicker = 0.8 + 0.2 * Math.sin(timeSec * 9 + seed);
  ctx.save();
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = '#fb923c';
  ctx.beginPath();
  ctx.moveTo(x, y - size * flicker);
  ctx.quadraticCurveTo(x + size * 0.5, y - size * 0.3, x, y);
  ctx.quadraticCurveTo(x - size * 0.5, y - size * 0.3, x, y - size * flicker);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#fef08a';
  ctx.beginPath();
  ctx.arc(x, y - size * 0.28, size * 0.22 * flicker, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  glow(k, x, y - size * 0.3, 2 * scale, size * 2.4, 'rgba(251, 146, 60, 0.5)', 0.5);
}

function roadPerspective(
  k: KitCtx,
  horizonY: number,
  color: string,
  dashColor: string,
): void {
  const { ctx, width, height, scale, timeSec } = k;
  fill(k, color, () => {
    ctx.moveTo(width * 0.44, horizonY);
    ctx.lineTo(width * 0.56, horizonY);
    ctx.lineTo(width * 1.05, height + 20);
    ctx.lineTo(-width * 0.05, height + 20);
    ctx.closePath();
  });
  ctx.save();
  ctx.fillStyle = dashColor;
  const depth = height - horizonY;
  for (let i = 0; i < 7; i += 1) {
    const t = (((i / 7 + timeSec * 0.28) % 1) + 1) % 1;
    const y = horizonY + depth * t * t;
    const w = (6 + t * 26) * scale;
    const h = (10 + t * 70) * scale;
    ctx.globalAlpha = 0.85;
    ctx.fillRect(width * 0.5 - w * 0.5, y, w, h);
  }
  ctx.restore();
}

/* ------------------------------------------------------------------ *
 * The 40 worlds
 * ------------------------------------------------------------------ */

const GROUND_Y = 0.66;

function drawKitchen(k: KitCtx): void {
  const { ctx, width, height, scale, px } = k;
  interiorShell(k, {
    floorY: height * GROUND_Y,
    wallColor: k.pal.midLayer,
    floorColor: k.pal.nearLayer,
    trimColor: k.pal.farLayer,
  });
  shelves(k, {
    x: width * 0.06 + px * 0.3,
    y: height * 0.12,
    w: width * 0.36,
    h: height * 0.3,
    rows: 3,
    color: k.pal.farLayer,
    seed: 3,
    itemColor: k.pal.litWindow,
  });
  // Counter with a sink and a hob
  fill(k, k.pal.farLayer, () => {
    ctx.rect(width * 0.08 + px * 0.5, height * 0.5, width * 0.84, height * 0.16);
  });
  ctx.save();
  ctx.fillStyle = k.pal.accent;
  ctx.globalAlpha = 0.7;
  ctx.fillRect(width * 0.18 + px * 0.5, height * 0.5 - 8 * scale, width * 0.2, 8 * scale);
  ctx.restore();
  // Hanging pots
  for (let i = 0; i < 4; i += 1) {
    const hx = width * (0.56 + i * 0.09) + px * 0.4;
    ctx.save();
    ctx.strokeStyle = k.pal.outline;
    ctx.lineWidth = Math.max(2, 3 * scale);
    ctx.beginPath();
    ctx.moveTo(hx, height * 0.1);
    ctx.lineTo(hx, height * 0.2);
    ctx.stroke();
    ctx.fillStyle = k.pal.nearLayer;
    ctx.beginPath();
    ctx.arc(hx, height * 0.23, 22 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  smokeColumn(k, width * 0.28 + px * 0.5, height * 0.48, height * 0.22, '#f8fafc', 11);
}

function drawLibrary(k: KitCtx): void {
  const { ctx, width, height, scale, px } = k;
  interiorShell(k, {
    floorY: height * GROUND_Y,
    wallColor: k.pal.midLayer,
    floorColor: k.pal.nearLayer,
    trimColor: k.pal.farLayer,
  });
  for (let i = 0; i < 3; i += 1) {
    shelves(k, {
      x: width * (0.04 + i * 0.32) + px * 0.3,
      y: height * 0.08,
      w: width * 0.28,
      h: height * 0.52,
      rows: 6,
      color: k.pal.farLayer,
      seed: 7 + i * 13,
      itemColor: i === 1 ? k.pal.accent : k.pal.litWindow,
    });
  }
  // Reading lamp pool
  lightCone(k, width * 0.5 + px * 0.4, height * 0.04, width * 0.26, height * 0.5, k.pal.litWindow, 0.2);
  orb(k, width * 0.5 + px * 0.4, height * 0.07, 22 * scale, k.pal.accent, 0.9);
  // Ladder
  ctx.save();
  ctx.strokeStyle = k.pal.nearLayer;
  ctx.lineWidth = Math.max(3, 5 * scale);
  const lx = width * 0.72 + px * 0.5;
  ctx.beginPath();
  ctx.moveTo(lx, height * 0.6);
  ctx.lineTo(lx + 30 * scale, height * 0.14);
  ctx.moveTo(lx + 60 * scale, height * 0.6);
  ctx.lineTo(lx + 70 * scale, height * 0.14);
  ctx.stroke();
  ctx.restore();
}

function drawLaboratory(k: KitCtx): void {
  const { ctx, width, height, scale, px, timeSec } = k;
  interiorShell(k, {
    floorY: height * GROUND_Y,
    wallColor: k.pal.midLayer,
    floorColor: k.pal.nearLayer,
    trimColor: k.pal.farLayer,
  });
  // Wall pipes
  ctx.save();
  ctx.strokeStyle = k.pal.farLayer;
  ctx.lineWidth = Math.max(4, 8 * scale);
  for (let i = 0; i < 3; i += 1) {
    const y = height * (0.1 + i * 0.07);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
  ctx.restore();
  // Bench
  fill(k, k.pal.farLayer, () => {
    ctx.rect(width * 0.06 + px * 0.5, height * 0.52, width * 0.88, height * 0.14);
  });
  // Flasks with a bubbling glow
  for (let i = 0; i < 4; i += 1) {
    const fx = width * (0.16 + i * 0.2) + px * 0.5;
    const fy = height * 0.52;
    const bubble = 0.75 + 0.25 * Math.sin(timeSec * 3 + i * 2);
    ctx.save();
    ctx.fillStyle = i % 2 === 0 ? k.pal.accent : k.pal.litWindow;
    ctx.globalAlpha = 0.78 * bubble;
    ctx.beginPath();
    ctx.moveTo(fx - 12 * scale, fy - 74 * scale);
    ctx.lineTo(fx + 12 * scale, fy - 74 * scale);
    ctx.lineTo(fx + 12 * scale, fy - 40 * scale);
    ctx.lineTo(fx + 34 * scale, fy);
    ctx.lineTo(fx - 34 * scale, fy);
    ctx.lineTo(fx - 12 * scale, fy - 40 * scale);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    glow(k, fx, fy - 30 * scale, 4 * scale, 70 * scale, 'rgba(34, 211, 238, 0.35)', 0.5);
  }
  // Monitor
  ctx.save();
  ctx.fillStyle = k.pal.accent;
  ctx.globalAlpha = 0.72;
  ctx.fillRect(width * 0.7 + px * 0.6, height * 0.3, width * 0.2, height * 0.14);
  ctx.restore();
}

function drawFactory(k: KitCtx): void {
  const { ctx, width, height, scale, px, timeSec } = k;
  // Sawtooth roof silhouette
  fill(k, k.pal.farLayer, () => {
    ctx.moveTo(-20, height * 0.42);
    const teeth = 5;
    const step = (width + 40) / teeth;
    for (let i = 0; i < teeth; i += 1) {
      const x = -20 + i * step;
      ctx.lineTo(x, height * 0.3);
      ctx.lineTo(x + step * 0.7, height * 0.42);
    }
    ctx.lineTo(width + 20, height * 0.42);
    ctx.lineTo(width + 20, height * 0.66);
    ctx.lineTo(-20, height * 0.66);
    ctx.closePath();
  });
  // Chimneys with smoke
  for (let i = 0; i < 3; i += 1) {
    const cx = width * (0.18 + i * 0.28) + px * 0.25;
    fill(k, k.pal.midLayer, () => {
      ctx.rect(cx, height * 0.14, 44 * scale, height * 0.3);
    });
    smokeColumn(k, cx + 22 * scale, height * 0.14, height * 0.14, '#94a3b8', 5 + i * 9);
  }
  // Conveyor with moving crates
  fill(k, k.pal.nearLayer, () => {
    ctx.rect(0, height * 0.6, width, height * 0.06);
  });
  for (let i = 0; i < 6; i += 1) {
    const travel = ((timeSec * 0.08 + i / 6) % 1 + 1) % 1;
    const bx = travel * (width + 120 * scale) - 60 * scale;
    fill(k, k.pal.accent, () => {
      ctx.rect(bx, height * 0.6 - 46 * scale, 46 * scale, 46 * scale);
    });
  }
  // Glowing furnace slit
  glow(k, width * 0.8 + px * 0.4, height * 0.5, 10 * scale, 160 * scale, 'rgba(249, 115, 22, 0.5)', 0.6);
}

function drawGarage(k: KitCtx): void {
  const { ctx, width, height, scale, px } = k;
  interiorShell(k, {
    floorY: height * GROUND_Y,
    wallColor: k.pal.midLayer,
    floorColor: k.pal.nearLayer,
    trimColor: k.pal.farLayer,
  });
  // Roller door slats
  const doorX = width * 0.1 + px * 0.3;
  const doorW = width * 0.44;
  for (let i = 0; i < 7; i += 1) {
    fill(k, i % 2 === 0 ? k.pal.farLayer : k.pal.midLayer, () => {
      ctx.rect(doorX, height * (0.12 + i * 0.07), doorW, height * 0.07);
    });
  }
  // Car silhouette
  const cx = width * 0.66 + px * 0.5;
  const cy = height * 0.62;
  fill(k, k.pal.nearLayer, () => {
    ctx.moveTo(cx - 170 * scale, cy);
    ctx.lineTo(cx - 150 * scale, cy - 46 * scale);
    ctx.lineTo(cx - 70 * scale, cy - 52 * scale);
    ctx.lineTo(cx - 30 * scale, cy - 96 * scale);
    ctx.lineTo(cx + 80 * scale, cy - 96 * scale);
    ctx.lineTo(cx + 130 * scale, cy - 52 * scale);
    ctx.lineTo(cx + 176 * scale, cy - 44 * scale);
    ctx.lineTo(cx + 176 * scale, cy);
    ctx.closePath();
  });
  ctx.save();
  ctx.fillStyle = k.pal.accent;
  ctx.globalAlpha = 0.85;
  ctx.fillRect(cx + 150 * scale, cy - 40 * scale, 26 * scale, 12 * scale);
  ctx.restore();
  orb(k, cx - 110 * scale, cy, 34 * scale, k.pal.nearLayer, 1);
  orb(k, cx + 112 * scale, cy, 34 * scale, k.pal.nearLayer, 1);
  lightCone(k, width * 0.5 + px * 0.4, 0, width * 0.34, height * 0.6, k.pal.litWindow, 0.18);
}

function drawCafe(k: KitCtx): void {
  const { ctx, width, height, scale, px } = k;
  interiorShell(k, {
    floorY: height * GROUND_Y,
    wallColor: k.pal.midLayer,
    floorColor: k.pal.nearLayer,
    trimColor: k.pal.farLayer,
  });
  // Chalkboard menu
  fill(k, k.pal.nearLayer, () => {
    ctx.rect(width * 0.08 + px * 0.3, height * 0.12, width * 0.3, height * 0.22);
  });
  ctx.save();
  ctx.strokeStyle = k.pal.litWindow;
  ctx.lineWidth = Math.max(2, 3 * scale);
  for (let i = 0; i < 4; i += 1) {
    const y = height * (0.16 + i * 0.045);
    ctx.beginPath();
    ctx.moveTo(width * 0.11 + px * 0.3, y);
    ctx.lineTo(width * (0.26 + hash01(i * 4.3) * 0.08) + px * 0.3, y);
    ctx.stroke();
  }
  ctx.restore();
  // Counter
  fill(k, k.pal.farLayer, () => {
    ctx.rect(width * 0.5 + px * 0.5, height * 0.48, width * 0.42, height * 0.18);
  });
  // Pendant lamps
  for (let i = 0; i < 3; i += 1) {
    const lx = width * (0.56 + i * 0.14) + px * 0.4;
    ctx.save();
    ctx.strokeStyle = k.pal.outline;
    ctx.lineWidth = Math.max(2, 2.5 * scale);
    ctx.beginPath();
    ctx.moveTo(lx, 0);
    ctx.lineTo(lx, height * 0.2);
    ctx.stroke();
    ctx.restore();
    orb(k, lx, height * 0.22, 22 * scale, k.pal.accent, 0.9);
    lightCone(k, lx, height * 0.22, 80 * scale, height * 0.3, k.pal.litWindow, 0.16);
  }
  smokeColumn(k, width * 0.66 + px * 0.5, height * 0.46, height * 0.18, '#f8fafc', 21);
}

function drawCourtroom(k: KitCtx): void {
  const { ctx, width, height, scale, px } = k;
  interiorShell(k, {
    floorY: height * GROUND_Y,
    wallColor: k.pal.midLayer,
    floorColor: k.pal.nearLayer,
    trimColor: k.pal.farLayer,
  });
  columns(k, {
    count: 4,
    baseY: height * 0.62,
    minH: 0.34,
    maxH: 0.38,
    widthFrac: 0.18,
    color: k.pal.farLayer,
    parallax: 0.25,
    seed: 4,
    kind: 'pillar',
  });
  // Judge bench
  fill(k, k.pal.nearLayer, () => {
    ctx.rect(width * 0.26 + px * 0.4, height * 0.42, width * 0.48, height * 0.24);
  });
  // Scales of justice
  const sx = width * 0.5 + px * 0.4;
  const sy = height * 0.26;
  ctx.save();
  ctx.strokeStyle = k.pal.accent;
  ctx.lineWidth = Math.max(3, 4 * scale);
  ctx.beginPath();
  ctx.moveTo(sx, sy - 40 * scale);
  ctx.lineTo(sx, sy + 50 * scale);
  ctx.moveTo(sx - 70 * scale, sy - 20 * scale);
  ctx.lineTo(sx + 70 * scale, sy - 20 * scale);
  ctx.stroke();
  ctx.restore();
  orb(k, sx - 70 * scale, sy + 10 * scale, 20 * scale, k.pal.accent, 0.75);
  orb(k, sx + 70 * scale, sy + 10 * scale, 20 * scale, k.pal.accent, 0.75);
  lightCone(k, sx, 0, width * 0.22, height * 0.44, k.pal.litWindow, 0.14);
}

function drawTemple(k: KitCtx): void {
  const { ctx, width, height, scale, px } = k;
  orb(k, width * 0.5 + px * 0.1, height * 0.24, 120 * scale, k.pal.accent, 0.35);
  columns(k, {
    count: 3,
    baseY: height * 0.62,
    minH: 0.34,
    maxH: 0.46,
    widthFrac: 0.42,
    color: k.pal.farLayer,
    parallax: 0.3,
    seed: 9,
    kind: 'spire',
  });
  // Stepped plinth
  for (let i = 0; i < 4; i += 1) {
    fill(k, i % 2 === 0 ? k.pal.midLayer : k.pal.nearLayer, () => {
      ctx.rect(
        -20,
        height * (0.58 + i * 0.04),
        width + 40,
        height * 0.05,
      );
    });
  }
  // Lamp row
  for (let i = 0; i < 7; i += 1) {
    const lx = width * (0.1 + i * 0.13) + px * 0.6;
    flame(k, lx, height * 0.58, 26 * scale, i * 3);
  }
}

function drawAlley(k: KitCtx): void {
  const { ctx, width, height, scale, px } = k;
  // Far glow at the end of the lane
  glow(k, width * 0.5 + px * 0.2, height * 0.4, 20 * scale, width * 0.5, 'rgba(245, 158, 11, 0.4)', 0.6);
  // Both walls
  fill(k, k.pal.midLayer, () => {
    ctx.moveTo(-20, 0);
    ctx.lineTo(width * 0.34 + px * 0.4, height * 0.18);
    ctx.lineTo(width * 0.34 + px * 0.4, height * 0.7);
    ctx.lineTo(-20, height);
    ctx.closePath();
  });
  fill(k, k.pal.nearLayer, () => {
    ctx.moveTo(width + 20, 0);
    ctx.lineTo(width * 0.66 + px * 0.4, height * 0.18);
    ctx.lineTo(width * 0.66 + px * 0.4, height * 0.7);
    ctx.lineTo(width + 20, height);
    ctx.closePath();
  });
  groundBand(k, resolveGroundY(height, 'alley'), k.pal.nearLayer);
  stringLights(k, height * 0.22, 8, k.pal.accent, 3);
  // Bins
  for (let i = 0; i < 3; i += 1) {
    const bx = width * (0.1 + i * 0.08) + px * 0.8;
    fill(k, k.pal.farLayer, () => {
      ctx.rect(bx, height * 0.6, 50 * scale, 74 * scale);
    });
  }
}

function drawConstruction(k: KitCtx): void {
  const { ctx, width, height, scale, px, timeSec } = k;
  // Crane
  const cx = width * 0.7 + px * 0.3;
  ctx.save();
  ctx.strokeStyle = k.pal.accent;
  ctx.lineWidth = Math.max(4, 7 * scale);
  ctx.beginPath();
  ctx.moveTo(cx, height * 0.66);
  ctx.lineTo(cx, height * 0.1);
  ctx.lineTo(cx - width * 0.42, height * 0.1);
  ctx.stroke();
  ctx.lineWidth = Math.max(2, 3 * scale);
  ctx.beginPath();
  ctx.moveTo(cx, height * 0.04);
  ctx.lineTo(cx - width * 0.42, height * 0.1);
  ctx.stroke();
  ctx.restore();
  // Swinging hook load
  const swing = Math.sin(timeSec * 0.9) * 30 * scale;
  const hx = cx - width * 0.26 + swing;
  ctx.save();
  ctx.strokeStyle = k.pal.outline;
  ctx.lineWidth = Math.max(2, 2.5 * scale);
  ctx.beginPath();
  ctx.moveTo(cx - width * 0.26, height * 0.1);
  ctx.lineTo(hx, height * 0.3);
  ctx.stroke();
  ctx.restore();
  fill(k, k.pal.farLayer, () => {
    ctx.rect(hx - 34 * scale, height * 0.3, 68 * scale, 50 * scale);
  });
  // Unfinished frame with scaffolding
  skyline(k, {
    baseY: height * 0.66,
    count: 4,
    minH: 0.2,
    maxH: 0.4,
    color: k.pal.midLayer,
    parallax: 0.4,
    seed: 2,
  });
  ctx.save();
  ctx.strokeStyle = k.pal.litWindow;
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = Math.max(1.5, 2 * scale);
  for (let i = 0; i < 6; i += 1) {
    const y = height * (0.28 + i * 0.065);
    ctx.beginPath();
    ctx.moveTo(width * 0.05, y);
    ctx.lineTo(width * 0.5, y);
    ctx.stroke();
  }
  ctx.restore();
  groundBand(k, height * 0.66, k.pal.nearLayer);
}

function drawHighway(k: KitCtx): void {
  const { ctx, width, height, scale, px } = k;
  orb(k, width * 0.5 + px * 0.1, height * 0.34, 80 * scale, k.pal.accent, 0.45);
  skyline(k, {
    baseY: height * 0.46,
    count: 9,
    minH: 0.04,
    maxH: 0.16,
    color: k.pal.farLayer,
    parallax: 0.2,
    seed: 5,
  });
  groundBand(k, height * 0.46, k.pal.midLayer);
  roadPerspective(k, height * 0.46, k.pal.nearLayer, k.pal.litWindow);
  // Lamp posts
  for (let i = 0; i < 4; i += 1) {
    const lx = width * (0.1 + i * 0.27) + px * 0.6;
    ctx.save();
    ctx.strokeStyle = k.pal.outline;
    ctx.lineWidth = Math.max(3, 5 * scale);
    ctx.beginPath();
    ctx.moveTo(lx, height * 0.62);
    ctx.lineTo(lx, height * 0.3);
    ctx.lineTo(lx + 40 * scale, height * 0.28);
    ctx.stroke();
    ctx.restore();
    orb(k, lx + 44 * scale, height * 0.28, 12 * scale, k.pal.litWindow, 0.95);
  }
}

function drawAirport(k: KitCtx): void {
  const { ctx, width, height, scale, px, timeSec } = k;
  starfield(k, 26, 0.34, k.pal.litWindow, 0.6, 3);
  // Control tower
  fill(k, k.pal.midLayer, () => {
    ctx.rect(width * 0.16 + px * 0.3, height * 0.2, 46 * scale, height * 0.42);
    ctx.rect(width * 0.13 + px * 0.3, height * 0.14, 100 * scale, 60 * scale);
  });
  // Glass terminal wall
  const wallX = width * 0.02 + px * 0.5;
  const wallW = width * 0.96;
  fill(k, k.pal.farLayer, () => {
    ctx.rect(wallX, height * 0.36, wallW, height * 0.3);
  });
  ctx.save();
  ctx.strokeStyle = k.pal.accent;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = Math.max(2, 3 * scale);
  for (let i = 0; i <= 8; i += 1) {
    const x = wallX + (wallW / 8) * i;
    ctx.beginPath();
    ctx.moveTo(x, height * 0.36);
    ctx.lineTo(x, height * 0.66);
    ctx.stroke();
  }
  ctx.restore();
  groundBand(k, height * 0.66, k.pal.nearLayer);
  // Runway lights
  for (let i = 0; i < 10; i += 1) {
    const blink = 0.5 + 0.5 * Math.sin(timeSec * 4 + i);
    orb(k, width * (0.06 + i * 0.1) + px * 0.8, height * 0.72, 6 * scale, k.pal.accent, blink);
  }
  // Plane silhouette
  const px0 = width * 0.72 + px * 0.4;
  fill(k, k.pal.midLayer, () => {
    ctx.moveTo(px0 - 90 * scale, height * 0.3);
    ctx.lineTo(px0 + 90 * scale, height * 0.28);
    ctx.lineTo(px0 + 120 * scale, height * 0.32);
    ctx.lineTo(px0 + 90 * scale, height * 0.34);
    ctx.lineTo(px0 - 90 * scale, height * 0.34);
    ctx.closePath();
  });
}

function drawTrainStation(k: KitCtx): void {
  const { ctx, width, height, scale, px } = k;
  // Canopy
  fill(k, k.pal.farLayer, () => {
    ctx.moveTo(-20, height * 0.2);
    ctx.lineTo(width + 20, height * 0.16);
    ctx.lineTo(width + 20, height * 0.24);
    ctx.lineTo(-20, height * 0.28);
    ctx.closePath();
  });
  columns(k, {
    count: 4,
    baseY: height * 0.66,
    minH: 0.4,
    maxH: 0.42,
    widthFrac: 0.08,
    color: k.pal.midLayer,
    parallax: 0.3,
    seed: 6,
    kind: 'pillar',
  });
  // Train with lit carriages
  const ty = height * 0.44;
  fill(k, k.pal.nearLayer, () => {
    ctx.rect(width * 0.02 + px * 0.6, ty, width * 0.96, height * 0.18);
  });
  ctx.save();
  ctx.fillStyle = k.pal.litWindow;
  ctx.globalAlpha = 0.85;
  for (let i = 0; i < 9; i += 1) {
    ctx.fillRect(
      width * (0.06 + i * 0.1) + px * 0.6,
      ty + 26 * scale,
      width * 0.06,
      height * 0.07,
    );
  }
  ctx.restore();
  groundBand(k, height * 0.66, k.pal.midLayer);
  // Platform clock
  orb(k, width * 0.5 + px * 0.3, height * 0.12, 34 * scale, k.pal.litWindow, 0.9);
  ctx.save();
  ctx.strokeStyle = k.pal.outline;
  ctx.lineWidth = Math.max(2, 3 * scale);
  ctx.beginPath();
  ctx.moveTo(width * 0.5 + px * 0.3, height * 0.12);
  ctx.lineTo(width * 0.5 + px * 0.3 + 16 * scale, height * 0.12 - 14 * scale);
  ctx.stroke();
  ctx.restore();
}

function drawSubway(k: KitCtx): void {
  const { ctx, width, height, scale, px } = k;
  // Tunnel arch
  fill(k, k.pal.midLayer, () => {
    ctx.moveTo(-20, height);
    ctx.lineTo(-20, height * 0.34);
    ctx.quadraticCurveTo(width * 0.5, height * 0.06, width + 20, height * 0.34);
    ctx.lineTo(width + 20, height);
    ctx.closePath();
  });
  // Ceiling lights
  for (let i = 0; i < 5; i += 1) {
    const lx = width * (0.14 + i * 0.18) + px * 0.3;
    orb(k, lx, height * 0.24, 14 * scale, k.pal.litWindow, 0.9);
    lightCone(k, lx, height * 0.24, 70 * scale, height * 0.3, k.pal.litWindow, 0.12);
  }
  // Train front
  const tx = width * 0.5 + px * 0.4;
  fill(k, k.pal.nearLayer, () => {
    ctx.rect(tx - width * 0.2, height * 0.34, width * 0.4, height * 0.3);
  });
  orb(k, tx - width * 0.14, height * 0.56, 16 * scale, k.pal.accent, 0.95);
  orb(k, tx + width * 0.14, height * 0.56, 16 * scale, k.pal.accent, 0.95);
  ctx.save();
  ctx.fillStyle = k.pal.accent;
  ctx.globalAlpha = 0.7;
  ctx.fillRect(tx - width * 0.15, height * 0.38, width * 0.3, height * 0.08);
  ctx.restore();
  groundBand(k, height * 0.66, k.pal.nearLayer);
  // Yellow safety line
  ctx.save();
  ctx.fillStyle = k.pal.accent;
  ctx.globalAlpha = 0.8;
  ctx.fillRect(0, height * 0.7, width, 10 * scale);
  ctx.restore();
}

function drawBridge(k: KitCtx): void {
  const { ctx, width, height, scale, px } = k;
  orb(k, width * 0.72 + px * 0.1, height * 0.22, 70 * scale, k.pal.accent, 0.5);
  // Towers
  for (let i = 0; i < 2; i += 1) {
    const tx = width * (0.24 + i * 0.52) + px * 0.3;
    fill(k, k.pal.midLayer, () => {
      ctx.rect(tx - 26 * scale, height * 0.14, 52 * scale, height * 0.52);
    });
  }
  // Suspension cables
  ctx.save();
  ctx.strokeStyle = k.pal.farLayer;
  ctx.lineWidth = Math.max(2, 3 * scale);
  ctx.beginPath();
  ctx.moveTo(width * 0.24 + px * 0.3, height * 0.16);
  ctx.quadraticCurveTo(width * 0.5 + px * 0.3, height * 0.52, width * 0.76 + px * 0.3, height * 0.16);
  ctx.stroke();
  for (let i = 1; i < 10; i += 1) {
    const t = i / 10;
    const x = width * (0.24 + t * 0.52) + px * 0.3;
    const y = height * 0.16 + 4 * t * (1 - t) * height * 0.36;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, height * 0.56);
    ctx.stroke();
  }
  ctx.restore();
  // Deck
  fill(k, k.pal.nearLayer, () => {
    ctx.rect(-20, height * 0.56, width + 40, height * 0.08);
  });
  waveBand(k, {
    y: height * 0.7,
    amp: 10,
    freq: 0.012,
    speed: 1.4,
    color: k.pal.farLayer,
    bottom: height + 20,
  });
}

function drawHarbor(k: KitCtx): void {
  const { ctx, width, height, scale, px } = k;
  orb(k, width * 0.3 + px * 0.1, height * 0.3, 90 * scale, k.pal.accent, 0.45);
  // Cranes
  for (let i = 0; i < 3; i += 1) {
    const cx = width * (0.14 + i * 0.3) + px * 0.3;
    ctx.save();
    ctx.strokeStyle = k.pal.midLayer;
    ctx.lineWidth = Math.max(4, 6 * scale);
    ctx.beginPath();
    ctx.moveTo(cx, height * 0.6);
    ctx.lineTo(cx, height * 0.22);
    ctx.lineTo(cx + 110 * scale, height * 0.18);
    ctx.stroke();
    ctx.restore();
  }
  // Container stacks
  skyline(k, {
    baseY: height * 0.6,
    count: 8,
    minH: 0.05,
    maxH: 0.13,
    color: k.pal.farLayer,
    parallax: 0.45,
    seed: 8,
  });
  // Ship hull
  const sx = width * 0.52 + px * 0.5;
  fill(k, k.pal.nearLayer, () => {
    ctx.moveTo(sx - 220 * scale, height * 0.58);
    ctx.lineTo(sx + 220 * scale, height * 0.58);
    ctx.lineTo(sx + 180 * scale, height * 0.68);
    ctx.lineTo(sx - 180 * scale, height * 0.68);
    ctx.closePath();
  });
  waveBand(k, {
    y: height * 0.68,
    amp: 12,
    freq: 0.014,
    speed: 1.2,
    color: k.pal.midLayer,
    bottom: height + 20,
  });
  // Lighthouse beam
  const lx = width * 0.9 + px * 0.6;
  fill(k, k.pal.farLayer, () => {
    ctx.rect(lx - 16 * scale, height * 0.34, 32 * scale, height * 0.3);
  });
  glow(k, lx, height * 0.34, 6 * scale, 110 * scale, 'rgba(253, 224, 71, 0.55)', 0.7);
}

function drawCyberCity(k: KitCtx): void {
  const { width, height, scale, px, timeSec } = k;
  starfield(k, 30, 0.3, k.pal.litWindow, 0.5, 9);
  skyline(k, {
    baseY: height * 0.62,
    count: 10,
    minH: 0.18,
    maxH: 0.42,
    color: k.pal.farLayer,
    parallax: 0.2,
    seed: 12,
    windows: true,
    windowColor: k.pal.accent,
  });
  skyline(k, {
    baseY: height * 0.66,
    count: 6,
    minH: 0.12,
    maxH: 0.3,
    color: k.pal.midLayer,
    parallax: 0.5,
    seed: 23,
    windows: true,
    windowColor: k.pal.litWindow,
  });
  // Hologram rings
  const hx = width * 0.5 + px * 0.3;
  k.ctx.save();
  k.ctx.strokeStyle = k.pal.accent;
  k.ctx.lineWidth = Math.max(2, 3 * scale);
  for (let i = 0; i < 3; i += 1) {
    k.ctx.globalAlpha = 0.5 - i * 0.12;
    k.ctx.beginPath();
    k.ctx.ellipse(
      hx,
      height * (0.2 + i * 0.05),
      (70 + i * 40) * scale,
      (18 + i * 10) * scale,
      0,
      0,
      Math.PI * 2,
    );
    k.ctx.stroke();
  }
  k.ctx.restore();
  // Flying light trails
  k.ctx.save();
  k.ctx.fillStyle = k.pal.litWindow;
  for (let i = 0; i < 5; i += 1) {
    const travel = ((timeSec * (0.12 + i * 0.03) + i * 0.21) % 1 + 1) % 1;
    k.ctx.globalAlpha = 0.7;
    k.ctx.fillRect(travel * width, height * (0.14 + i * 0.07), 34 * scale, 4 * scale);
  }
  k.ctx.restore();
  groundBand(k, height * 0.66, k.pal.nearLayer);
}

function drawPark(k: KitCtx): void {
  const { width, height, scale, px } = k;
  orb(k, width * 0.76 + px * 0.1, height * 0.18, 64 * scale, k.pal.accent, 0.8);
  ridge(k, {
    baseY: height * 0.56,
    amp: height * 0.06,
    points: 6,
    color: k.pal.farLayer,
    parallax: 0.2,
    seed: 3,
  });
  columns(k, {
    count: 6,
    baseY: height * 0.62,
    minH: 0.16,
    maxH: 0.26,
    widthFrac: 0.5,
    color: k.pal.midLayer,
    parallax: 0.5,
    seed: 15,
    kind: 'tree',
  });
  groundBand(k, height * 0.64, k.pal.nearLayer, 14);
  // Lamp posts
  for (let i = 0; i < 3; i += 1) {
    const lx = width * (0.18 + i * 0.32) + px * 0.7;
    k.ctx.save();
    k.ctx.strokeStyle = k.pal.outline;
    k.ctx.lineWidth = Math.max(3, 4 * scale);
    k.ctx.beginPath();
    k.ctx.moveTo(lx, height * 0.66);
    k.ctx.lineTo(lx, height * 0.44);
    k.ctx.stroke();
    k.ctx.restore();
    orb(k, lx, height * 0.43, 14 * scale, k.pal.litWindow, 0.95);
  }
}

function drawJungle(k: KitCtx): void {
  const { width, height, scale, px, timeSec } = k;
  ridge(k, {
    baseY: height * 0.5,
    amp: height * 0.1,
    points: 7,
    color: k.pal.farLayer,
    parallax: 0.2,
    seed: 4,
  });
  columns(k, {
    count: 8,
    baseY: height * 0.64,
    minH: 0.3,
    maxH: 0.46,
    widthFrac: 0.6,
    color: k.pal.midLayer,
    parallax: 0.45,
    seed: 21,
    kind: 'tree',
  });
  columns(k, {
    count: 5,
    baseY: height * 0.74,
    minH: 0.34,
    maxH: 0.5,
    widthFrac: 0.7,
    color: k.pal.nearLayer,
    parallax: 0.8,
    seed: 33,
    kind: 'tree',
  });
  // Hanging vines
  k.ctx.save();
  k.ctx.strokeStyle = k.pal.accent;
  k.ctx.lineWidth = Math.max(2, 3 * scale);
  for (let i = 0; i < 7; i += 1) {
    const vx = width * (0.08 + i * 0.14) + px * 0.6;
    const sway = Math.sin(timeSec * 0.8 + i) * 12 * scale;
    k.ctx.globalAlpha = 0.5;
    k.ctx.beginPath();
    k.ctx.moveTo(vx, 0);
    k.ctx.quadraticCurveTo(vx + sway, height * 0.2, vx + sway * 1.6, height * (0.3 + hash01(i * 3) * 0.16));
    k.ctx.stroke();
  }
  k.ctx.restore();
  fogBand(k, height * 0.46, height * 0.2, 'rgba(187, 247, 208, 0.22)', 0.8);
}

function drawCave(k: KitCtx): void {
  const { ctx, width, height, scale, px } = k;
  // Light shaft from the mouth
  lightCone(k, width * 0.34 + px * 0.2, 0, width * 0.2, height * 0.7, k.pal.litWindow, 0.2);
  // Hanging rock
  for (let i = 0; i < 9; i += 1) {
    const sx = width * (0.04 + i * 0.115) + px * 0.4;
    const len = height * (0.1 + hash01(i * 5.7) * 0.18);
    fill(k, k.pal.midLayer, () => {
      ctx.moveTo(sx - 30 * scale, 0);
      ctx.lineTo(sx + 30 * scale, 0);
      ctx.lineTo(sx, len);
      ctx.closePath();
    });
  }
  groundBand(k, resolveGroundY(height, 'cave'), k.pal.nearLayer, 10);
  // Rising rock
  for (let i = 0; i < 5; i += 1) {
    const sx = width * (0.1 + i * 0.2) + px * 0.6;
    const len = height * (0.06 + hash01(i * 8.1) * 0.12);
    fill(k, k.pal.farLayer, () => {
      ctx.moveTo(sx - 34 * scale, height * 0.7);
      ctx.lineTo(sx + 34 * scale, height * 0.7);
      ctx.lineTo(sx, height * 0.7 - len);
      ctx.closePath();
    });
  }
  // Crystals
  for (let i = 0; i < 5; i += 1) {
    const cx = width * (0.16 + i * 0.17) + px * 0.7;
    glow(k, cx, height * 0.66, 4 * scale, 60 * scale, 'rgba(56, 189, 248, 0.5)', 0.7);
    orb(k, cx, height * 0.66, 9 * scale, k.pal.accent, 0.9);
  }
}

function drawWaterfall(k: KitCtx): void {
  const { ctx, width, height, scale, px, timeSec } = k;
  // Cliff walls
  fill(k, k.pal.farLayer, () => {
    ctx.moveTo(-20, 0);
    ctx.lineTo(width * 0.34 + px * 0.3, 0);
    ctx.lineTo(width * 0.3 + px * 0.3, height * 0.68);
    ctx.lineTo(-20, height * 0.68);
    ctx.closePath();
  });
  fill(k, k.pal.midLayer, () => {
    ctx.moveTo(width + 20, 0);
    ctx.lineTo(width * 0.68 + px * 0.3, 0);
    ctx.lineTo(width * 0.72 + px * 0.3, height * 0.68);
    ctx.lineTo(width + 20, height * 0.68);
    ctx.closePath();
  });
  // Falling water streaks
  const fallX = width * 0.5 + px * 0.3;
  const fallW = width * 0.3;
  ctx.save();
  ctx.fillStyle = k.pal.accent;
  for (let i = 0; i < 16; i += 1) {
    const t = ((timeSec * (0.5 + hash01(i * 3.3) * 0.4) + hash01(i * 9.1)) % 1 + 1) % 1;
    const x = fallX - fallW * 0.5 + hash01(i * 5.9) * fallW;
    ctx.globalAlpha = 0.3 + 0.4 * (1 - t);
    ctx.fillRect(x, t * height * 0.68, 6 * scale, 70 * scale);
  }
  ctx.restore();
  fogBand(k, height * 0.56, height * 0.2, 'rgba(224, 242, 254, 0.4)', 0.9);
  waveBand(k, {
    y: height * 0.7,
    amp: 12,
    freq: 0.015,
    speed: 1.6,
    color: k.pal.nearLayer,
    bottom: height + 20,
  });
}

function drawFarm(k: KitCtx): void {
  const { ctx, width, height, scale, px, timeSec } = k;
  orb(k, width * 0.28 + px * 0.1, height * 0.22, 86 * scale, k.pal.accent, 0.7);
  ridge(k, {
    baseY: height * 0.54,
    amp: height * 0.05,
    points: 5,
    color: k.pal.farLayer,
    parallax: 0.2,
    seed: 7,
  });
  // Barn + silo
  const bx = width * 0.62 + px * 0.4;
  fill(k, k.pal.midLayer, () => {
    ctx.moveTo(bx - 120 * scale, height * 0.62);
    ctx.lineTo(bx - 120 * scale, height * 0.48);
    ctx.lineTo(bx, height * 0.4);
    ctx.lineTo(bx + 120 * scale, height * 0.48);
    ctx.lineTo(bx + 120 * scale, height * 0.62);
    ctx.closePath();
  });
  fill(k, k.pal.nearLayer, () => {
    ctx.rect(bx + 140 * scale, height * 0.36, 54 * scale, height * 0.26);
  });
  // Windmill with rotating blades
  const mx = width * 0.2 + px * 0.5;
  const my = height * 0.42;
  ctx.save();
  ctx.strokeStyle = k.pal.outline;
  ctx.lineWidth = Math.max(3, 5 * scale);
  ctx.beginPath();
  ctx.moveTo(mx - 20 * scale, height * 0.62);
  ctx.lineTo(mx, my);
  ctx.lineTo(mx + 20 * scale, height * 0.62);
  ctx.stroke();
  ctx.strokeStyle = k.pal.litWindow;
  ctx.lineWidth = Math.max(3, 4 * scale);
  for (let b = 0; b < 4; b += 1) {
    const angle = timeSec * 0.8 + (b * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(mx, my);
    ctx.lineTo(mx + Math.cos(angle) * 70 * scale, my + Math.sin(angle) * 70 * scale);
    ctx.stroke();
  }
  ctx.restore();
  // Crop rows
  groundBand(k, height * 0.62, k.pal.nearLayer);
  ctx.save();
  ctx.strokeStyle = k.pal.farLayer;
  ctx.lineWidth = Math.max(2, 3 * scale);
  for (let i = -6; i <= 6; i += 1) {
    ctx.beginPath();
    ctx.moveTo(width * 0.5 + i * width * 0.04, height * 0.62);
    ctx.lineTo(width * 0.5 + i * width * 0.2, height);
    ctx.stroke();
  }
  ctx.restore();
}

function drawVillage(k: KitCtx): void {
  const { ctx, width, height, scale, px } = k;
  orb(k, width * 0.72 + px * 0.1, height * 0.24, 70 * scale, k.pal.accent, 0.6);
  ridge(k, {
    baseY: height * 0.56,
    amp: height * 0.07,
    points: 6,
    color: k.pal.farLayer,
    parallax: 0.2,
    seed: 9,
  });
  for (let i = 0; i < 4; i += 1) {
    const hx = width * (0.1 + i * 0.24) + px * 0.45;
    const hw = width * 0.14;
    fill(k, i % 2 === 0 ? k.pal.midLayer : k.pal.nearLayer, () => {
      ctx.moveTo(hx - hw * 0.5, height * 0.62);
      ctx.lineTo(hx - hw * 0.5, height * 0.5);
      ctx.lineTo(hx, height * 0.42);
      ctx.lineTo(hx + hw * 0.5, height * 0.5);
      ctx.lineTo(hx + hw * 0.5, height * 0.62);
      ctx.closePath();
    });
    ctx.save();
    ctx.fillStyle = k.pal.litWindow;
    ctx.globalAlpha = 0.85;
    ctx.fillRect(hx - 12 * scale, height * 0.53, 24 * scale, 26 * scale);
    ctx.restore();
    smokeColumn(k, hx + hw * 0.3, height * 0.44, height * 0.12, '#cbd5e1', 3 + i * 5);
  }
  groundBand(k, height * 0.62, k.pal.nearLayer, 12);
}

function drawRiver(k: KitCtx): void {
  const { ctx, width, height, scale, px, timeSec } = k;
  ridge(k, {
    baseY: height * 0.46,
    amp: height * 0.08,
    points: 6,
    color: k.pal.farLayer,
    parallax: 0.2,
    seed: 11,
  });
  columns(k, {
    count: 5,
    baseY: height * 0.56,
    minH: 0.12,
    maxH: 0.2,
    widthFrac: 0.45,
    color: k.pal.midLayer,
    parallax: 0.45,
    seed: 17,
    kind: 'tree',
  });
  waveBand(k, {
    y: height * 0.6,
    amp: 8,
    freq: 0.014,
    speed: 1.2,
    color: k.pal.farLayer,
    bottom: height + 20,
  });
  waveBand(k, {
    y: height * 0.68,
    amp: 12,
    freq: 0.017,
    speed: -1.7,
    color: k.pal.midLayer,
    bottom: height + 20,
  });
  // Flow lines
  ctx.save();
  ctx.strokeStyle = k.pal.accent;
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = Math.max(2, 3 * scale);
  for (let i = 0; i < 6; i += 1) {
    const t = ((timeSec * 0.2 + i / 6) % 1 + 1) % 1;
    const y = height * (0.62 + i * 0.05);
    ctx.beginPath();
    ctx.moveTo(t * width, y);
    ctx.lineTo(t * width + 90 * scale, y);
    ctx.stroke();
  }
  ctx.restore();
  groundBand(k, resolveGroundY(height, 'river'), k.pal.nearLayer, 18);
  // Reeds
  for (let i = 0; i < 8; i += 1) {
    const rx = width * (0.06 + i * 0.12) + px * 0.8;
    const sway = Math.sin(timeSec * 1.3 + i) * 8 * scale;
    ctx.save();
    ctx.strokeStyle = k.pal.outline;
    ctx.lineWidth = Math.max(2, 3 * scale);
    ctx.beginPath();
    ctx.moveTo(rx, height * 0.8);
    ctx.quadraticCurveTo(rx + sway, height * 0.7, rx + sway * 1.6, height * 0.64);
    ctx.stroke();
    ctx.restore();
  }
}

function drawTundra(k: KitCtx): void {
  const { ctx, width, height, scale, timeSec } = k;
  // Aurora bands
  ctx.save();
  for (let band = 0; band < 3; band += 1) {
    const grad = ctx.createLinearGradient(0, height * 0.06, 0, height * 0.4);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    grad.addColorStop(0.5, band === 1 ? 'rgba(52, 211, 153, 0.35)' : 'rgba(56, 189, 248, 0.28)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.globalAlpha = 0.6 + 0.4 * Math.sin(timeSec * 0.7 + band * 2);
    ctx.beginPath();
    ctx.moveTo(-20, height * 0.3);
    for (let x = -20; x <= width + 20; x += 40 * scale) {
      ctx.lineTo(
        x,
        height * (0.14 + band * 0.05) + Math.sin(x * 0.006 + timeSec * 0.5 + band) * 40 * scale,
      );
    }
    ctx.lineTo(width + 20, height * 0.4);
    ctx.lineTo(-20, height * 0.4);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  starfield(k, 30, 0.3, '#f8fafc', 0.6, 5);
  ridge(k, {
    baseY: height * 0.56,
    amp: height * 0.08,
    points: 7,
    color: k.pal.farLayer,
    parallax: 0.2,
    seed: 13,
    jag: 24,
  });
  columns(k, {
    count: 6,
    baseY: height * 0.62,
    minH: 0.08,
    maxH: 0.14,
    widthFrac: 0.3,
    color: k.pal.midLayer,
    parallax: 0.45,
    seed: 19,
    kind: 'cone',
  });
  groundBand(k, height * 0.62, k.pal.nearLayer, 16);
}

function drawVolcano(k: KitCtx): void {
  const { ctx, width, height, scale, px } = k;
  // Plume
  smokeColumn(k, width * 0.5 + px * 0.3, height * 0.2, height * 0.18, '#57534e', 31);
  // Cone
  fill(k, k.pal.midLayer, () => {
    ctx.moveTo(width * 0.1 + px * 0.3, height * 0.66);
    ctx.lineTo(width * 0.44 + px * 0.3, height * 0.22);
    ctx.lineTo(width * 0.56 + px * 0.3, height * 0.22);
    ctx.lineTo(width * 0.9 + px * 0.3, height * 0.66);
    ctx.closePath();
  });
  // Crater glow
  glow(k, width * 0.5 + px * 0.3, height * 0.22, 10 * scale, 190 * scale, 'rgba(249, 115, 22, 0.6)', 0.8);
  // Lava rivers
  ctx.save();
  ctx.strokeStyle = k.pal.accent;
  ctx.lineWidth = Math.max(4, 7 * scale);
  ctx.globalAlpha = 0.85;
  for (let i = 0; i < 3; i += 1) {
    ctx.beginPath();
    ctx.moveTo(width * (0.46 + i * 0.04) + px * 0.3, height * 0.24);
    ctx.quadraticCurveTo(
      width * (0.4 + i * 0.1) + px * 0.3,
      height * 0.44,
      width * (0.3 + i * 0.2) + px * 0.3,
      height * 0.66,
    );
    ctx.stroke();
  }
  ctx.restore();
  groundBand(k, height * 0.66, k.pal.nearLayer, 8);
}

function drawCanyon(k: KitCtx): void {
  const { ctx, width, height, scale, px } = k;
  orb(k, width * 0.5 + px * 0.1, height * 0.2, 76 * scale, k.pal.accent, 0.7);
  // Layered walls on both sides
  for (let layerIdx = 0; layerIdx < 3; layerIdx += 1) {
    const inset = 0.14 + layerIdx * 0.1;
    const color = layerIdx === 0 ? k.pal.farLayer : layerIdx === 1 ? k.pal.midLayer : k.pal.nearLayer;
    fill(k, color, () => {
      ctx.moveTo(-20, height);
      ctx.lineTo(-20, height * 0.1);
      ctx.lineTo(width * inset + px * (0.2 + layerIdx * 0.2), height * 0.12);
      ctx.lineTo(width * (inset + 0.06) + px * (0.2 + layerIdx * 0.2), height * 0.42);
      ctx.lineTo(width * inset + px * (0.2 + layerIdx * 0.2), height * 0.7);
      ctx.lineTo(-20, height);
      ctx.closePath();
    });
    fill(k, color, () => {
      ctx.moveTo(width + 20, height);
      ctx.lineTo(width + 20, height * 0.1);
      ctx.lineTo(width * (1 - inset) + px * (0.2 + layerIdx * 0.2), height * 0.12);
      ctx.lineTo(width * (1 - inset - 0.06) + px * (0.2 + layerIdx * 0.2), height * 0.42);
      ctx.lineTo(width * (1 - inset) + px * (0.2 + layerIdx * 0.2), height * 0.7);
      ctx.lineTo(width + 20, height);
      ctx.closePath();
    });
  }
  waveBand(k, {
    y: height * 0.72,
    amp: 8,
    freq: 0.016,
    speed: 1.1,
    color: k.pal.accent,
    bottom: height + 20,
  });
}

function drawSwamp(k: KitCtx): void {
  const { ctx, width, height, scale, px, timeSec } = k;
  columns(k, {
    count: 7,
    baseY: height * 0.62,
    minH: 0.26,
    maxH: 0.4,
    widthFrac: 0.22,
    color: k.pal.farLayer,
    parallax: 0.3,
    seed: 27,
    kind: 'cross',
  });
  waveBand(k, {
    y: height * 0.62,
    amp: 6,
    freq: 0.012,
    speed: 0.8,
    color: k.pal.midLayer,
    bottom: height + 20,
  });
  // Lily pads
  for (let i = 0; i < 7; i += 1) {
    const lx = width * (0.08 + i * 0.13) + px * 0.6;
    const ly = height * (0.68 + hash01(i * 4.1) * 0.16);
    fill(k, k.pal.accent, () => {
      ctx.ellipse(lx, ly, 30 * scale, 10 * scale, 0, 0, Math.PI * 2);
    });
  }
  // Reeds
  for (let i = 0; i < 10; i += 1) {
    const rx = width * (0.04 + i * 0.1) + px * 0.8;
    const sway = Math.sin(timeSec * 0.9 + i) * 6 * scale;
    ctx.save();
    ctx.strokeStyle = k.pal.nearLayer;
    ctx.lineWidth = Math.max(2, 3 * scale);
    ctx.beginPath();
    ctx.moveTo(rx, height * 0.74);
    ctx.lineTo(rx + sway, height * 0.52);
    ctx.stroke();
    ctx.restore();
  }
  fogBand(k, height * 0.44, height * 0.24, 'rgba(217, 249, 157, 0.2)', 0.9);
  // Fireflies
  for (let i = 0; i < 12; i += 1) {
    const fx = hash01(i * 3.7) * width;
    const fy = height * (0.4 + hash01(i * 6.1) * 0.3);
    const pulse = 0.4 + 0.6 * Math.abs(Math.sin(timeSec * 1.6 + i));
    orb(k, fx, fy, 4 * scale, k.pal.litWindow, pulse);
  }
}

function drawPalace(k: KitCtx): void {
  const { ctx, width, height, scale, px } = k;
  orb(k, width * 0.5 + px * 0.1, height * 0.2, 100 * scale, k.pal.accent, 0.35);
  // Central dome
  fill(k, k.pal.farLayer, () => {
    ctx.moveTo(width * 0.34 + px * 0.3, height * 0.62);
    ctx.lineTo(width * 0.34 + px * 0.3, height * 0.42);
    ctx.quadraticCurveTo(
      width * 0.5 + px * 0.3,
      height * 0.14,
      width * 0.66 + px * 0.3,
      height * 0.42,
    );
    ctx.lineTo(width * 0.66 + px * 0.3, height * 0.62);
    ctx.closePath();
  });
  // Flanking towers
  columns(k, {
    count: 4,
    baseY: height * 0.62,
    minH: 0.34,
    maxH: 0.42,
    widthFrac: 0.12,
    color: k.pal.midLayer,
    parallax: 0.3,
    seed: 5,
    kind: 'spire',
  });
  // Arches
  ctx.save();
  ctx.fillStyle = k.pal.litWindow;
  ctx.globalAlpha = 0.75;
  for (let i = 0; i < 5; i += 1) {
    const ax = width * (0.36 + i * 0.06) + px * 0.3;
    ctx.beginPath();
    ctx.rect(ax, height * 0.5, width * 0.03, height * 0.12);
    ctx.fill();
  }
  ctx.restore();
  groundBand(k, height * 0.62, k.pal.nearLayer);
  // Fountain
  glow(k, width * 0.5 + px * 0.6, height * 0.72, 6 * scale, 90 * scale, 'rgba(254, 240, 138, 0.4)', 0.6);
}

function drawBattlefield(k: KitCtx): void {
  const { ctx, width, height, scale, px } = k;
  smokeColumn(k, width * 0.24 + px * 0.3, height * 0.5, height * 0.34, '#57534e', 41);
  smokeColumn(k, width * 0.76 + px * 0.3, height * 0.48, height * 0.38, '#44403c', 47);
  ridge(k, {
    baseY: height * 0.6,
    amp: height * 0.06,
    points: 7,
    color: k.pal.farLayer,
    parallax: 0.25,
    seed: 29,
    jag: 16,
  });
  // Spears and banners
  for (let i = 0; i < 12; i += 1) {
    const sx = width * (0.05 + i * 0.082) + px * 0.5;
    const sh = height * (0.14 + hash01(i * 3.9) * 0.14);
    ctx.save();
    ctx.strokeStyle = k.pal.nearLayer;
    ctx.lineWidth = Math.max(2, 4 * scale);
    ctx.beginPath();
    ctx.moveTo(sx, height * 0.66);
    ctx.lineTo(sx + 6 * scale, height * 0.66 - sh);
    ctx.stroke();
    ctx.restore();
    if (i % 3 === 0) {
      fill(k, k.pal.accent, () => {
        ctx.moveTo(sx + 6 * scale, height * 0.66 - sh);
        ctx.lineTo(sx + 46 * scale, height * 0.66 - sh + 12 * scale);
        ctx.lineTo(sx + 6 * scale, height * 0.66 - sh + 30 * scale);
        ctx.closePath();
      });
    }
  }
  groundBand(k, height * 0.66, k.pal.nearLayer, 10);
  glow(k, width * 0.5 + px * 0.3, height * 0.6, 20 * scale, width * 0.5, 'rgba(249, 115, 22, 0.3)', 0.6);
}

function drawCastle(k: KitCtx): void {
  const { ctx, width, height, scale, px } = k;
  orb(k, width * 0.78 + px * 0.1, height * 0.18, 56 * scale, k.pal.accent, 0.55);
  // Curtain wall with battlements
  fill(k, k.pal.midLayer, () => {
    ctx.rect(-20, height * 0.46, width + 40, height * 0.2);
  });
  for (let i = 0; i < 14; i += 1) {
    const mx = (i / 14) * (width + 40) - 20;
    fill(k, k.pal.midLayer, () => {
      ctx.rect(mx, height * 0.43, (width + 40) / 28, height * 0.04);
    });
  }
  // Towers
  for (let i = 0; i < 3; i += 1) {
    const tx = width * (0.16 + i * 0.34) + px * 0.3;
    fill(k, k.pal.farLayer, () => {
      ctx.rect(tx - 46 * scale, height * 0.24, 92 * scale, height * 0.42);
      ctx.moveTo(tx - 60 * scale, height * 0.24);
      ctx.lineTo(tx, height * 0.14);
      ctx.lineTo(tx + 60 * scale, height * 0.24);
      ctx.closePath();
    });
  }
  // Gate
  fill(k, k.pal.nearLayer, () => {
    ctx.moveTo(width * 0.5 + px * 0.3, height * 0.66);
    ctx.lineTo(width * 0.5 + px * 0.3, height * 0.52);
    ctx.quadraticCurveTo(
      width * 0.5 + px * 0.3,
      height * 0.44,
      width * 0.58 + px * 0.3,
      height * 0.52,
    );
    ctx.lineTo(width * 0.58 + px * 0.3, height * 0.66);
    ctx.closePath();
  });
  groundBand(k, height * 0.66, k.pal.nearLayer);
}

function drawRuins(k: KitCtx): void {
  const { ctx, width, height, scale, px } = k;
  orb(k, width * 0.3 + px * 0.1, height * 0.2, 70 * scale, k.pal.accent, 0.5);
  // Broken columns of varying heights
  for (let i = 0; i < 6; i += 1) {
    const cx = width * (0.1 + i * 0.16) + px * 0.4;
    const ch = height * (0.12 + hash01(i * 6.3) * 0.28);
    fill(k, i % 2 === 0 ? k.pal.midLayer : k.pal.farLayer, () => {
      ctx.rect(cx - 26 * scale, height * 0.66 - ch, 52 * scale, ch);
    });
  }
  // Fallen arch
  fill(k, k.pal.nearLayer, () => {
    ctx.moveTo(width * 0.14 + px * 0.5, height * 0.66);
    ctx.lineTo(width * 0.26 + px * 0.5, height * 0.46);
    ctx.lineTo(width * 0.36 + px * 0.5, height * 0.5);
    ctx.lineTo(width * 0.34 + px * 0.5, height * 0.66);
    ctx.closePath();
  });
  // Vines
  ctx.save();
  ctx.strokeStyle = k.pal.accent;
  ctx.lineWidth = Math.max(2, 3 * scale);
  ctx.globalAlpha = 0.7;
  for (let i = 0; i < 5; i += 1) {
    const vx = width * (0.16 + i * 0.16) + px * 0.4;
    ctx.beginPath();
    ctx.moveTo(vx, height * 0.66);
    ctx.quadraticCurveTo(vx + 20 * scale, height * 0.56, vx - 10 * scale, height * 0.48);
    ctx.stroke();
  }
  ctx.restore();
  groundBand(k, height * 0.66, k.pal.nearLayer, 10);
}

function drawPyramid(k: KitCtx): void {
  const { ctx, width, height, scale, px } = k;
  orb(k, width * 0.74 + px * 0.1, height * 0.2, 90 * scale, k.pal.accent, 0.8);
  const pyramids = [
    { x: 0.3, base: 0.32, h: 0.36, color: k.pal.farLayer, parallax: 0.2 },
    { x: 0.62, base: 0.26, h: 0.28, color: k.pal.midLayer, parallax: 0.3 },
    { x: 0.86, base: 0.18, h: 0.2, color: k.pal.farLayer, parallax: 0.25 },
  ];
  for (const p of pyramids) {
    const cx = width * p.x + px * p.parallax;
    const half = width * p.base * 0.5;
    fill(k, p.color, () => {
      ctx.moveTo(cx, height * (0.66 - p.h));
      ctx.lineTo(cx + half, height * 0.66);
      ctx.lineTo(cx - half, height * 0.66);
      ctx.closePath();
    });
  }
  groundBand(k, height * 0.66, k.pal.nearLayer, 22);
  // Sand ripples
  ctx.save();
  ctx.strokeStyle = k.pal.farLayer;
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = Math.max(2, 3 * scale);
  for (let i = 0; i < 4; i += 1) {
    const y = height * (0.72 + i * 0.06);
    ctx.beginPath();
    ctx.moveTo(-20, y);
    ctx.quadraticCurveTo(width * 0.5, y - 14 * scale, width + 20, y);
    ctx.stroke();
  }
  ctx.restore();
}

function drawGraveyard(k: KitCtx): void {
  const { ctx, width, height, scale, px } = k;
  starfield(k, 24, 0.34, k.pal.litWindow, 0.5, 13);
  orb(k, width * 0.76 + px * 0.1, height * 0.18, 62 * scale, k.pal.accent, 0.8);
  ridge(k, {
    baseY: height * 0.56,
    amp: height * 0.05,
    points: 6,
    color: k.pal.farLayer,
    parallax: 0.2,
    seed: 17,
  });
  columns(k, {
    count: 9,
    baseY: height * 0.66,
    minH: 0.07,
    maxH: 0.14,
    widthFrac: 0.3,
    color: k.pal.midLayer,
    parallax: 0.45,
    seed: 37,
    kind: 'cross',
  });
  // Dead tree
  const tx = width * 0.2 + px * 0.6;
  ctx.save();
  ctx.strokeStyle = k.pal.nearLayer;
  ctx.lineWidth = Math.max(4, 8 * scale);
  ctx.beginPath();
  ctx.moveTo(tx, height * 0.66);
  ctx.lineTo(tx, height * 0.36);
  ctx.moveTo(tx, height * 0.48);
  ctx.lineTo(tx + 70 * scale, height * 0.34);
  ctx.moveTo(tx, height * 0.44);
  ctx.lineTo(tx - 60 * scale, height * 0.3);
  ctx.stroke();
  ctx.restore();
  groundBand(k, height * 0.66, k.pal.nearLayer, 12);
  fogBand(k, height * 0.54, height * 0.2, 'rgba(147, 197, 253, 0.22)', 0.9);
}

function drawDungeon(k: KitCtx): void {
  const { ctx, width, height, scale, px } = k;
  interiorShell(k, {
    floorY: height * GROUND_Y,
    wallColor: k.pal.midLayer,
    floorColor: k.pal.nearLayer,
    trimColor: k.pal.farLayer,
  });
  // Stone blocks
  ctx.save();
  ctx.strokeStyle = k.pal.farLayer;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = Math.max(2, 3 * scale);
  const rowH = height * 0.07;
  for (let r = 0; r < 8; r += 1) {
    const y = height * 0.06 + r * rowH;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
    const cols = 6;
    for (let c = 0; c < cols; c += 1) {
      const x = ((c + (r % 2) * 0.5) / cols) * width + px * 0.3;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + rowH);
      ctx.stroke();
    }
  }
  ctx.restore();
  // Bars
  for (let i = 0; i < 7; i += 1) {
    const bx = width * (0.3 + i * 0.07) + px * 0.4;
    fill(k, k.pal.nearLayer, () => {
      ctx.rect(bx, height * 0.18, 12 * scale, height * 0.48);
    });
  }
  // Torches
  for (let i = 0; i < 2; i += 1) {
    const tx = width * (0.12 + i * 0.76) + px * 0.5;
    fill(k, k.pal.farLayer, () => {
      ctx.rect(tx - 6 * scale, height * 0.34, 12 * scale, 60 * scale);
    });
    flame(k, tx, height * 0.34, 34 * scale, i * 7);
  }
}

function drawSpaceship(k: KitCtx): void {
  const { ctx, width, height, scale, px } = k;
  // Corridor ribs in perspective
  for (let i = 0; i < 5; i += 1) {
    const t = i / 4;
    const inset = 0.04 + t * 0.3;
    ctx.save();
    ctx.strokeStyle = i % 2 === 0 ? k.pal.accent : k.pal.farLayer;
    ctx.globalAlpha = 0.35 + t * 0.4;
    ctx.lineWidth = Math.max(3, 6 * scale);
    ctx.beginPath();
    ctx.moveTo(width * inset + px * 0.2, height * inset);
    ctx.lineTo(width * (1 - inset) + px * 0.2, height * inset);
    ctx.lineTo(width * (1 - inset) + px * 0.2, height * (1 - inset));
    ctx.lineTo(width * inset + px * 0.2, height * (1 - inset));
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }
  // Viewport with stars
  const vx = width * 0.5 + px * 0.2;
  const vy = height * 0.36;
  orb(k, vx, vy, width * 0.16, k.pal.nearLayer, 1);
  starfield(k, 14, 1, k.pal.litWindow, 0.8, 17);
  ctx.save();
  ctx.strokeStyle = k.pal.accent;
  ctx.lineWidth = Math.max(4, 7 * scale);
  ctx.beginPath();
  ctx.arc(vx, vy, width * 0.16, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  // Console glow
  fill(k, k.pal.farLayer, () => {
    ctx.rect(width * 0.14 + px * 0.5, height * 0.58, width * 0.72, height * 0.1);
  });
  ctx.save();
  ctx.fillStyle = k.pal.accent;
  ctx.globalAlpha = 0.7;
  for (let i = 0; i < 8; i += 1) {
    ctx.fillRect(width * (0.17 + i * 0.085) + px * 0.5, height * 0.6, width * 0.05, height * 0.03);
  }
  ctx.restore();
}

function drawSpace(k: KitCtx): void {
  const { ctx, width, height, scale, px, timeSec } = k;
  starfield(k, 60, 1, k.pal.litWindow, 0.85, 3);
  // Nebula blobs
  glow(k, width * 0.3 + px * 0.1, height * 0.32, 20 * scale, width * 0.42, 'rgba(167, 139, 250, 0.35)', 0.8);
  glow(k, width * 0.74 + px * 0.15, height * 0.5, 20 * scale, width * 0.34, 'rgba(56, 189, 248, 0.3)', 0.7);
  // Ringed planet
  const pxp = width * 0.62 + px * 0.25;
  const pyp = height * 0.34;
  orb(k, pxp, pyp, 110 * scale, k.pal.farLayer, 1);
  ctx.save();
  ctx.strokeStyle = k.pal.accent;
  ctx.lineWidth = Math.max(4, 8 * scale);
  ctx.globalAlpha = 0.85;
  ctx.beginPath();
  ctx.ellipse(pxp, pyp, 190 * scale, 46 * scale, -0.3, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  // Drifting asteroids
  for (let i = 0; i < 7; i += 1) {
    const travel = ((timeSec * 0.03 + hash01(i * 4.7)) % 1 + 1) % 1;
    const ax = travel * (width + 200 * scale) - 100 * scale;
    const ay = height * (0.6 + hash01(i * 9.3) * 0.34);
    orb(k, ax, ay, (14 + hash01(i * 2.9) * 22) * scale, k.pal.nearLayer, 1);
  }
}

function drawMoonSurface(k: KitCtx): void {
  const { ctx, width, height, scale, px } = k;
  starfield(k, 46, 0.5, '#f8fafc', 0.8, 7);
  // Earth in the sky
  orb(k, width * 0.72 + px * 0.1, height * 0.2, 76 * scale, k.pal.accent, 0.9);
  glow(k, width * 0.72 + px * 0.1, height * 0.2, 40 * scale, 150 * scale, 'rgba(56, 189, 248, 0.3)', 0.6);
  ridge(k, {
    baseY: height * 0.56,
    amp: height * 0.05,
    points: 7,
    color: k.pal.farLayer,
    parallax: 0.2,
    seed: 23,
  });
  groundBand(k, height * 0.6, k.pal.midLayer, 14);
  // Craters
  for (let i = 0; i < 6; i += 1) {
    const cx = width * (0.1 + i * 0.16) + px * 0.6;
    const cy = height * (0.66 + hash01(i * 3.1) * 0.2);
    fill(k, k.pal.nearLayer, () => {
      ctx.ellipse(cx, cy, (40 + hash01(i * 7.7) * 50) * scale, 14 * scale, 0, 0, Math.PI * 2);
    });
  }
  // Lander
  const lx = width * 0.24 + px * 0.5;
  fill(k, k.pal.nearLayer, () => {
    ctx.rect(lx - 40 * scale, height * 0.48, 80 * scale, height * 0.08);
    ctx.moveTo(lx - 60 * scale, height * 0.62);
    ctx.lineTo(lx - 30 * scale, height * 0.56);
    ctx.lineTo(lx + 30 * scale, height * 0.56);
    ctx.lineTo(lx + 60 * scale, height * 0.62);
    ctx.closePath();
  });
}

function drawVrGrid(k: KitCtx): void {
  const { ctx, width, height, scale, px, timeSec } = k;
  // Horizon glow
  glow(k, width * 0.5 + px * 0.2, height * 0.56, 20 * scale, width * 0.6, 'rgba(244, 114, 182, 0.35)', 0.8);
  gridFloor(k, height * 0.56, k.pal.accent, 12);
  // Floating wireframes
  for (let i = 0; i < 5; i += 1) {
    const fx = width * (0.14 + i * 0.18) + px * 0.4;
    const fy = height * (0.2 + hash01(i * 5.1) * 0.22) + Math.sin(timeSec * 0.9 + i) * 14 * scale;
    const size = (40 + hash01(i * 8.3) * 40) * scale;
    ctx.save();
    ctx.strokeStyle = i % 2 === 0 ? k.pal.litWindow : k.pal.accent;
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = Math.max(2, 3 * scale);
    ctx.beginPath();
    ctx.rect(fx - size * 0.5, fy - size * 0.5, size, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(fx - size * 0.5, fy - size * 0.5);
    ctx.lineTo(fx + size * 0.5, fy + size * 0.5);
    ctx.moveTo(fx + size * 0.5, fy - size * 0.5);
    ctx.lineTo(fx - size * 0.5, fy + size * 0.5);
    ctx.stroke();
    ctx.restore();
  }
}

function drawAbyss(k: KitCtx): void {
  const { ctx, width, height, scale, px, timeSec } = k;
  // Faint shafts from far above
  for (let i = 0; i < 3; i += 1) {
    lightCone(
      k,
      width * (0.24 + i * 0.26) + px * 0.2,
      0,
      width * 0.12,
      height * 0.8,
      'rgba(45, 212, 191, 0.35)',
      0.28,
    );
  }
  // Rock spires rising out of the dark
  for (let i = 0; i < 6; i += 1) {
    const sx = width * (0.08 + i * 0.17) + px * 0.4;
    const sh = height * (0.12 + hash01(i * 4.9) * 0.2);
    fill(k, k.pal.farLayer, () => {
      ctx.moveTo(sx - 36 * scale, height);
      ctx.lineTo(sx, height - sh);
      ctx.lineTo(sx + 36 * scale, height);
      ctx.closePath();
    });
  }
  // Drifting motes
  for (let i = 0; i < 26; i += 1) {
    const rise = ((timeSec * 0.04 + hash01(i * 6.7)) % 1 + 1) % 1;
    const mx = hash01(i * 3.3) * width;
    const my = height - rise * height;
    orb(k, mx, my, (2 + hash01(i * 9.9) * 3) * scale, k.pal.accent, 0.25 + 0.5 * (1 - rise));
  }
}

const KIT_WORLD_DRAWERS: Record<KitSceneSetting, (k: KitCtx) => void> = {
  kitchen: drawKitchen,
  library: drawLibrary,
  laboratory: drawLaboratory,
  factory: drawFactory,
  garage: drawGarage,
  cafe: drawCafe,
  courtroom: drawCourtroom,
  temple: drawTemple,
  alley: drawAlley,
  construction: drawConstruction,
  highway: drawHighway,
  airport: drawAirport,
  train_station: drawTrainStation,
  subway: drawSubway,
  bridge: drawBridge,
  harbor: drawHarbor,
  cyber_city: drawCyberCity,
  park: drawPark,
  jungle: drawJungle,
  cave: drawCave,
  waterfall: drawWaterfall,
  farm: drawFarm,
  village: drawVillage,
  river: drawRiver,
  tundra: drawTundra,
  volcano: drawVolcano,
  canyon: drawCanyon,
  swamp: drawSwamp,
  palace: drawPalace,
  battlefield: drawBattlefield,
  castle: drawCastle,
  ruins: drawRuins,
  pyramid: drawPyramid,
  graveyard: drawGraveyard,
  dungeon: drawDungeon,
  spaceship: drawSpaceship,
  space: drawSpace,
  moon_surface: drawMoonSurface,
  vr_grid: drawVrGrid,
  abyss: drawAbyss,
};

/** Full backdrop for a kit location. The caller has already filled the sky. */
export function drawKitWorld(
  ctx: KitCanvas2DContext,
  opts: KitWorldOptions,
  setting: SceneSetting,
  pal: KitPalette,
): void {
  if (!isKitSceneSetting(setting)) {
    return;
  }
  const k: KitCtx = {
    ctx,
    width: opts.width,
    height: opts.height,
    scale: opts.scale,
    px: opts.cameraOffsetXFrac * opts.width,
    timeSec: opts.timeSec,
    style: opts.style,
    pal,
    seed: opts.scene.id * 57 + 3,
  };
  KIT_WORLD_DRAWERS[setting](k);
}

/* ------------------------------------------------------------------ *
 * Hand-drawn variant for the whiteboard and stickman ink stages
 * ------------------------------------------------------------------ */

export interface KitInk {
  line(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    options?: { color?: string; width?: number; glow?: boolean },
  ): void;
  rect(
    x: number,
    y: number,
    w: number,
    h: number,
    options?: { color?: string; width?: number; glow?: boolean; fill?: string },
  ): void;
  circle(
    x: number,
    y: number,
    diameter: number,
    options?: { color?: string; width?: number; glow?: boolean; fill?: string },
  ): void;
  curve(
    points: Array<[number, number]>,
    options?: { color?: string; width?: number; glow?: boolean },
  ): void;
  moon(x: number, y: number, radius: number): void;
}

type KitSilhouette =
  | 'interior'
  | 'skyline'
  | 'ridge'
  | 'columns'
  | 'cave'
  | 'grid'
  | 'space'
  | 'water';

const KIT_SILHOUETTES: Record<KitSceneSetting, KitSilhouette> = {
  kitchen: 'interior',
  library: 'interior',
  laboratory: 'interior',
  factory: 'skyline',
  garage: 'interior',
  cafe: 'interior',
  courtroom: 'columns',
  temple: 'columns',
  alley: 'skyline',
  construction: 'skyline',
  highway: 'ridge',
  airport: 'skyline',
  train_station: 'columns',
  subway: 'cave',
  bridge: 'ridge',
  harbor: 'water',
  cyber_city: 'skyline',
  park: 'columns',
  jungle: 'columns',
  cave: 'cave',
  waterfall: 'water',
  farm: 'ridge',
  village: 'ridge',
  river: 'water',
  tundra: 'ridge',
  volcano: 'ridge',
  canyon: 'cave',
  swamp: 'water',
  palace: 'columns',
  battlefield: 'ridge',
  castle: 'skyline',
  ruins: 'columns',
  pyramid: 'ridge',
  graveyard: 'columns',
  dungeon: 'cave',
  spaceship: 'grid',
  space: 'space',
  moon_surface: 'ridge',
  vr_grid: 'grid',
  abyss: 'space',
};

/** Hand-drawn props so every kit location reads differently in ink styles. */
export function drawKitInkProps(
  opts: KitWorldOptions,
  setting: SceneSetting,
  pal: KitPalette,
  ink: KitInk,
): void {
  if (!isKitSceneSetting(setting)) {
    return;
  }
  const { width, height, scale, timeSec } = opts;
  const px = opts.cameraOffsetXFrac * width * 0.4;
  const seed = opts.scene.id * 41 + 7;
  const groundY = height * 0.66;
  const kind = KIT_SILHOUETTES[setting];

  switch (kind) {
    case 'interior': {
      ink.rect(width * 0.14 + px * 0.4, height * 0.14, width * 0.3, height * 0.2, {
        fill: pal.farLayer,
      });
      ink.line(width * 0.29 + px * 0.4, height * 0.14, width * 0.29 + px * 0.4, height * 0.34, {
        width: 2 * scale,
      });
      ink.rect(width * 0.2 + px * 0.7, groundY - 74 * scale, width * 0.6, 74 * scale, {
        fill: pal.midLayer,
      });
      for (let i = 0; i < 3; i += 1) {
        ink.circle(width * (0.56 + i * 0.11) + px * 0.5, height * 0.3, 34 * scale, {
          color: i === 1 ? pal.accent : undefined,
          glow: i === 1,
        });
      }
      break;
    }
    case 'skyline': {
      const count = 5;
      const stepW = width / count;
      for (let i = 0; i < count; i += 1) {
        const bH = height * (0.12 + hash01(i * 11 + seed) * 0.2);
        ink.rect(i * stepW + 10 * scale + px * 0.5, groundY - bH, stepW - 22 * scale, bH, {
          fill: pal.farLayer,
        });
      }
      ink.moon(width * 0.8 + px * 0.2, height * 0.18, 34 * scale);
      break;
    }
    case 'ridge': {
      ink.curve(
        [
          [0, groundY - 30 * scale],
          [width * 0.24, height * 0.3],
          [width * 0.44, groundY - 80 * scale],
          [width * 0.64, height * 0.26],
          [width * 0.84, groundY - 60 * scale],
          [width, height * 0.34],
        ],
        { width: 3 * scale },
      );
      ink.moon(width * 0.78 + px * 0.2, height * 0.16, 32 * scale);
      break;
    }
    case 'columns': {
      const count = 4;
      for (let i = 0; i < count; i += 1) {
        const cx = width * (0.14 + i * 0.24) + px * 0.5;
        const ch = height * (0.16 + hash01(i * 7 + seed) * 0.14);
        ink.line(cx, groundY, cx, groundY - ch, { width: 4 * scale });
        ink.circle(cx, groundY - ch - 20 * scale, 36 * scale, {
          color: i % 2 === 0 ? pal.accent : undefined,
          glow: i % 2 === 0,
        });
      }
      break;
    }
    case 'cave': {
      for (let i = 0; i < 6; i += 1) {
        const sx = width * (0.1 + i * 0.16) + px * 0.4;
        const len = height * (0.1 + hash01(i * 5 + seed) * 0.14);
        ink.line(sx - 22 * scale, 0, sx, len, { width: 3 * scale });
        ink.line(sx + 22 * scale, 0, sx, len, { width: 3 * scale });
      }
      ink.circle(width * 0.5 + px * 0.3, groundY - 90 * scale, 60 * scale, {
        color: pal.accent,
        glow: true,
      });
      break;
    }
    case 'grid': {
      for (let i = 0; i < 4; i += 1) {
        const y = groundY + i * 26 * scale;
        ink.line(0, y, width, y, { color: pal.accent, width: 2 * scale, glow: i === 0 });
      }
      for (let i = -3; i <= 3; i += 1) {
        ink.line(
          width * 0.5 + i * width * 0.06,
          groundY,
          width * 0.5 + i * width * 0.3,
          height,
          { color: pal.accent, width: 2 * scale },
        );
      }
      ink.rect(width * 0.38 + px * 0.3, height * 0.2, width * 0.24, height * 0.16, {
        color: pal.litWindow,
        glow: true,
      });
      break;
    }
    case 'space': {
      for (let i = 0; i < 22; i += 1) {
        const sx = hash01(i * 3 + seed) * width;
        const sy = hash01(i * 7 + seed + 2) * height * 0.55;
        ink.circle(sx, sy, (4 + hash01(i * 11) * 6) * scale, {
          color: i % 4 === 0 ? pal.accent : undefined,
          width: 1.5 * scale,
        });
      }
      ink.moon(width * 0.7 + px * 0.2, height * 0.24, 48 * scale);
      break;
    }
    case 'water': {
      for (let w = 0; w < 3; w += 1) {
        const y = groundY + (w - 1) * 30 * scale;
        ink.curve(
          [
            [0, y],
            [width * 0.24, y - 14 * scale],
            [width * 0.5, y + 12 * scale],
            [width * 0.76, y - 14 * scale],
            [width, y],
          ],
          { color: pal.accent, width: 2.4 * scale, glow: w === 0 },
        );
      }
      ink.moon(width * 0.74 + px * 0.2, height * 0.2, 30 * scale);
      break;
    }
  }

  // One animated accent per location so no two ink stages look identical.
  const pulse = Math.sin(timeSec * 1.4 + seed);
  ink.circle(
    width * (0.5 + 0.3 * hash01(seed + 1)) + px * 0.3,
    height * (0.3 + 0.1 * pulse * 0.2),
    (18 + 10 * Math.abs(pulse)) * scale,
    { color: pal.litWindow, glow: true, width: 2 * scale },
  );
}
