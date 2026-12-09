import type {
  AspectRatio,
  CaptionPosition,
  CaptionStyle,
  Theme,
  VisualStyle,
} from '../types/script';
import type { TimedWord } from '../types/timeline';
import { getStyleCaptionFont, STUDIO_FONT_FAMILIES } from './fonts';

export type CaptionCanvasContext =
  | CanvasRenderingContext2D
  | OffscreenCanvasRenderingContext2D;

export interface CaptionColors {
  text: string;
  active: string;
  stroke: string;
  accent: string;
}

export interface StyledCaptionParams {
  ctx: CaptionCanvasContext;
  /** Words of the currently active caption chunk. */
  words: TimedWord[];
  activeWordIndex: number;
  timeSec: number;
  width: number;
  height: number;
  aspectRatio: AspectRatio;
  visualStyle: VisualStyle;
  captionStyle: CaptionStyle;
  captionPosition: CaptionPosition;
  /** User caption size multiplier (0.5–2). */
  captionScale: number;
  /** Canvas scale relative to a 1080px short edge. */
  canvasScale: number;
  theme: Theme;
  colors: CaptionColors;
}

interface MeasuredWord {
  raw: string;
  display: string;
  width: number;
  isActive: boolean;
}

interface CaptionLayout {
  lines: MeasuredWord[][];
  fontSize: number;
  lineHeight: number;
  gap: number;
  maxLineWidth: number;
  blockWidth: number;
  blockHeight: number;
  anchorY: number;
}

const UPPERCASE_STYLES: ReadonlySet<CaptionStyle> = new Set([
  'hormozi_pop',
  'editorial_box',
  'comic_burst',
]);

const CARD_BG: Record<Theme, string> = {
  dark_gold: 'rgba(10, 10, 14, 0.72)',
  neon: 'rgba(6, 10, 24, 0.72)',
  clean_light: 'rgba(15, 23, 42, 0.72)',
};

export function resolveCaptionFont(
  captionStyle: CaptionStyle,
  visualStyle: VisualStyle,
  sizePx: number,
): string {
  if (captionStyle === 'typewriter_mono') {
    return `700 ${sizePx}px "Courier New", ui-monospace, SFMono-Regular, monospace`;
  }
  if (captionStyle === 'comic_burst') {
    return `${sizePx}px ${STUDIO_FONT_FAMILIES.bangers}, ${STUDIO_FONT_FAMILIES.montserrat}, sans-serif`;
  }
  return getStyleCaptionFont(visualStyle, sizePx);
}

function baseCaptionFontSize(
  aspectRatio: AspectRatio,
  canvasScale: number,
  captionScale: number,
): number {
  const base =
    aspectRatio === '16:9' ? 54 : aspectRatio === '9:16' ? 62 : 58;
  return Math.max(18, Math.round(base * canvasScale * captionScale));
}

function resolveAnchorY(
  position: CaptionPosition,
  aspectRatio: AspectRatio,
  height: number,
): number {
  if (position === 'top') {
    return height * 0.18;
  }
  if (position === 'center') {
    return height * 0.5;
  }
  if (aspectRatio === '9:16') {
    return height * 0.76;
  }
  if (aspectRatio === '4:5') {
    return height * 0.79;
  }
  return height * 0.83;
}

function applyCase(style: CaptionStyle, word: string): string {
  return UPPERCASE_STYLES.has(style) ? word.toUpperCase() : word;
}

function measureWords(
  ctx: CaptionCanvasContext,
  words: TimedWord[],
  activeWordIndex: number,
  captionStyle: CaptionStyle,
  font: string,
): MeasuredWord[] {
  ctx.font = font;
  return words.map((item, index) => {
    const display = applyCase(captionStyle, item.word);
    return {
      raw: item.word,
      display,
      width: ctx.measureText(display).width,
      isActive: index === activeWordIndex,
    };
  });
}

