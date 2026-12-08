import { computePuzzleTimeline } from '../prompts/puzzleTemplates';
import {
  getOddOneOutDimensions,
  type EmojiMathsRound,
  type NumberSequenceRound,
  type OddOneOutRound,
  type PuzzleFormat,
  type PuzzlePack,
  type PuzzleTimeline,
  type RiddleRound,
  type TriviaMcqRound,
} from '../types/puzzle';
import type { Theme } from '../types/script';
import { clamp, type Canvas2DContext } from './director';
import { getPuzzleTextFont } from './fonts';

export interface RenderPuzzleFrameOptions {
  width: number;
  height: number;
  pack: PuzzlePack;
  timeline?: PuzzleTimeline;
}

interface PuzzleThemeColors {
  bgTop: string;
  bgBottom: string;
  gridLine: string;
  surface: string;
  surfaceBorder: string;
  surfaceAlt: string;
  textPrimary: string;
  textMuted: string;
  accent: string;
  accentSecondary: string;
  accentText: string;
  revealBg: string;
  revealBorder: string;
  revealText: string;
}

const PUZZLE_THEMES: Record<Theme, PuzzleThemeColors> = {
  dark_gold: {
    bgTop: '#09090b',
    bgBottom: '#1c1204',
    gridLine: 'rgba(245, 158, 11, 0.08)',
    surface: 'rgba(24, 24, 27, 0.9)',
    surfaceBorder: 'rgba(245, 158, 11, 0.45)',
    surfaceAlt: 'rgba(39, 39, 42, 0.85)',
    textPrimary: '#fafafa',
    textMuted: '#a1a1aa',
    accent: '#f59e0b',
    accentSecondary: '#fde68a',
    accentText: '#09090b',
    revealBg: 'rgba(16, 185, 129, 0.24)',
    revealBorder: '#34d399',
    revealText: '#6ee7b7',
  },
  neon: {
    bgTop: '#050816',
    bgBottom: '#1a0b2e',
    gridLine: 'rgba(34, 211, 238, 0.09)',
    surface: 'rgba(15, 23, 42, 0.88)',
    surfaceBorder: 'rgba(34, 211, 238, 0.48)',
    surfaceAlt: 'rgba(30, 41, 59, 0.85)',
    textPrimary: '#f8fafc',
    textMuted: '#94a3b8',
    accent: '#22d3ee',
    accentSecondary: '#f472b6',
    accentText: '#020617',
    revealBg: 'rgba(16, 185, 129, 0.26)',
    revealBorder: '#34d399',
    revealText: '#a7f3d0',
  },
  clean_light: {
    bgTop: '#f8fafc',
    bgBottom: '#dbeafe',
    gridLine: 'rgba(37, 99, 235, 0.08)',
    surface: 'rgba(255, 255, 255, 0.94)',
    surfaceBorder: 'rgba(37, 99, 235, 0.35)',
    surfaceAlt: 'rgba(241, 245, 249, 0.95)',
    textPrimary: '#0f172a',
    textMuted: '#475569',
    accent: '#2563eb',
    accentSecondary: '#f59e0b',
    accentText: '#ffffff',
    revealBg: 'rgba(16, 185, 129, 0.16)',
    revealBorder: '#059669',
    revealText: '#065f46',
  },
};

const FORMAT_LABELS: Record<PuzzleFormat, string> = {
  emoji_maths: 'EMOJI MATH',
  odd_one_out: 'ODD ONE OUT',
  number_sequence: 'NUMBER LOGIC',
  trivia_mcq: 'TRIVIA QUIZ',
  riddle: 'BRAIN RIDDLE',
};

const CONFETTI_COLORS = [
  '#f59e0b',
  '#22d3ee',
  '#f472b6',
  '#34d399',
  '#a78bfa',
  '#fb7185',
];

function springPop(t: number): number {
  const x = clamp(t, 0, 1);
  if (x === 0 || x === 1) return x;
  const c4 = (2 * Math.PI) / 3;
  return 2 ** (-9 * x) * Math.sin((x * 10 - 0.75) * c4) + 1;
}

