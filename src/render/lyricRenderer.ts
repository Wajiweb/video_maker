import type { LyricLine, LyricProject, LyricTheme } from '../types/lyric';
import { getLyricFont } from './fonts';
import { evalDampedSpring, evalSquashStretch } from './motionPhysics';

export type LyricCanvas2DContext =
  | CanvasRenderingContext2D
  | OffscreenCanvasRenderingContext2D;

interface LyricPalette {
  bgTop: string;
  bgBottom: string;
  accent: string;
  accentSoft: string;
  text: string;
  dim: string;
  glow: string;
  pillFill: string;
  pillBorder: string;
}

const THEME_PALETTES: Record<LyricTheme, LyricPalette> = {
  neon_night: {
    bgTop: '#050510',
    bgBottom: '#150a2e',
    accent: '#22d3ee',
    accentSoft: 'rgba(168, 85, 247, 0.55)',
    text: '#f8fafc',
    dim: '#94a3b8',
    glow: 'rgba(34, 211, 238, 0.34)',
    pillFill: 'rgba(10, 15, 30, 0.66)',
    pillBorder: 'rgba(34, 211, 238, 0.38)',
  },
  golden_sunset: {
    bgTop: '#1a0b05',
    bgBottom: '#4a1d0f',
    accent: '#fbbf24',
    accentSoft: 'rgba(251, 113, 133, 0.5)',
    text: '#fff7ed',
    dim: '#fdba74',
    glow: 'rgba(251, 191, 36, 0.32)',
    pillFill: 'rgba(38, 16, 8, 0.66)',
    pillBorder: 'rgba(251, 191, 36, 0.38)',
  },
  minimal_dark: {
    bgTop: '#09090b',
    bgBottom: '#18181b',
    accent: '#f4f4f5',
    accentSoft: 'rgba(161, 161, 170, 0.5)',
    text: '#fafafa',
    dim: '#a1a1aa',
    glow: 'rgba(255, 255, 255, 0.16)',
    pillFill: 'rgba(24, 24, 27, 0.72)',
    pillBorder: 'rgba(255, 255, 255, 0.22)',
  },
  cyber_pulse: {
    bgTop: '#020617',
    bgBottom: '#052e2b',
    accent: '#a3e635',
    accentSoft: 'rgba(34, 211, 238, 0.5)',
    text: '#ecfeff',
    dim: '#67e8f9',
    glow: 'rgba(163, 230, 53, 0.26)',
    pillFill: 'rgba(2, 20, 22, 0.7)',
    pillBorder: 'rgba(163, 230, 53, 0.36)',
  },
  warm_vinyl: {
    bgTop: '#1c120c',
    bgBottom: '#3f2a1d',
    accent: '#f59e0b',
    accentSoft: 'rgba(217, 119, 6, 0.5)',
    text: '#fef3c7',
    dim: '#d6b48a',
    glow: 'rgba(245, 158, 11, 0.28)',
    pillFill: 'rgba(40, 24, 14, 0.7)',
    pillBorder: 'rgba(245, 158, 11, 0.36)',
  },
};

export const LYRIC_RENDER_FPS = 30;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function bandValue(bands: Float32Array, index: number): number {
  const value = bands[index];
  return Number.isFinite(value) ? clamp(value, 0, 1) : 0;
}

function hash01(seed: number): number {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
}

function hasRtlScript(text: string): boolean {
  return /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(text);
}

function roundRectPath(
  ctx: LyricCanvas2DContext,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

interface WrappedRow {
  text: string;
  width: number;
  startChar: number;
  charCount: number;
}

function wrapText(
  ctx: LyricCanvas2DContext,
  text: string,
  font: string,
  maxWidth: number,
  maxRows: number,
): WrappedRow[] {
  ctx.font = font;
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0 || maxRows <= 0) {
    return [];
  }

  const allRows: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (!current || ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      allRows.push(current);
      current = word;
    }
  }
  if (current) {
    allRows.push(current);
  }

  const limited = allRows.slice(0, maxRows);
  if (allRows.length > maxRows && limited.length > 0) {
    let last = limited[limited.length - 1];
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1);
    }
    limited[limited.length - 1] = `${last.trimEnd()}…`;
  }

  let cursor = 0;
  return limited.map((rowText) => {
    const width = ctx.measureText(rowText).width;
    const startChar = cursor;
    cursor += rowText.length + 1;
    return {
      text: rowText,
      width,
      startChar,
      charCount: rowText.length,
    };
  });
}

