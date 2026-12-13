import type {
  CharacterAction,
  CharacterEmotion,
  StickmanAccessory,
  Theme,
} from '../types/script';
import { drawMouthByParams } from './characterParts';
import type { FaceParams } from './faceSolver';
import type { ProceduralCanvas2DContext } from './proceduralWorld';
import type { RigProportions, SolvedPose, Vec2 } from './skeleton';
import {
  hangingTrailX,
  uprightTrailRad,
  type SecondaryMotion,
} from './secondaryMotion';

export interface InkSkinInput {
  ctx: ProceduralCanvas2DContext;
  pose: SolvedPose;
  rig: RigProportions;
  /** Canvas px per rig unit. */
  unit: number;
  /** Ground line in canvas px. */
  groundY: number;
  theme: Theme;
  ink: string;
  accent: string;
  glowColor: string | null;
  emotion: CharacterEmotion;
  action: CharacterAction;
  accessory: StickmanAccessory;
  timeSec: number;
  cycle: number;
  slotIndex: number;
  seed: number;
  facingDir: 1 | -1;
  /** Lids, brows, pupils and mouth silhouette, solved once per character. */
  face: FaceParams;
  /** Cape and head lag, solved once per character. */
  secondary: SecondaryMotion;
  squash: { scaleX: number; scaleY: number };
  tumbleRad: number;
}

export interface InkSkinResult {
  /** Head centre in canvas px, for speech bubbles and held items. */
  headX: number;
  headTopY: number;
}

/** 8 fps hand-drawn wobble: one offset for the whole figure, not per joint. */
function boilValue(frame: number, channel: number, seed: number): number {
  const raw =
    Math.sin(frame * 12.9898 + channel * 78.233 + (seed % 997) * 0.731) *
    43758.5453;
  return raw - Math.floor(raw) - 0.5;
}