function drawRoundedBox(
  ctx: Canvas2DContext,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapTextLines(
  ctx: Canvas2DContext,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];

  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

function hashUnit(seed: number): number {
  let x = (seed ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 0xffffffff;
}

function drawPuzzleBackdrop(
  ctx: Canvas2DContext,
  width: number,
  height: number,
  timeSec: number,
  scale: number,
  colors: PuzzleThemeColors,
): void {
  const grad = ctx.createLinearGradient(0, 0, width * 0.4, height);
  grad.addColorStop(0, colors.bgTop);
  grad.addColorStop(1, colors.bgBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Subtle animated grid
  ctx.save();
  ctx.strokeStyle = colors.gridLine;
  ctx.lineWidth = Math.max(1, 1.5 * scale);
  const step = Math.max(48, Math.round(78 * scale));
  const offset = (timeSec * 22 * scale) % step;
  ctx.beginPath();
  for (let x = -step + offset; x < width + step; x += step) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  for (let y = -step + offset; y < height + step; y += step) {
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();

  // Floating ambient bokeh glow
  for (let i = 0; i < 6; i += 1) {
    const cx =
      width * (0.15 + 0.7 * hashUnit(i * 17 + 1)) +
      Math.sin(timeSec * 0.7 + i) * 32 * scale;
    const cy =
      height * (0.18 + 0.65 * hashUnit(i * 31 + 3)) +
      Math.cos(timeSec * 0.5 + i * 1.4) * 28 * scale;
    const rad = (110 + 70 * hashUnit(i * 53 + 7)) * scale;
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
    glow.addColorStop(
      0,
      i % 2 === 0 ? 'rgba(34, 211, 238, 0.10)' : 'rgba(245, 158, 11, 0.09)',
    );
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawProgressStrip(
  ctx: Canvas2DContext,
  timeSec: number,
  totalDurationSec: number,
  width: number,
  scale: number,
  colors: PuzzleThemeColors,
): void {
  const barH = Math.max(5, Math.round(7 * scale));
  const ratio = totalDurationSec > 0 ? clamp(timeSec / totalDurationSec, 0, 1) : 0;
  ctx.save();
  ctx.fillStyle = 'rgba(148, 163, 184, 0.2)';
  ctx.fillRect(0, 0, width, barH);
  ctx.fillStyle = colors.accent;
  ctx.fillRect(0, 0, width * ratio, barH);
  ctx.restore();
}

function drawCountdownRing(
  ctx: Canvas2DContext,
  params: {
    cx: number;
    cy: number;
    radius: number;
    scale: number;
    phase: 'intro' | 'thinking' | 'revealed';
    remainingSec: number;
    thinkingSec: number;
    revealMode: 'show_answer' | 'comment_answer';
    colors: PuzzleThemeColors;
  },
): void {
  const {
    cx,
    cy,
    radius,
    scale,
    phase,
    remainingSec,
    thinkingSec,
    revealMode,
    colors,
  } = params;

  const progress =
    phase === 'intro'
      ? 1
      : phase === 'thinking'
        ? clamp(remainingSec / Math.max(1, thinkingSec), 0, 1)
        : 0;

  let ringColor = colors.accent;
  let pulseScale = 1;

  if (phase === 'thinking') {
    if (remainingSec <= 1.5) {
      ringColor = '#ef4444';
    } else if (remainingSec <= 3.0) {
      ringColor = '#f59e0b';
    }
    if (remainingSec <= 3.0) {
      const frac = remainingSec - Math.floor(remainingSec);
      pulseScale = 1 + Math.max(0, 1 - frac * 2.4) * 0.1;
    }
  } else if (phase === 'revealed') {
    ringColor = revealMode === 'show_answer' ? '#10b981' : colors.accentSecondary;
    pulseScale = 1.05;
  }

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(pulseScale, pulseScale);

  // Backdrop disk
  ctx.fillStyle = colors.surface;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();

  // Track circle
  const strokeW = Math.max(6, radius * 0.16);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
  ctx.lineWidth = strokeW;
  ctx.beginPath();
  ctx.arc(0, 0, radius - strokeW * 0.55, 0, Math.PI * 2);
  ctx.stroke();

  // Active sweep arc
  if (phase !== 'revealed' || revealMode === 'show_answer') {
    const arcFraction = phase === 'revealed' ? 1 : progress;
    ctx.strokeStyle = ringColor;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(
      0,
      0,
      radius - strokeW * 0.55,
      -Math.PI / 2,
      -Math.PI / 2 + Math.PI * 2 * arcFraction,
    );
    ctx.stroke();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = phase === 'thinking' && remainingSec <= 3 ? ringColor : colors.textPrimary;

  if (phase === 'revealed') {
    ctx.font = getPuzzleTextFont(Math.round(radius * 0.72), 900);
    ctx.fillText(revealMode === 'show_answer' ? '✓' : '💬', 0, 2 * scale);
  } else {
    const num = Math.max(1, Math.ceil(remainingSec));
    ctx.font = getPuzzleTextFont(Math.round(radius * 0.8), 900);
    ctx.fillText(String(num), 0, 2 * scale);
  }

  ctx.restore();
}

function drawDeterministicConfetti(
  ctx: Canvas2DContext,
  width: number,
  height: number,
  elapsedSec: number,
  seed: number,
  scale: number,
): void {
  if (elapsedSec < 0 || elapsedSec > 3.2) return;
  const alpha = clamp(1 - Math.max(0, elapsedSec - 1.7) / 1.1, 0, 1);
  if (alpha <= 0.01) return;

  ctx.save();
  ctx.globalAlpha = alpha;
  const count = 44;
  const originX = width / 2;
  const originY = height * 0.36;

  for (let i = 0; i < count; i += 1) {
    const r1 = hashUnit(seed * 97 + i * 13 + 1);
    const r2 = hashUnit(seed * 97 + i * 13 + 2);
    const r3 = hashUnit(seed * 97 + i * 13 + 3);
    const r4 = hashUnit(seed * 97 + i * 13 + 4);

    const angle = -Math.PI + r1 * Math.PI * 1.4 - Math.PI * 0.2;
    const speed = (280 + r2 * 640) * scale;
    const gravity = 820 * scale;

    const px = originX + Math.cos(angle) * speed * elapsedSec;
    const py =
      originY +
      Math.sin(angle) * speed * elapsedSec +
      0.5 * gravity * elapsedSec * elapsedSec;
    const rot = (r3 - 0.5) * 14 * elapsedSec;
    const w = (10 + r4 * 12) * scale;
    const h = (6 + r1 * 8) * scale;

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(rot);
    ctx.fillStyle = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.restore();
  }

  ctx.restore();
}

function drawPromptHeaderCard(
  ctx: Canvas2DContext,
  x: number,
  y: number,
  w: number,
  text: string,
  scale: number,
  colors: PuzzleThemeColors,
  fontSize: number,
): number {
  ctx.font = getPuzzleTextFont(fontSize, 800);
  const lines = wrapTextLines(ctx, text, w - 44 * scale).slice(0, 3);
  const lineH = fontSize * 1.24;
  const boxH = Math.max(84 * scale, lines.length * lineH + 34 * scale);

  ctx.save();
  ctx.fillStyle = colors.surface;
  drawRoundedBox(ctx, x, y, w, boxH, 22 * scale);
  ctx.fill();
  ctx.lineWidth = Math.max(2, 2.5 * scale);
  ctx.strokeStyle = colors.surfaceBorder;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = colors.textPrimary;
  const startY = y + boxH / 2 - ((lines.length - 1) * lineH) / 2;
  lines.forEach((line, i) => {
    ctx.fillText(line, x + w / 2, startY + i * lineH);
  });
  ctx.restore();

  return boxH;
}

function drawEmojiMathsBoard(
  ctx: Canvas2DContext,
  round: EmojiMathsRound,
  box: { x: number; y: number; w: number; h: number },
  localTimeSec: number,
  isRevealed: boolean,
  scale: number,
  colors: PuzzleThemeColors,
): void {
  const promptH = drawPromptHeaderCard(
    ctx,
    box.x,
    box.y,
    box.w,
    round.prompt,
    scale,
    colors,
    Math.round(34 * scale),
  );

  const areaTop = box.y + promptH + 22 * scale;
  const areaH = box.h - promptH - 22 * scale;
  const rowCount = round.equations.length + 1;
  const gap = 14 * scale;
  const rowH = Math.min(120 * scale, (areaH - gap * (rowCount - 1)) / rowCount);

  round.equations.forEach((eq, idx) => {
    const enter = springPop(clamp((localTimeSec - idx * 0.12) / 0.38, 0, 1));
    const y = areaTop + idx * (rowH + gap);

    ctx.save();
    ctx.globalAlpha = clamp((localTimeSec - idx * 0.12) / 0.18, 0, 1);
    ctx.translate(box.x + box.w / 2, y + rowH / 2);
    ctx.scale(0.88 + enter * 0.12, 0.88 + enter * 0.12);

    ctx.fillStyle = colors.surfaceAlt;
    drawRoundedBox(ctx, -box.w / 2, -rowH / 2, box.w, rowH, 18 * scale);
    ctx.fill();
    ctx.lineWidth = Math.max(2, 2 * scale);
    ctx.strokeStyle = colors.surfaceBorder;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = colors.textPrimary;
    ctx.font = getPuzzleTextFont(Math.round(Math.min(44 * scale, rowH * 0.48)), 800);
    ctx.fillText(eq, 0, 2 * scale, box.w - 32 * scale);
    ctx.restore();
  });

  // Final challenge row
  const challengeIdx = round.equations.length;
  const enter = springPop(
    clamp((localTimeSec - challengeIdx * 0.12) / 0.42, 0, 1),
  );
  const challengeY = areaTop + challengeIdx * (rowH + gap);
  const challengeText = isRevealed
    ? round.challenge.replace(/\?$/, round.answer)
    : round.challenge;

  ctx.save();
  ctx.globalAlpha = clamp((localTimeSec - challengeIdx * 0.12) / 0.2, 0, 1);
  ctx.translate(box.x + box.w / 2, challengeY + rowH / 2);
  ctx.scale(0.9 + enter * 0.1, 0.9 + enter * 0.1);

  ctx.fillStyle = isRevealed ? colors.revealBg : colors.surface;
  drawRoundedBox(ctx, -box.w / 2, -rowH / 2, box.w, rowH, 20 * scale);
  ctx.fill();
  ctx.lineWidth = Math.max(3, 3.5 * scale);
  ctx.strokeStyle = isRevealed ? colors.revealBorder : colors.accent;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = isRevealed ? colors.revealText : colors.accent;
  ctx.font = getPuzzleTextFont(Math.round(Math.min(48 * scale, rowH * 0.5)), 900);
  ctx.fillText(challengeText, 0, 2 * scale, box.w - 32 * scale);
  ctx.restore();
}

function drawOddOneOutBoard(
  ctx: Canvas2DContext,
  round: OddOneOutRound,
  box: { x: number; y: number; w: number; h: number },
  localTimeSec: number,
  isRevealed: boolean,
  revealElapsedSec: number,
  scale: number,
  colors: PuzzleThemeColors,
): void {
  const promptH = drawPromptHeaderCard(
    ctx,
    box.x,
    box.y,
    box.w,
    round.prompt,
    scale,
    colors,
    Math.round(34 * scale),
  );

  const availTop = box.y + promptH + 22 * scale;
  const availH = box.h - promptH - 22 * scale;
  const { cols, rows } = getOddOneOutDimensions(round);
  const pad = 16 * scale;
  const gap = Math.max(5, (10 - Math.max(0, cols - 5) * 1.5)) * scale;
  const cellW = (box.w - pad * 2 - gap * (cols - 1)) / cols;
  const cellH = (availH - pad * 2 - gap * (rows - 1)) / rows;
  const cellSize = Math.min(cellW, cellH);

  const boardW = pad * 2 + cols * cellSize + (cols - 1) * gap;
  const boardH = pad * 2 + rows * cellSize + (rows - 1) * gap;
  const boardX = box.x + (box.w - boardW) / 2;
  const boardY = availTop + (availH - boardH) / 2;

  ctx.save();
  ctx.fillStyle = colors.surface;
  drawRoundedBox(ctx, boardX, boardY, boardW, boardH, 24 * scale);
  ctx.fill();
  ctx.lineWidth = Math.max(2, 2.5 * scale);
  ctx.strokeStyle = colors.surfaceBorder;
  ctx.stroke();

  const totalCells = cols * rows;
  const enter = springPop(clamp(localTimeSec / 0.45, 0, 1));

  for (let idx = 0; idx < totalCells; idx += 1) {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const cellX = boardX + pad + col * (cellSize + gap);
    const cellY = boardY + pad + row * (cellSize + gap);
    const isImposter = idx === round.imposterIndex;
    const spotlight = isRevealed && isImposter;
    const pulse = spotlight ? 1 + Math.sin(revealElapsedSec * 9) * 0.08 : 1;

    ctx.save();
    ctx.translate(cellX + cellSize / 2, cellY + cellSize / 2);
    ctx.scale(enter * pulse, enter * pulse);
    if (isRevealed && !isImposter) {
      ctx.globalAlpha = 0.38;
    }

    ctx.fillStyle = spotlight ? colors.revealBg : colors.surfaceAlt;
    drawRoundedBox(
      ctx,
      -cellSize / 2,
      -cellSize / 2,
      cellSize,
      cellSize,
      Math.max(6, Math.min(12, cellSize * 0.16)) * scale,
    );
    ctx.fill();

    if (spotlight) {
      ctx.lineWidth = Math.max(3, 4 * scale);
      ctx.strokeStyle = colors.revealBorder;
      ctx.stroke();
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = getPuzzleTextFont(Math.round(cellSize * 0.56), 800);
    ctx.fillText(
      isImposter ? round.imposterSymbol : round.normalSymbol,
      0,
      2 * scale,
    );
    ctx.restore();
  }

  ctx.restore();
}

function drawRiddleBoard(
  ctx: Canvas2DContext,
  round: RiddleRound,
  box: { x: number; y: number; w: number; h: number },
  localTimeSec: number,
  isRevealed: boolean,
  revealElapsedSec: number,
  scale: number,
  colors: PuzzleThemeColors,
): void {
  const promptH = drawPromptHeaderCard(
    ctx,
    box.x,
    box.y,
    box.w,
    round.prompt,
    scale,
    colors,
    Math.round(34 * scale),
  );

  const areaTop = box.y + promptH + 24 * scale;
  const areaH = box.h - promptH - 24 * scale;
  const cardEnter = springPop(clamp(localTimeSec / 0.4, 0, 1));
  const clueCardH = Math.min(areaH * 0.58, 340 * scale);

  ctx.save();
  ctx.translate(box.x + box.w / 2, areaTop + clueCardH / 2);
  ctx.scale(0.92 + cardEnter * 0.08, 0.92 + cardEnter * 0.08);
  ctx.fillStyle = colors.surface;
  drawRoundedBox(ctx, -box.w / 2, -clueCardH / 2, box.w, clueCardH, 24 * scale);
  ctx.fill();
  ctx.lineWidth = 3 * scale;
  ctx.strokeStyle = colors.surfaceBorder;
  ctx.stroke();

  const fontSize = Math.round(35 * scale);
  ctx.font = getPuzzleTextFont(fontSize, 800);
  const lines = wrapTextLines(ctx, round.riddle, box.w - 64 * scale).slice(0, 5);
  const lineH = fontSize * 1.3;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = colors.textPrimary;
  lines.forEach((line, idx) => {
    const ly = -((lines.length - 1) * lineH) / 2 + idx * lineH;
    ctx.fillText(line, 0, ly);
  });
  ctx.restore();

  // Answer card below clue
  const ansTop = areaTop + clueCardH + 22 * scale;
  const ansH = Math.min(130 * scale, areaH - clueCardH - 22 * scale);
  const pulse = isRevealed
    ? 1 + Math.sin(revealElapsedSec * 7) * 0.03
    : 1 + Math.sin(localTimeSec * 4) * 0.02;

  ctx.save();
  ctx.translate(box.x + box.w / 2, ansTop + ansH / 2);
  ctx.scale(pulse, pulse);
  ctx.fillStyle = isRevealed ? colors.revealBg : colors.surfaceAlt;
  drawRoundedBox(ctx, -box.w / 2, -ansH / 2, box.w, ansH, 20 * scale);
  ctx.fill();
  ctx.lineWidth = Math.max(3, 3.5 * scale);
  ctx.strokeStyle = isRevealed ? colors.revealBorder : colors.accent;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = isRevealed ? colors.revealText : colors.accent;
  ctx.font = getPuzzleTextFont(Math.round(44 * scale), 900);
  ctx.fillText(
    isRevealed ? round.answer : '? ? ?',
    0,
    2 * scale,
    box.w - 40 * scale,
  );
  ctx.restore();
}

function drawNumberSequenceBoard(
  ctx: Canvas2DContext,
  round: NumberSequenceRound,
  box: { x: number; y: number; w: number; h: number },
  localTimeSec: number,
  isRevealed: boolean,
  revealElapsedSec: number,
  scale: number,
  colors: PuzzleThemeColors,
): void {
  const promptH = drawPromptHeaderCard(
    ctx,
    box.x,
    box.y,
    box.w,
    round.prompt,
    scale,
    colors,
    Math.round(34 * scale),
  );

  const areaTop = box.y + promptH + 28 * scale;
  const areaH = box.h - promptH - 28 * scale;
  const count = round.sequence.length;
  const cols = count <= 4 ? count : Math.ceil(count / 2);
  const rows = Math.ceil(count / cols);
  const gap = 16 * scale;
  const tileW = Math.min(180 * scale, (box.w - gap * (cols - 1)) / cols);
  const tileH = Math.min(170 * scale, (areaH * 0.72 - gap * (rows - 1)) / rows);
  const totalGridH = rows * tileH + (rows - 1) * gap;
  const gridStartY = areaTop + Math.max(0, (areaH * 0.74 - totalGridH) / 2);

  round.sequence.forEach((val, idx) => {
    const row = Math.floor(idx / cols);
    const itemsInThisRow = row === rows - 1 ? count - row * cols : cols;
    const colInRow = idx - row * cols;
    const rowWidth = itemsInThisRow * tileW + (itemsInThisRow - 1) * gap;
    const rowStartX = box.x + (box.w - rowWidth) / 2;
    const tileX = rowStartX + colInRow * (tileW + gap);
    const tileY = gridStartY + row * (tileH + gap);

    const enter = springPop(clamp((localTimeSec - idx * 0.08) / 0.35, 0, 1));
    const isMystery = idx === round.missingIndex;
    const displayText =
      isMystery && isRevealed ? round.answer : String(val);
    const pulse =
      isMystery && !isRevealed
        ? 1 + Math.sin(localTimeSec * 6) * 0.045
        : isMystery && isRevealed
          ? 1 + Math.sin(revealElapsedSec * 8) * 0.04
          : 1;

    ctx.save();
    ctx.globalAlpha = clamp((localTimeSec - idx * 0.08) / 0.16, 0, 1);
    ctx.translate(tileX + tileW / 2, tileY + tileH / 2);
    ctx.scale(enter * pulse, enter * pulse);

    ctx.fillStyle =
      isMystery && isRevealed
        ? colors.revealBg
        : isMystery
          ? colors.surface
          : colors.surfaceAlt;
    drawRoundedBox(ctx, -tileW / 2, -tileH / 2, tileW, tileH, 20 * scale);
    ctx.fill();

    ctx.lineWidth = Math.max(2.5, (isMystery ? 4 : 2.5) * scale);
    ctx.strokeStyle =
      isMystery && isRevealed
        ? colors.revealBorder
        : isMystery
          ? colors.accent
          : colors.surfaceBorder;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle =
      isMystery && isRevealed
        ? colors.revealText
        : isMystery
          ? colors.accent
          : colors.textPrimary;
    ctx.font = getPuzzleTextFont(
      Math.round(Math.min(58 * scale, tileH * 0.46)),
      900,
    );
    ctx.fillText(displayText, 0, 2 * scale, tileW - 18 * scale);
    ctx.restore();
  });

  if (isRevealed && round.hint) {
    const hintY = gridStartY + totalGridH + 26 * scale;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = colors.revealText;
    ctx.font = getPuzzleTextFont(Math.round(25 * scale), 700);
    ctx.fillText(round.hint, box.x + box.w / 2, hintY, box.w - 24 * scale);
    ctx.restore();
  }
}

function drawTriviaMcqBoard(
  ctx: Canvas2DContext,
  round: TriviaMcqRound,
  box: { x: number; y: number; w: number; h: number },
  localTimeSec: number,
  isRevealed: boolean,
  scale: number,
  colors: PuzzleThemeColors,
): void {
  const qBoxH = drawPromptHeaderCard(
    ctx,
    box.x,
    box.y,
    box.w,
    round.question,
    scale,
    colors,
    Math.round(33 * scale),
  );

  const areaTop = box.y + qBoxH + 22 * scale;
  const areaH = box.h - qBoxH - 22 * scale;
  const useTwoCols = box.w > box.h * 1.05;
  const cols = useTwoCols ? 2 : 1;
  const rows = Math.ceil(4 / cols);
  const gap = 14 * scale;
  const btnW = (box.w - gap * (cols - 1)) / cols;
  const btnH = Math.min(130 * scale, (areaH - gap * (rows - 1)) / rows);
  const letters = ['A', 'B', 'C', 'D'] as const;

  round.options.forEach((opt, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const btnX = box.x + col * (btnW + gap);
    const btnY = areaTop + row * (btnH + gap);
    const isCorrect = idx === round.correctIndex;
    const enter = springPop(clamp((localTimeSec - idx * 0.09) / 0.35, 0, 1));

    ctx.save();
    ctx.globalAlpha =
      clamp((localTimeSec - idx * 0.09) / 0.16, 0, 1) *
      (isRevealed && !isCorrect ? 0.42 : 1);
    ctx.translate(btnX + btnW / 2, btnY + btnH / 2);
    ctx.scale(0.9 + enter * 0.1, 0.9 + enter * 0.1);

    ctx.fillStyle = isRevealed && isCorrect ? colors.revealBg : colors.surface;
    drawRoundedBox(ctx, -btnW / 2, -btnH / 2, btnW, btnH, 18 * scale);
    ctx.fill();

    ctx.lineWidth = Math.max(2, (isRevealed && isCorrect ? 3.5 : 2) * scale);
    ctx.strokeStyle =
      isRevealed && isCorrect ? colors.revealBorder : colors.surfaceBorder;
    ctx.stroke();

    // Letter badge on left
    const badgeSize = Math.min(54 * scale, btnH * 0.62);
    const badgeX = -btnW / 2 + 18 * scale;
    ctx.fillStyle = isRevealed && isCorrect ? colors.revealBorder : colors.accent;
    drawRoundedBox(
      ctx,
      badgeX,
      -badgeSize / 2,
      badgeSize,
      badgeSize,
      12 * scale,
    );
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = colors.accentText;
    ctx.font = getPuzzleTextFont(Math.round(badgeSize * 0.56), 900);
    ctx.fillText(
      isRevealed && isCorrect ? '✓' : letters[idx],
      badgeX + badgeSize / 2,
      2 * scale,
    );

    ctx.textAlign = 'left';
    ctx.fillStyle = isRevealed && isCorrect ? colors.revealText : colors.textPrimary;
    const textLeft = badgeX + badgeSize + 18 * scale;
    const maxOptW = btnW - (badgeSize + 52 * scale);
    ctx.font = getPuzzleTextFont(Math.round(29 * scale), 800);
    ctx.fillText(opt, textLeft, 2 * scale, maxOptW);
    ctx.restore();
  });
}

function drawCommentAnswerOverlay(
  ctx: Canvas2DContext,
  width: number,
  y: number,
  revealElapsedSec: number,
  scale: number,
  colors: PuzzleThemeColors,
): void {
  const enter = springPop(clamp(revealElapsedSec / 0.35, 0, 1));
  const pulse = 1 + Math.sin(revealElapsedSec * 7) * 0.03;
  const pillW = Math.min(width * 0.88, 760 * scale);
  const pillH = 104 * scale;

  ctx.save();
  ctx.translate(width / 2, y);
  ctx.scale(enter * pulse, enter * pulse);
  ctx.fillStyle = colors.accent;
  drawRoundedBox(ctx, -pillW / 2, -pillH / 2, pillW, pillH, 24 * scale);
  ctx.fill();

  ctx.lineWidth = Math.max(2, 3 * scale);
  ctx.strokeStyle = colors.accentSecondary;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = colors.accentText;
  ctx.font = getPuzzleTextFont(Math.round(36 * scale), 900);
  ctx.fillText('💬 COMMENT YOUR ANSWER!', 0, 2 * scale, pillW - 36 * scale);
  ctx.restore();
}

function drawPuzzleEndScreen(
  ctx: Canvas2DContext,
  params: {
    width: number;
    height: number;
    scale: number;
    pack: PuzzlePack;
    localTimeSec: number;
    colors: PuzzleThemeColors;
  },
): void {
  const { width, height, scale, pack, localTimeSec, colors } = params;
  const enter = springPop(clamp(localTimeSec / 0.45, 0, 1));
  const pulse = 1 + Math.sin(localTimeSec * 5) * 0.035;

  drawDeterministicConfetti(ctx, width, height, localTimeSec, 999, scale);

  const cardW = Math.min(width * 0.86, 860 * scale);
  const cardH = Math.min(height * 0.46, 520 * scale);

  ctx.save();
  ctx.translate(width / 2, height * 0.49);
  ctx.scale(0.9 + enter * 0.1, 0.9 + enter * 0.1);

  ctx.fillStyle = colors.surface;
  drawRoundedBox(ctx, -cardW / 2, -cardH / 2, cardW, cardH, 28 * scale);
  ctx.fill();
  ctx.lineWidth = Math.max(3, 4 * scale);
  ctx.strokeStyle = colors.accent;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Trophy + Round count pill
  ctx.font = getPuzzleTextFont(Math.round(64 * scale), 900);
  ctx.fillStyle = colors.textPrimary;
  ctx.fillText('🏆', 0, -cardH * 0.3);

  ctx.font = getPuzzleTextFont(Math.round(30 * scale), 800);
  ctx.fillStyle = colors.accentSecondary;
  ctx.fillText(
    `${pack.rounds.length} / ${pack.rounds.length} ROUNDS COMPLETE`,
    0,
    -cardH * 0.12,
    cardW - 48 * scale,
  );

  // Main CTA banner
  const ctaText = (pack.endCardText || 'Drop your score in the comments!').trim();
  const ctaW = cardW * 0.88;
  const ctaH = 108 * scale;
  ctx.save();
  ctx.translate(0, cardH * 0.14);
  ctx.scale(pulse, pulse);
  ctx.fillStyle = colors.accent;
  drawRoundedBox(ctx, -ctaW / 2, -ctaH / 2, ctaW, ctaH, 22 * scale);
  ctx.fill();

  ctx.fillStyle = colors.accentText;
  ctx.font = getPuzzleTextFont(Math.round(35 * scale), 900);
  ctx.fillText(ctaText, 0, 2 * scale, ctaW - 36 * scale);
  ctx.restore();

  ctx.font = getPuzzleTextFont(Math.round(23 * scale), 700);
  ctx.fillStyle = colors.textMuted;
  ctx.fillText('FOLLOW FOR MORE DAILY CHALLENGES', 0, cardH * 0.37);

  ctx.restore();
}

/**
 * Pure deterministic Canvas 2D frame renderer for Viral Puzzle / Quiz mode (zero DOM calls).
 */
export function renderPuzzleFrame(
  ctx: Canvas2DContext,
  timeSec: number,
  options: RenderPuzzleFrameOptions,
): void {
  const { width, height, pack } = options;
  const timeline = options.timeline ?? computePuzzleTimeline(pack);
  const colors = PUZZLE_THEMES[pack.theme];
  const scale = Math.min(width, height) / 1080;

  ctx.clearRect(0, 0, width, height);
  drawPuzzleBackdrop(ctx, width, height, timeSec, scale, colors);

  if (timeline.rounds.length === 0) {
    return;
  }

  if (timeSec >= timeline.endCardStartSec) {
    drawPuzzleEndScreen(ctx, {
      width,
      height,
      scale,
      pack,
      localTimeSec: timeSec - timeline.endCardStartSec,
      colors,
    });
    drawProgressStrip(
      ctx,
      timeSec,
      timeline.totalDurationSec,
      width,
      scale,
      colors,
    );
    return;
  }

  const clampedTime = Math.max(0, timeSec);
  const activeRound =
    timeline.rounds.find((r) => clampedTime < r.endSec) ??
    timeline.rounds[timeline.rounds.length - 1];

  const localTimeSec = clamp(
    clampedTime - activeRound.startSec,
    0,
    activeRound.endSec - activeRound.startSec,
  );

  const phase: 'intro' | 'thinking' | 'revealed' =
    clampedTime < activeRound.thinkingStartSec
      ? 'intro'
      : clampedTime < activeRound.revealStartSec
        ? 'thinking'
        : 'revealed';

  const remainingSec =
    phase === 'intro'
      ? activeRound.thinkingSec
      : phase === 'thinking'
        ? Math.max(0, activeRound.revealStartSec - clampedTime)
        : 0;

  const isAnswerRevealed =
    phase === 'revealed' && pack.revealMode === 'show_answer';
  const revealElapsedSec =
    phase === 'revealed' ? Math.max(0, clampedTime - activeRound.revealStartSec) : 0;

  // Header layout: Round badge (top-left) + Countdown ring (top-right)
  const padX = Math.round(52 * scale);
  const topY = Math.round(56 * scale);
  const ringRadius = Math.round(54 * scale);

  // Round pill + Format badge
  ctx.save();
  ctx.textBaseline = 'middle';
  const roundLabel = `ROUND ${activeRound.roundIndex + 1} / ${timeline.rounds.length}`;
  ctx.font = getPuzzleTextFont(Math.round(28 * scale), 900);
  const pillW = Math.min(
    width - padX * 2 - ringRadius * 2.5,
    ctx.measureText(roundLabel).width + 44 * scale,
  );
  const pillH = Math.round(54 * scale);

  ctx.fillStyle = colors.accent;
  drawRoundedBox(ctx, padX, topY, pillW, pillH, 16 * scale);
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.fillStyle = colors.accentText;
  ctx.fillText(roundLabel, padX + pillW / 2, topY + pillH / 2 + 2 * scale, pillW - 16 * scale);

  // Format label chip directly below or beside round pill
  const formatLabel =
    (activeRound.round.format === 'trivia_mcq' ||
      activeRound.round.format === 'riddle') &&
    activeRound.round.category
      ? activeRound.round.category.toUpperCase()
      : FORMAT_LABELS[activeRound.round.format];
  ctx.font = getPuzzleTextFont(Math.round(22 * scale), 800);
  ctx.textAlign = 'left';
  ctx.fillStyle = colors.accentSecondary;
  ctx.fillText(formatLabel, padX + 4 * scale, topY + pillH + 26 * scale);
  ctx.restore();

  // Countdown ring top-right
  drawCountdownRing(ctx, {
    cx: width - padX - ringRadius,
    cy: topY + ringRadius * 0.9,
    radius: ringRadius,
    scale,
    phase,
    remainingSec,
    thinkingSec: activeRound.thinkingSec,
    revealMode: pack.revealMode,
    colors,
  });

  // Main puzzle board area
  const boardTop = topY + Math.max(pillH + 54 * scale, ringRadius * 2 + 12 * scale);
  const footerReserve = Math.round(135 * scale);
  const boardBox = {
    x: padX,
    y: boardTop,
    w: width - padX * 2,
    h: Math.max(260 * scale, height - boardTop - footerReserve),
  };

  const round = activeRound.round;
  if (round.format === 'emoji_maths') {
    drawEmojiMathsBoard(
      ctx,
      round,
      boardBox,
      localTimeSec,
      isAnswerRevealed,
      scale,
      colors,
    );
  } else if (round.format === 'odd_one_out') {
    drawOddOneOutBoard(
      ctx,
      round,
      boardBox,
      localTimeSec,
      isAnswerRevealed,
      revealElapsedSec,
      scale,
      colors,
    );
  } else if (round.format === 'number_sequence') {
    drawNumberSequenceBoard(
      ctx,
      round,
      boardBox,
      localTimeSec,
      isAnswerRevealed,
      revealElapsedSec,
      scale,
      colors,
    );
  } else if (round.format === 'riddle') {
    drawRiddleBoard(
      ctx,
      round,
      boardBox,
      localTimeSec,
      isAnswerRevealed,
      revealElapsedSec,
      scale,
      colors,
    );
  } else {
    drawTriviaMcqBoard(
      ctx,
      round,
      boardBox,
      localTimeSec,
      isAnswerRevealed,
      scale,
      colors,
    );
  }

  // Confetti + Reveal / Comment banner in footer zone
  const footerY = height - Math.round(76 * scale);
  if (phase === 'revealed' && pack.revealMode === 'show_answer') {
    drawDeterministicConfetti(
      ctx,
      width,
      height,
      revealElapsedSec,
      round.id * 37 + activeRound.roundIndex,
      scale,
    );

    const footerNote =
      round.explain ??
      (round.format === 'odd_one_out'
        ? `FOUND IT! ${round.answerLabel ?? ''}`.trim()
        : round.format === 'emoji_maths'
          ? (round.explanation ?? `ANSWER: ${round.answer}`)
          : round.format === 'trivia_mcq'
            ? (round.explanation ?? `CORRECT: ${round.options[round.correctIndex]}`)
            : `ANSWER: ${round.answer}`);

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = colors.revealText;
    ctx.font = getPuzzleTextFont(Math.round(28 * scale), 800);
    ctx.fillText(footerNote, width / 2, footerY, width - padX * 2);
    ctx.restore();
  } else if (phase === 'revealed' && pack.revealMode === 'comment_answer') {
    drawCommentAnswerOverlay(ctx, width, footerY, revealElapsedSec, scale, colors);
  } else {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = colors.textMuted;
    ctx.font = getPuzzleTextFont(Math.round(24 * scale), 700);
    ctx.fillText(
      pack.revealMode === 'comment_answer'
        ? 'LOCK IN YOUR GUESS BEFORE TIME RUNS OUT!'
        : 'THINK FAST — ANSWER REVEAL COMING UP!',
      width / 2,
      footerY,
      width - padX * 2,
    );
    ctx.restore();
  }

  drawProgressStrip(
    ctx,
    timeSec,
    timeline.totalDurationSec,
    width,
    scale,
    colors,
  );
}
