import type { VisualStyle } from '../types/script';
import { getStyleSpeechBubbleFont } from './fonts';
import type { ResolvedCharacter } from './proceduralCharacters';
import type { ProceduralCanvas2DContext } from './proceduralWorld';
import { createRoughGenerator, drawRoughDrawable } from './roughCanvas';
import type { MouthParams } from './skeleton';

export function clamp01(val: number): number {
  return Math.min(1, Math.max(0, val));
}

export function drawHeldItem(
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
    ctx.fillStyle = '#fbbf24';
    ctx.shadowColor = '#f59e0b';
    ctx.shadowBlur = 12 * charScale;
    ctx.beginPath();
    ctx.arc(0, -10 * charScale, 11 * charScale, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Draws a solved mouth silhouette. Geometry comes from the face solver, so the
 * shape itself is already a blend; this only renders it.
 */
export function drawMouthByParams(
  ctx: ProceduralCanvas2DContext,
  mouth: MouthParams,
  mouthY: number,
  scale: number,
  strokeColor = '#09090b',
): void {
  const halfW = Math.max(1, mouth.halfW * (1 - 0.22 * mouth.round)) * scale;
  const halfH = Math.max(0.6, mouth.halfH) * scale;

  ctx.save();
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = Math.max(1.2, 3 * scale);
  ctx.lineCap = 'round';

  if (halfH < 1.8 * scale && mouth.teeth < 0.2) {
    ctx.beginPath();
    ctx.moveTo(-halfW, mouthY);
    ctx.quadraticCurveTo(0, mouthY + mouth.curve * 9 * scale, halfW, mouthY);
    ctx.stroke();
    ctx.restore();
    return;
  }

  ctx.fillStyle = '#7f1d1d';
  ctx.beginPath();
  ctx.ellipse(0, mouthY, halfW, halfH, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.save();
  ctx.beginPath();
  ctx.ellipse(0, mouthY, halfW, halfH, 0, 0, Math.PI * 2);
  ctx.clip();
  if (mouth.teeth > 0.05) {
    ctx.globalAlpha = Math.min(1, mouth.teeth);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-halfW, mouthY - halfH, halfW * 2, halfH * 0.75);
  }
  if (mouth.tongue > 0.05) {
    ctx.globalAlpha = Math.min(1, mouth.tongue);
    ctx.fillStyle = '#f472b6';
    ctx.beginPath();
    ctx.ellipse(0, mouthY + halfH * 0.55, halfW * 0.6, halfH * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  ctx.restore();
}

export function drawSpeechBubble(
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

/**
 * Cast attributes that sit outside the skeleton: auras, halos, extra deity arms,
 * species ears and wings, crowns and tilak. Drawn by whichever skin owns the
 * figure, in that skin's local units, hanging off the head's own axis.
 */
export function drawDeityAndSpeciesOverlays(
  ctx: ProceduralCanvas2DContext,
  char: ResolvedCharacter,
  charScale: number,
  headX: number,
  headY: number,
  headRadius: number,
  torsoTopY: number,
  timeSec: number,
  style: VisualStyle,
): void {
  ctx.save();
  ctx.translate(headX, 0);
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
  ctx.restore();
}