function wrapWords(
  measured: MeasuredWord[],
  maxWidth: number,
  gap: number,
): MeasuredWord[][] {
  if (measured.length === 0) {
    return [];
  }
  const lines: MeasuredWord[][] = [[]];
  let runningWidth = 0;

  for (const word of measured) {
    const line = lines[lines.length - 1];
    const extraGap = line.length > 0 ? gap : 0;
    if (line.length > 0 && runningWidth + extraGap + word.width > maxWidth) {
      lines.push([word]);
      runningWidth = word.width;
    } else {
      line.push(word);
      runningWidth += extraGap + word.width;
    }
  }
  return lines;
}

function buildLayout(params: StyledCaptionParams): CaptionLayout | null {
  const {
    ctx,
    words,
    activeWordIndex,
    width,
    aspectRatio,
    visualStyle,
    captionStyle,
    captionPosition,
    captionScale,
    canvasScale,
  } = params;

  if (words.length === 0) {
    return null;
  }

  const fontSize = baseCaptionFontSize(aspectRatio, canvasScale, captionScale);
  const font = resolveCaptionFont(captionStyle, visualStyle, fontSize);
  const gap = fontSize * 0.34;
  const sidePadding = Math.max(24, width * 0.055);
  const maxLineWidth = width - sidePadding * 2;
  const clampedActive = Math.min(
    words.length - 1,
    Math.max(0, activeWordIndex),
  );

  const measured = measureWords(ctx, words, clampedActive, captionStyle, font);
  const lines = wrapWords(measured, maxLineWidth, gap);
  const lineHeight = fontSize * 1.3;
  const widest = lines.reduce((acc, line) => {
    const lineWidth =
      line.reduce((sum, word) => sum + word.width, 0) +
      Math.max(0, line.length - 1) * gap;
    return Math.max(acc, lineWidth);
  }, 0);

  const blockHeight = lines.length * lineHeight;

  return {
    lines,
    fontSize,
    lineHeight,
    gap,
    maxLineWidth,
    blockWidth: widest,
    blockHeight,
    anchorY: resolveAnchorY(captionPosition, aspectRatio, params.height),
  };
}