function drawBackdrop(
  ctx: LyricCanvas2DContext,
  palette: LyricPalette,
  width: number,
  height: number,
  timeSec: number,
  bass: number,
): void {
  const gradient = ctx.createLinearGradient(0, 0, width * 0.35, height);
  gradient.addColorStop(0, palette.bgTop);
  gradient.addColorStop(1, palette.bgBottom);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);

  const centerX = width * 0.5;
  const centerY = height * 0.46;
  const radius = Math.max(width, height) * (0.42 + bass * 0.14);
  const radial = ctx.createRadialGradient(
    centerX,
    centerY,
    0,
    centerX,
    centerY,
    radius,
  );
  radial.addColorStop(0, palette.glow);
  radial.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.save();
  ctx.globalAlpha = 0.55 + bass * 0.25;
  ctx.fillStyle = radial;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();

  const particleCount = 26;
  const span = height + 40;
  ctx.save();
  for (let i = 0; i < particleCount; i += 1) {
    const baseX = hash01(i * 1.37 + 2.1) * width;
    const baseY = hash01(i * 3.71 + 5.3) * height;
    const speed = 8 + hash01(i * 2.11 + 7.7) * 26;
    const y = (((baseY - timeSec * speed) % span) + span) % span - 20;
    const x = baseX + Math.sin(timeSec * 0.25 + i) * width * 0.012;
    const radiusPx =
      1.4 + hash01(i * 5.13 + 9.2) * Math.min(width, height) * 0.004;
    ctx.globalAlpha = 0.07 + hash01(i * 7.7 + 1.3) * 0.16;
    ctx.fillStyle = palette.accentSoft;
    ctx.beginPath();
    ctx.arc(x, y, radiusPx, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawHeader(
  ctx: LyricCanvas2DContext,
  project: LyricProject,
  palette: LyricPalette,
  width: number,
  height: number,
): void {
  const pillWidth = Math.min(width * 0.82, 720);
  const pillHeight = Math.max(52, height * 0.056);
  const x = (width - pillWidth) / 2;
  const y = height * 0.055;
  const radius = pillHeight / 2;

  ctx.save();
  ctx.globalAlpha = 0.9;
  roundRectPath(ctx, x, y, pillWidth, pillHeight, radius);
  ctx.fillStyle = palette.pillFill;
  ctx.fill();
  ctx.strokeStyle = palette.pillBorder;
  ctx.lineWidth = Math.max(1, width * 0.0012);
  ctx.stroke();
  ctx.restore();

  const titleSize = Math.min(pillHeight * 0.42, width * 0.032);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = hasRtlScript(`${project.title} ${project.artist ?? ''}`)
    ? 'rtl'
    : 'ltr';
  ctx.font = getLyricFont(titleSize, 800);
  ctx.fillStyle = palette.text;
  const titleY = project.artist ? y + pillHeight * 0.38 : y + pillHeight * 0.5;
  ctx.fillText(project.title, x + pillWidth / 2, titleY, pillWidth * 0.86);

  if (project.artist) {
    ctx.font = getLyricFont(titleSize * 0.72, 700);
    ctx.fillStyle = palette.dim;
    ctx.fillText(
      project.artist,
      x + pillWidth / 2,
      y + pillHeight * 0.72,
      pillWidth * 0.86,
    );
  }
  ctx.restore();
}

function drawEqualizer(
  ctx: LyricCanvas2DContext,
  bands: Float32Array,
  palette: LyricPalette,
  width: number,
  height: number,
  bass: number,
): void {
  const bandCount = bands.length;
  if (bandCount === 0) {
    return;
  }

  const baseline = height * 0.87;
  const areaWidth = Math.min(width * 0.7, 900);
  const maxHeight = height * 0.1;
  const slot = areaWidth / 2 / bandCount;
  const barWidth = Math.max(3, slot * 0.55);
  const centerX = width * 0.5;

  ctx.save();
  for (let band = 0; band < bandCount; band += 1) {
    const value = bandValue(bands, band);
    const barHeight = Math.max(barWidth * 0.7, maxHeight * Math.pow(value, 0.85));
    const offset = (band + 0.5) * slot;
    const peak = Math.max(value, bandValue(bands, band + 1));
    const capHeight = Math.max(2, barWidth * 0.18);

    for (const direction of [-1, 1]) {
      const x = centerX + direction * offset;

      roundRectPath(
        ctx,
        x - barWidth / 2,
        baseline - barHeight,
        barWidth,
        barHeight,
        barWidth / 2,
      );
      ctx.globalAlpha = 0.32 + value * 0.56;
      ctx.fillStyle = palette.accent;
      ctx.fill();

      roundRectPath(
        ctx,
        x - barWidth / 2,
        baseline - maxHeight * peak - capHeight * 2.2,
        barWidth,
        capHeight,
        capHeight / 2,
      );
      ctx.globalAlpha = 0.5 + peak * 0.5;
      ctx.fillStyle = palette.accent;
      ctx.fill();
    }
  }

  ctx.globalAlpha = 0.22 + bass * 0.24;
  ctx.strokeStyle = palette.accentSoft;
  ctx.lineWidth = Math.max(1, width * 0.002);
  ctx.beginPath();
  ctx.moveTo(centerX - areaWidth / 2, baseline + barWidth);
  ctx.lineTo(centerX + areaWidth / 2, baseline + barWidth);
  ctx.stroke();
  ctx.restore();
}

function drawGhostLine(
  ctx: LyricCanvas2DContext,
  line: LyricLine,
  palette: LyricPalette,
  font: string,
  maxWidth: number,
  centerX: number,
  y: number,
  alpha: number,
  scale: number,
): void {
  const rows = wrapText(ctx, line.text, font, maxWidth, 1);
  if (rows.length === 0) {
    return;
  }

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(centerX, y);
  ctx.scale(scale, scale);
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = hasRtlScript(line.text) ? 'rtl' : 'ltr';
  ctx.fillStyle = palette.text;
  ctx.fillText(rows[0].text, 0, 0, maxWidth);
  ctx.restore();
}

function drawActiveLine(
  ctx: LyricCanvas2DContext,
  line: LyricLine,
  palette: LyricPalette,
  fontSize: number,
  maxWidth: number,
  centerX: number,
  centerY: number,
  entryProgress: number,
  highlightProgress: number,
  bass: number,
): void {
  const font = getLyricFont(fontSize, 900);
  const rows = wrapText(ctx, line.text, font, maxWidth, 3);
  if (rows.length === 0) {
    return;
  }

  const squash = evalSquashStretch(entryProgress, 0.2);
  const rowGap = fontSize * 1.12;
  const startY = centerY - ((rows.length - 1) * rowGap) / 2;
  const totalChars = Math.max(
    1,
    rows.reduce((sum, row) => sum + row.charCount, 0),
  );
  const direction = hasRtlScript(line.text) ? 'rtl' : 'ltr';

  ctx.save();
  ctx.translate(centerX, centerY);
  ctx.scale(squash.scaleX, squash.scaleY);
  ctx.translate(-centerX, -centerY);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font;
  ctx.direction = direction;

  rows.forEach((row, index) => {
    const y = startY + index * rowGap;
    const rowProgress = clamp(
      (highlightProgress * totalChars - row.startChar) /
        Math.max(1, row.charCount),
      0,
      1,
    );

    ctx.save();
    ctx.fillStyle = palette.text;
    ctx.shadowColor = palette.glow;
    ctx.shadowBlur = 12 + bass * 26;
    ctx.fillText(row.text, centerX, y, maxWidth);
    ctx.restore();

    if (rowProgress > 0) {
      const rowLeft = centerX - row.width / 2;
      const clipX =
        direction === 'rtl'
          ? rowLeft + row.width * (1 - rowProgress)
          : rowLeft;

      ctx.save();
      ctx.beginPath();
      ctx.rect(
        clipX,
        y - fontSize * 0.72,
        row.width * rowProgress,
        fontSize * 1.44,
      );
      ctx.clip();
      ctx.fillStyle = palette.accent;
      ctx.shadowColor = palette.glow;
      ctx.shadowBlur = 18 + bass * 34;
      ctx.fillText(row.text, centerX, y, maxWidth);
      ctx.restore();
    }
  });

  ctx.restore();
}

interface LyricTowerGeometry {
  centerX: number;
  centerY: number;
  lineHeight: number;
  activeFontSize: number;
  ghostFont: string;
  maxWidth: number;
  maxDistance: number;
}

function drawGhostTower(
  ctx: LyricCanvas2DContext,
  lines: LyricLine[],
  palette: LyricPalette,
  geometry: LyricTowerGeometry,
  scrollLine: number,
  alphaScale: number,
  skipIndex: number,
  yOffset: number,
): void {
  for (let index = 0; index < lines.length; index += 1) {
    if (index === skipIndex) continue;
    const relative = index - scrollLine;
    if (Math.abs(relative) > geometry.maxDistance + 0.25) continue;
    const focus = clamp(1 - Math.abs(relative) / geometry.maxDistance, 0, 1);
    drawGhostLine(
      ctx,
      lines[index],
      palette,
      geometry.ghostFont,
      geometry.maxWidth,
      geometry.centerX,
      geometry.centerY + yOffset + relative * geometry.lineHeight,
      (0.14 + focus * 0.46) * alphaScale,
      0.72 + focus * 0.16,
    );
  }
}

/** Animated `♪ • • •` cue shown while the track is still in its intro. */
function drawIntroIndicator(
  ctx: LyricCanvas2DContext,
  palette: LyricPalette,
  geometry: LyricTowerGeometry,
  width: number,
  height: number,
  timeSec: number,
  bass: number,
): void {
  const dotCount = 3;
  const pulse = clamp(0.45 + bass * 0.55, 0, 1);
  const activeDot = Math.floor(timeSec / 0.35) % dotCount;
  const y = Math.min(
    height * 0.86,
    geometry.centerY + geometry.lineHeight * 1.15,
  );
  const gap = geometry.activeFontSize * 0.3;
  const dotStep = Math.max(8, geometry.activeFontSize * 0.24);
  const dotRadius = Math.max(2, geometry.activeFontSize * 0.055);

  ctx.save();
  ctx.font = getLyricFont(Math.max(14, geometry.activeFontSize * 0.3), 700);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  const noteWidth = ctx.measureText('♪').width;
  const totalWidth = noteWidth + gap + dotCount * dotStep;
  const startX = geometry.centerX - totalWidth / 2;

  ctx.globalAlpha = 0.35 + pulse * 0.35;
  ctx.fillStyle = palette.accent;
  ctx.fillText('♪', startX, y, width);

  for (let dot = 0; dot < dotCount; dot += 1) {
    const isActive = dot === activeDot;
    const radius = dotRadius * (isActive ? 1 + bass * 0.8 : 0.62);
    ctx.globalAlpha = isActive ? 0.55 + pulse * 0.4 : 0.22;
    ctx.beginPath();
    ctx.arc(
      startX + noteWidth + gap + dotStep * (dot + 0.5),
      y,
      radius,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Pure Canvas 2D kinetic lyric tower renderer. No DOM globals are referenced,
 * so the same function runs on the main thread and inside exportWorker.ts.
 *
 * Three playback states are drawn: a parked intro tower with a musical cue
 * before the first vocal, the full kinetic singing line, and a dimmed tower for
 * instrumental interludes and outros so lyrics never scroll ahead of the voice.
 */
export function renderLyricFrame(
  ctx: LyricCanvas2DContext,
  project: LyricProject,
  timeSec: number,
  bands: Float32Array,
  width: number,
  height: number,
): void {
  const safeWidth = Math.max(1, width);
  const safeHeight = Math.max(1, height);
  const safeTime = Number.isFinite(timeSec) ? Math.max(0, timeSec) : 0;
  const palette =
    THEME_PALETTES[project.theme] ?? THEME_PALETTES.neon_night;
  const bass =
    (bandValue(bands, 0) +
      bandValue(bands, 1) +
      bandValue(bands, 2) +
      bandValue(bands, 3)) /
    4;

  ctx.save();
  ctx.clearRect(0, 0, safeWidth, safeHeight);

  drawBackdrop(ctx, palette, safeWidth, safeHeight, safeTime, bass);
  drawHeader(ctx, project, palette, safeWidth, safeHeight);
  drawEqualizer(ctx, bands, palette, safeWidth, safeHeight, bass);

  const lines = project.lines;
  if (lines.length > 0) {
    const activeFontSize = Math.min(
      safeWidth * 0.075,
      safeHeight * 0.06,
      78,
    );
    const geometry: LyricTowerGeometry = {
      centerX: safeWidth * 0.5,
      centerY: safeHeight * (project.aspectRatio === '16:9' ? 0.44 : 0.45),
      lineHeight:
        activeFontSize * (project.aspectRatio === '16:9' ? 1.55 : 1.85),
      activeFontSize,
      ghostFont: getLyricFont(activeFontSize * 0.62, 700),
      maxWidth: safeWidth * 0.82,
      maxDistance: 3,
    };

    const rawOffset = project.syncOffsetSec ?? 0;
    const syncOffsetSec = Number.isFinite(rawOffset)
      ? clamp(rawOffset, -10, 10)
      : 0;
    const effectiveTime = safeTime - syncOffsetSec;

    let activeIndex = -1;
    for (let index = 0; index < lines.length; index += 1) {
      if (lines[index].startSec <= effectiveTime) {
        activeIndex = index;
      } else {
        break;
      }
    }

    if (activeIndex < 0) {
      // Pre-vocal intro: parked below center, dimmed, with a musical cue.
      drawGhostTower(ctx, lines, palette, geometry, -0.5, 0.35, -1, 0);
      drawIntroIndicator(
        ctx,
        palette,
        geometry,
        safeWidth,
        safeHeight,
        Math.max(0, effectiveTime),
        bass,
      );
    } else {
      const activeLine = lines[activeIndex];

      if (effectiveTime <= activeLine.endSec) {
        // Active singing: spring scroll, pop-in, and progressive word sweep.
        const sinceStart = Math.max(0, effectiveTime - activeLine.startSec);
        const previousIndex = Math.max(0, activeIndex - 1);
        const transition =
          activeIndex > 0
            ? evalDampedSpring(sinceStart * 4.5, 180, 18)
            : 1;
        const scrollLine =
          previousIndex +
          (activeIndex - previousIndex) * clamp(transition, 0, 1);

        drawGhostTower(
          ctx,
          lines,
          palette,
          geometry,
          scrollLine,
          1,
          activeIndex,
          0,
        );

        const activeRelative = activeIndex - scrollLine;
        const highlightProgress = clamp(
          (effectiveTime - activeLine.startSec) /
            Math.max(0.05, activeLine.endSec - activeLine.startSec),
          0,
          1,
        );
        drawActiveLine(
          ctx,
          activeLine,
          palette,
          geometry.activeFontSize,
          geometry.maxWidth,
          geometry.centerX,
          geometry.centerY + activeRelative * geometry.lineHeight,
          clamp(sinceStart / 0.5, 0, 1),
          highlightProgress,
          bass,
        );
      } else {
        // Instrumental interlude / outro: settle between lines while the
        // equalizer keeps reacting, with no highlighted singing line.
        const settle = clamp((effectiveTime - activeLine.endSec) / 0.6, 0, 1);
        const eased = 1 - Math.pow(1 - settle, 2);
        const hasNextLine = activeIndex + 1 < lines.length;
        const scrollLine =
          activeIndex + (hasNextLine ? 0.5 : 0.35) * eased;
        drawGhostTower(
          ctx,
          lines,
          palette,
          geometry,
          scrollLine,
          0.45,
          -1,
          geometry.lineHeight * 0.04,
        );
      }
    }
  }

  ctx.restore();
}