export function drawInkCharacter(input: InkSkinInput): InkSkinResult {
  const {
    ctx,
    pose,
    rig,
    unit,
    groundY,
    theme,
    ink,
    accent,
    glowColor,
    emotion,
    action,
    accessory,
    timeSec,
    cycle,
    slotIndex,
    seed,
    facingDir,
    face,
    secondary,
    squash,
    tumbleRad,
  } = input;

  const headR = rig.headRadius;
  const hasGlow = glowColor !== null && theme !== 'clean_light';

  ctx.save();
  ctx.translate(0, groundY);
  ctx.scale(unit, unit);

  // Grounded shadow: shrinks and fades as the figure leaves the floor.
  ctx.fillStyle = `rgba(0, 0, 0, ${pose.shadow.alpha.toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(
    pose.shadow.cx,
    0,
    pose.shadow.rx,
    pose.shadow.ry,
    0,
    0,
    Math.PI * 2,
  );
  ctx.fill();

  ctx.translate(pose.pelvis.x, 0);
  if (tumbleRad !== 0) ctx.rotate(tumbleRad);
  ctx.scale(squash.scaleX, squash.scaleY);
  ctx.translate(-pose.pelvis.x, 0);

  const boilFrame = Math.floor(timeSec * 8);
  ctx.translate(boilValue(boilFrame, 1, seed) * 1.2, boilValue(boilFrame, 2, seed) * 1.2);
  const widthJitter = 1 + boilValue(boilFrame, 3, seed) * 0.08;

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const applyInk = (lineWidth: number): void => {
    ctx.strokeStyle = ink;
    ctx.lineWidth = lineWidth * widthJitter;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = hasGlow && glowColor ? glowColor : 'transparent';
    ctx.shadowBlur = hasGlow ? 7 : 0;
  };
  const polyline = (points: Vec2[], lineWidth: number): void => {
    if (points.length < 2) return;
    applyInk(lineWidth);
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i += 1) {
      ctx.lineTo(points[i].x, points[i].y);
    }
    ctx.stroke();
    ctx.shadowBlur = 0;
  };
  const line = (a: Vec2, b: Vec2, lineWidth: number): void =>
    polyline([a, b], lineWidth);

  // Cape sits behind the body. The hem answers the body ~0.09 s after the
  // shoulders do, so it streams out on a start and folds in on a stop.
  if (accessory === 'cape') {
    const capeLen = rig.spineLen + 66;
    const billow = Math.sin(timeSec * 1.9 + slotIndex) * 0.04;
    const drape = -facingDir * 24;
    const hemX = hangingTrailX(secondary.capeTipRad + billow, capeLen, facingDir);
    const midX =
      hangingTrailX(secondary.capeRad + billow * 0.5, capeLen * 0.45, facingDir);
    applyInk(3.4);
    ctx.fillStyle = hasGlow
      ? `${glowColor}44`
      : theme === 'clean_light'
        ? 'rgba(17, 24, 39, 0.10)'
        : 'rgba(248, 250, 252, 0.12)';
    const hipY = pose.pelvis.y;
    ctx.beginPath();
    ctx.moveTo(pose.shoulderL.x + 2, pose.shoulderL.y + 4);
    ctx.quadraticCurveTo(
      pose.shoulderL.x + drape * 0.5 + midX * 0.6,
      hipY + 24,
      pose.pelvis.x - 16 + drape + hemX,
      hipY + 66,
    );
    ctx.quadraticCurveTo(
      pose.pelvis.x + drape * 0.6 + hemX * 0.7,
      hipY + 48,
      pose.pelvis.x + 16 + drape + hemX,
      hipY + 66,
    );
    ctx.quadraticCurveTo(
      pose.shoulderR.x + drape * 0.5 + midX * 0.6,
      hipY + 24,
      pose.shoulderR.x - 2,
      pose.shoulderR.y + 4,
    );
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  // Legs, torso, shoulder line, arms: ink occlusion stays readable in this order.
  polyline([pose.hipL, pose.kneeL, pose.ankleL], 4.6);
  polyline([pose.hipR, pose.kneeR, pose.ankleR], 4.6);
  line(pose.ankleL, pose.toeL, 3.9);
  line(pose.ankleR, pose.toeR, 3.9);
  polyline([pose.pelvis, pose.neck], 4.8);
  polyline([pose.shoulderL, pose.shoulderR], 4.2);
  polyline([pose.shoulderL, pose.elbowL, pose.handL], 4.3);
  polyline([pose.shoulderR, pose.elbowR, pose.handR], 4.3);

  applyInk(4.3);
  ctx.fillStyle = ink;
  for (const hand of [pose.handL, pose.handR]) {
    ctx.beginPath();
    ctx.arc(hand.x, hand.y, 3.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.shadowBlur = 0;

  const pointing = action === 'point' || action === 'talk';
  if (accessory === 'pointer_stick') {
    const dir = pointing ? 1 : 0.35;
    const stickEnd: Vec2 = {
      x: pose.handR.x + 58 * dir * facingDir,
      y: pose.handR.y - (pointing ? 2 : 30) + Math.sin(cycle * 3) * 2,
    };
    line(pose.handR, stickEnd, 2.8);
    applyInk(2.8);
    ctx.beginPath();
    ctx.arc(stickEnd.x, stickEnd.y, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  // ---- Head and face, rotated with the head tilt ----
  ctx.save();
  ctx.translate(pose.head.x, pose.head.y);
  ctx.rotate(pose.headTilt + uprightTrailRad(secondary.headRad, facingDir));

  applyInk(5);
  ctx.beginPath();
  ctx.arc(0, 0, headR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.shadowBlur = 0;

  const eyeY = -0.156 * headR;
  const eyeSpread = 0.375 * headR;
  const eyeOpen = Math.max(0.08, face.eyeOpen);
  const lid = Math.min(1, eyeOpen);
  const staring = eyeOpen > 1.02;
  const pupilX = face.pupilX * 2.2;

  const withEye = (side: 1 | -1, draw: () => void): void => {
    ctx.save();
    ctx.translate(side * eyeSpread + pupilX, eyeY);
    ctx.scale(1, lid);
    draw();
    ctx.restore();
  };

  applyInk(3.1);
  ctx.fillStyle = ink;
  if (lid < 0.3) {
    ctx.beginPath();
    ctx.moveTo(-eyeSpread - 6, eyeY);
    ctx.lineTo(-eyeSpread + 6, eyeY);
    ctx.moveTo(eyeSpread - 6, eyeY);
    ctx.lineTo(eyeSpread + 6, eyeY);
    ctx.stroke();
  } else {
    for (const side of [-1, 1] as const) {
      if (emotion === 'happy') {
        withEye(side, () => {
          ctx.beginPath();
          ctx.arc(0, 2, 5.5, Math.PI * 1.15, Math.PI * 1.85);
          ctx.stroke();
        });
      } else if (staring) {
        withEye(side, () => {
          ctx.beginPath();
          ctx.arc(0, 0, 6.4, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(0, 0, 2.1, 0, Math.PI * 2);
          ctx.fill();
        });
      } else {
        withEye(side, () => {
          ctx.beginPath();
          ctx.arc(0, 0, emotion === 'angry' ? 3.4 : 2.9, 0, Math.PI * 2);
          ctx.fill();
        });
      }
    }
  }

  // Brows ride the same two signals as every other skin: raise and inner tilt.
  const browY = eyeY - 9 - face.browRaise * 6;
  const innerDrop = -face.browInner * 5;
  if (face.browRaise !== 0 || face.browInner !== 0) {
    ctx.beginPath();
    ctx.moveTo(-eyeSpread - 7, browY);
    ctx.lineTo(-eyeSpread + 6, browY + innerDrop);
    ctx.moveTo(eyeSpread + 7, browY);
    ctx.lineTo(eyeSpread - 6, browY + innerDrop);
    ctx.stroke();
  }

  drawMouthByParams(ctx, face.mouth, 0.625 * headR, 1, ink);

  if ((emotion === 'surprised' || emotion === 'scared') && action !== 'cry') {
    const drip = (timeSec * 1.4 + slotIndex) % 1;
    const sx = headR * 0.86;
    const sy = -6 + drip * 12;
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

  if (face.tears > 0) {
    for (const side of [-1, 1] as const) {
      const phase = (timeSec * 1.1 + (side === 1 ? 0.45 : 0)) % 1;
      const tx = side * (eyeSpread + 2);
      const ty = eyeY + 8 + phase * 36;
      ctx.save();
      ctx.globalAlpha = Math.max(0.15, 1 - phase);
      applyInk(2.4);
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.quadraticCurveTo(tx + side * 4, ty + 8, tx, ty + 13);
      ctx.stroke();
      ctx.restore();
    }
  }

  if (accessory === 'crown') {
    applyInk(2.8);
    ctx.fillStyle = '#fbbf24';
    const cy = -headR - 7;
    ctx.beginPath();
    ctx.moveTo(-20, cy);
    ctx.lineTo(-17, cy - 18);
    ctx.lineTo(-6, cy - 8);
    ctx.lineTo(0, cy - 26);
    ctx.lineTo(6, cy - 8);
    ctx.lineTo(17, cy - 18);
    ctx.lineTo(20, cy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (accessory === 'horns') {
    applyInk(3.4);
    for (const side of [-1, 1] as const) {
      ctx.beginPath();
      ctx.moveTo(side * 14, -headR + 5);
      ctx.quadraticCurveTo(side * 26, -headR - 12, side * 19, -headR - 25);
      ctx.stroke();
    }
  } else if (accessory === 'headband') {
    applyInk(4);
    ctx.beginPath();
    ctx.moveTo(-headR + 3, -13);
    ctx.lineTo(headR - 3, -15);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-headR + 2, -13);
    ctx.lineTo(-headR - 15, -4 + Math.sin(timeSec * 7) * 3);
    ctx.moveTo(-headR + 2, -13);
    ctx.lineTo(-headR - 12, -20 + Math.sin(timeSec * 6) * 2);
    ctx.stroke();
  } else if (accessory === 'glasses') {
    applyInk(2.6);
    for (const side of [-1, 1] as const) {
      ctx.beginPath();
      ctx.arc(side * eyeSpread, eyeY, 8.4, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(-eyeSpread + 8.4, eyeY);
    ctx.lineTo(eyeSpread - 8.4, eyeY);
    ctx.moveTo(-eyeSpread - 8.4, eyeY);
    ctx.lineTo(-headR + 2, eyeY - 2);
    ctx.moveTo(eyeSpread + 8.4, eyeY);
    ctx.lineTo(headR - 2, eyeY - 2);
    ctx.stroke();
  }

  // ---- Action glyphs ----
  const glyphX = 60 * facingDir;
  const glyphY = -6;
  const glyphPop = Math.sin(cycle * 4) * 3;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = accent;
  ctx.strokeStyle = accent;
  ctx.shadowColor = accent;
  ctx.shadowBlur = hasGlow ? 8 : 0;
  if (action === 'think') {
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
    if (action === 'shrug') glyph = '?';
    else if (action === 'point') glyph = '!';
    else if (action === 'celebrate') glyph = '★';
    else if (action === 'hug') glyph = '♥';
    else if (action === 'punch' || action === 'fight') glyph = '✹';
    else if (action === 'facepalm') glyph = '…';
    else if (action === 'dodge') glyph = '»';
    if (glyph) {
      ctx.font = '900 34px system-ui, sans-serif';
      ctx.fillText(glyph, glyphX, glyphY + glyphPop);
    }
  }
  ctx.restore();

  ctx.restore(); // head transform

  if (accessory === 'tie') {
    applyInk(2.4);
    ctx.fillStyle = theme === 'clean_light' ? '#dc2626' : '#fbbf24';
    ctx.beginPath();
    ctx.moveTo(pose.neck.x - 4, pose.neck.y + 4);
    ctx.lineTo(pose.neck.x + 4, pose.neck.y + 4);
    ctx.lineTo(pose.neck.x + 6, pose.neck.y + 20);
    ctx.lineTo(pose.neck.x, pose.neck.y + 44);
    ctx.lineTo(pose.neck.x - 6, pose.neck.y + 20);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  if (action === 'punch' || action === 'kick') {
    ctx.save();
    ctx.globalAlpha = 0.65;
    applyInk(2.4);
    const origin = action === 'kick' ? pose.ankleR : pose.handR;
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

  return {
    headX: pose.head.x * unit,
    headTopY: groundY + (pose.head.y - headR) * unit,
  };
}