function drawRoundedRect(
  ctx: CaptionCanvasContext,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function lineWidth(line: MeasuredWord[], gap: number): number {
  return (
    line.reduce((sum, word) => sum + word.width, 0) +
    Math.max(0, line.length - 1) * gap
  );
}

function forEachWord(
  params: StyledCaptionParams,
  layout: CaptionLayout,
  callback: (word: MeasuredWord, centerX: number, centerY: number) => void,
): void {
  const { width } = params;
  const blockTop = layout.anchorY - layout.blockHeight / 2;

  layout.lines.forEach((line, lineIndex) => {
    const total = lineWidth(line, layout.gap);
    let cursorX = (width - total) / 2;
    const centerY = blockTop + layout.lineHeight * (lineIndex + 0.5);
    for (const word of line) {
      const centerX = cursorX + word.width / 2;
      callback(word, centerX, centerY);
      cursorX += word.width + layout.gap;
    }
  });
}

function drawHormoziPop(
  params: StyledCaptionParams,
  layout: CaptionLayout,
): void {
  const { ctx, colors } = params;
  const { fontSize } = layout;
  const strokeWidth = Math.max(5, fontSize * 0.24);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = strokeWidth;

  // Pass 1: static words with hard ink stroke + drop shadow
  forEachWord(params, layout, (word, x, y) => {
    if (word.isActive) return;
    ctx.font = resolveCaptionFont(
      params.captionStyle,
      params.visualStyle,
      fontSize,
    );
    ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
    ctx.shadowBlur = fontSize * 0.12;
    ctx.shadowOffsetX = fontSize * 0.06;
    ctx.shadowOffsetY = fontSize * 0.14;
    ctx.strokeStyle = colors.stroke;
    ctx.strokeText(word.display, x, y);
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.fillStyle = colors.text;
    ctx.fillText(word.display, x, y);
  });

  // Pass 2: active word pops with a gold/lime scale on top
  forEachWord(params, layout, (word, x, y) => {
    if (!word.isActive) return;
    const popScale = 1.16;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(popScale, popScale);
    ctx.font = resolveCaptionFont(
      params.captionStyle,
      params.visualStyle,
      fontSize,
    );
    ctx.lineWidth = strokeWidth / popScale;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
    ctx.shadowBlur = fontSize * 0.16;
    ctx.shadowOffsetX = fontSize * 0.06;
    ctx.shadowOffsetY = fontSize * 0.16;
    ctx.strokeStyle = colors.stroke;
    ctx.strokeText(word.display, 0, 0);
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.fillStyle = colors.active;
    ctx.fillText(word.display, 0, 0);
    // Faint highlight underline under the punched word
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = colors.active;
    ctx.fillRect(
      -word.width / 2,
      fontSize * 0.54,
      word.width,
      Math.max(3, fontSize * 0.08),
    );
    ctx.restore();
  });

  ctx.restore();
}

function drawKaraokePill(
  params: StyledCaptionParams,
  layout: CaptionLayout,
): void {
  const { ctx, width, colors, theme } = params;
  const { fontSize, blockWidth, blockHeight, anchorY } = layout;
  const padX = fontSize * 0.65;
  const padY = fontSize * 0.42;
  const pillW = Math.min(width * 0.94, Math.max(blockWidth + padX * 2, width * 0.4));
  const pillH = blockHeight + padY * 2;
  const pillX = (width - pillW) / 2;
  const pillY = anchorY - pillH / 2;

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = CARD_BG[theme];
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = Math.max(1.5, fontSize * 0.03);
  drawRoundedRect(ctx, pillX, pillY, pillW, pillH, Math.min(pillH / 2, fontSize * 0.7));
  ctx.fill();
  ctx.stroke();

  forEachWord(params, layout, (word, x, y) => {
    ctx.font = resolveCaptionFont(
      params.captionStyle,
      params.visualStyle,
      fontSize,
    );
    if (word.isActive) {
      const badgeW = word.width + padX * 0.55;
      const badgeH = fontSize * 1.02;
      const badgeX = x - badgeW / 2;
      const badgeY = y - badgeH / 2;
      ctx.fillStyle = colors.active;
      drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, badgeH * 0.34);
      ctx.fill();
      ctx.fillStyle = colors.stroke;
      ctx.fillText(word.display, x, y + fontSize * 0.02);
    } else {
      ctx.fillStyle = colors.text;
      ctx.fillText(word.display, x, y);
    }
  });

  // Subtle progress ticks between words for karaoke momentum
  ctx.globalAlpha = 1;

  ctx.restore();
}

function drawNeonGlow(
  params: StyledCaptionParams,
  layout: CaptionLayout,
): void {
  const { ctx, colors } = params;
  const { fontSize } = layout;

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.font = resolveCaptionFont(
    params.captionStyle,
    params.visualStyle,
    fontSize,
  );
  ctx.lineWidth = Math.max(4, fontSize * 0.14);
  ctx.strokeStyle = 'rgba(2, 6, 23, 0.85)';

  forEachWord(params, layout, (word, x, y) => {
    ctx.shadowBlur = fontSize * (word.isActive ? 0.95 : 0.55);
    ctx.shadowColor = word.isActive ? '#22d3ee' : '#d946ef';
    ctx.strokeText(word.display, x, y);
    ctx.fillStyle = word.isActive ? '#e0ffff' : colors.text;
    ctx.fillText(word.display, x, y);
    if (word.isActive) {
      ctx.shadowColor = '#f0abfc';
      ctx.shadowBlur = fontSize * 0.4;
      ctx.fillStyle = colors.active;
      ctx.fillText(word.display, x, y);
    }
  });

  ctx.restore();
}

function drawEditorialBox(
  params: StyledCaptionParams,
  layout: CaptionLayout,
): void {
  const { ctx, width, colors, theme } = params;
  const { fontSize, blockHeight, anchorY, gap } = layout;
  const sidePad = Math.max(26, width * 0.06);
  const barH = blockHeight + fontSize * 0.7;
  const barY = anchorY - barH / 2;
  const stripeW = Math.max(6, fontSize * 0.16);

  ctx.save();
  ctx.fillStyle = CARD_BG[theme];
  ctx.fillRect(sidePad, barY, width - sidePad * 2, barH);

  ctx.fillStyle = colors.accent;
  ctx.fillRect(sidePad, barY, stripeW, barH);
  ctx.fillRect(sidePad, barY, width - sidePad * 2, Math.max(2, fontSize * 0.035));

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = resolveCaptionFont(
    params.captionStyle,
    params.visualStyle,
    fontSize,
  );

  forEachWord(params, layout, (word, x, y) => {
    ctx.fillStyle = word.isActive ? colors.accent : colors.text;
    ctx.fillText(word.display, x + Math.min(gap * 0.15, 4), y);
  });

  ctx.restore();
}

function drawComicBurst(
  params: StyledCaptionParams,
  layout: CaptionLayout,
): void {
  const { ctx, width, colors } = params;
  const { fontSize, blockWidth, blockHeight, anchorY } = layout;
  const badgeW = Math.min(width * 0.92, Math.max(blockWidth + fontSize * 1.2, width * 0.45));
  const badgeH = blockHeight + fontSize * 0.8;
  const badgeX = (width - badgeW) / 2;
  const badgeY = anchorY - badgeH / 2;
  const shadowOffset = fontSize * 0.16;

  ctx.save();
  ctx.translate(width / 2, anchorY);
  ctx.rotate(-0.035);
  ctx.translate(-width / 2, -anchorY);

  // Hard comic offset shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.85)';
  drawRoundedRect(
    ctx,
    badgeX + shadowOffset,
    badgeY + shadowOffset,
    badgeW,
    badgeH,
    fontSize * 0.24,
  );
  ctx.fill();

  // Ink badge
  ctx.fillStyle = '#fef9c3';
  ctx.strokeStyle = '#0a0a0a';
  ctx.lineWidth = Math.max(4, fontSize * 0.1);
  drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, fontSize * 0.24);
  ctx.fill();
  ctx.stroke();

  // Corner burst spikes
  ctx.fillStyle = '#0a0a0a';
  const spike = fontSize * 0.34;
  const corners: Array<[number, number]> = [
    [badgeX, badgeY],
    [badgeX + badgeW, badgeY],
    [badgeX, badgeY + badgeH],
    [badgeX + badgeW, badgeY + badgeH],
  ];
  for (const [cornerX, cornerY] of corners) {
    ctx.beginPath();
    ctx.moveTo(cornerX - spike * 0.2, cornerY);
    ctx.lineTo(cornerX + spike * 0.5, cornerY + spike * 0.5);
    ctx.lineTo(cornerX, cornerY - spike * 0.2);
    ctx.closePath();
    ctx.fill();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = resolveCaptionFont(
    params.captionStyle,
    params.visualStyle,
    fontSize,
  );

  forEachWord(params, layout, (word, x, y) => {
    if (word.isActive) {
      ctx.fillStyle = colors.active;
      ctx.strokeStyle = '#0a0a0a';
      ctx.lineWidth = Math.max(2, fontSize * 0.04);
      ctx.strokeText(word.display, x, y);
    } else {
      ctx.fillStyle = '#111827';
    }
    ctx.fillText(word.display, x, y);
  });

  ctx.restore();
}

function drawTypewriterMono(
  params: StyledCaptionParams,
  layout: CaptionLayout,
): void {
  const { ctx, width, colors, theme } = params;
  const { fontSize, blockWidth, blockHeight, anchorY, gap } = layout;

  const padX = fontSize * 0.6;
  const padY = fontSize * 0.45;
  const cardW = Math.min(width * 0.92, Math.max(blockWidth + padX * 2, width * 0.42));
  const cardH = blockHeight + padY * 2;
  const cardX = (width - cardW) / 2;
  const cardY = anchorY - cardH / 2;

  ctx.save();
  ctx.fillStyle = CARD_BG[theme];
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, fontSize * 0.28);
  ctx.fill();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
  ctx.lineWidth = Math.max(1.5, fontSize * 0.025);
  ctx.stroke();

  ctx.fillStyle = colors.accent;
  ctx.fillRect(
    cardX,
    cardY,
    Math.min(cardW, fontSize * 0.9),
    Math.max(3, fontSize * 0.05),
  );

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = resolveCaptionFont(
    params.captionStyle,
    params.visualStyle,
    fontSize,
  );

  const lastVisible = Math.max(0, params.activeWordIndex);
  let cursorX = cardX + padX;
  let cursorY = anchorY;

  // Recomputed word positions so the caret follows the last revealed word
  const blockTop = anchorY - blockHeight / 2;
  layout.lines.forEach((line, lineIndex) => {
    const total = lineWidth(line, gap);
    let x = (width - total) / 2;
    const y = blockTop + layout.lineHeight * (lineIndex + 0.5);
    line.forEach((word) => {
      const wordIndex = layout.lines
        .slice(0, lineIndex)
        .reduce((sum, prev) => sum + prev.length, 0) +
        line.indexOf(word);
      if (wordIndex <= lastVisible) {
        ctx.fillStyle = word.isActive ? colors.active : colors.text;
        ctx.fillText(word.display, x, y);
        cursorX = x + word.width + gap * 0.25;
        cursorY = y;
      }
      x += word.width + gap;
    });
  });

  // Blinking accent cursor bar
  if (Math.floor(params.timeSec * 2.6) % 2 === 0) {
    ctx.fillStyle = colors.accent;
    const cursorH = fontSize * 0.9;
    ctx.fillRect(
      cursorX,
      cursorY - cursorH / 2,
      Math.max(2, fontSize * 0.1),
      cursorH,
    );
  }

  ctx.restore();
}

function drawMinimalSub(
  params: StyledCaptionParams,
  layout: CaptionLayout,
): void {
  const { ctx, width, colors } = params;
  const { fontSize, blockWidth, blockHeight, anchorY } = layout;

  ctx.save();

  // Soft radial dark scrim for legibility without a hard card
  const scrimW = Math.max(blockWidth + fontSize * 2, width * 0.5);
  const scrimH = blockHeight + fontSize * 1.4;
  const radial = ctx.createRadialGradient(
    width / 2,
    anchorY,
    fontSize * 0.4,
    width / 2,
    anchorY,
    scrimW / 2,
  );
  radial.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
  radial.addColorStop(0.65, 'rgba(0, 0, 0, 0.28)');
  radial.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = radial;
  ctx.fillRect(
    width / 2 - scrimW / 2,
    anchorY - scrimH / 2,
    scrimW,
    scrimH,
  );

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = resolveCaptionFont(
    params.captionStyle,
    params.visualStyle,
    fontSize,
  );
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(2, fontSize * 0.075);
  ctx.strokeStyle = 'rgba(2, 6, 23, 0.55)';

  forEachWord(params, layout, (word, x, y) => {
    ctx.strokeText(word.display, x, y);
    ctx.fillStyle = word.isActive ? colors.active : colors.text;
    ctx.fillText(word.display, x, y);
    if (word.isActive) {
      ctx.fillRect(
        x - word.width / 2,
        y + fontSize * 0.52,
        word.width,
        Math.max(2, fontSize * 0.045),
      );
    }
  });

  ctx.restore();
}

const STYLE_RENDERERS: Record<
  CaptionStyle,
  (params: StyledCaptionParams, layout: CaptionLayout) => void
> = {
  hormozi_pop: drawHormoziPop,
  karaoke_pill: drawKaraokePill,
  neon_glow: drawNeonGlow,
  editorial_box: drawEditorialBox,
  comic_burst: drawComicBurst,
  typewriter_mono: drawTypewriterMono,
  minimal_sub: drawMinimalSub,
};

/**
 * Deterministic word-wrapped caption renderer for all seven viral caption
 * styles. Pure Canvas 2D: safe inside Web Workers / OffscreenCanvas.
 */
export function drawStyledCaptions(params: StyledCaptionParams): void {
  const layout = buildLayout(params);
  if (!layout || layout.lines.length === 0) {
    return;
  }
  const renderer = STYLE_RENDERERS[params.captionStyle] ?? drawHormoziPop;
  renderer(params, layout);
}

export { baseCaptionFontSize, resolveAnchorY, wrapWords };
