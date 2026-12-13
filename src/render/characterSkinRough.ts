import type { VisualStyle } from '../types/script';
import { drawMouthByParams } from './characterParts';
import type { FaceParams } from './faceSolver';
import type { ProceduralCanvas2DContext } from './proceduralWorld';
import type { CharacterTraits, ResolvedCharacter } from './proceduralCharacters';
import { createRoughGenerator, drawRoughDrawable } from './roughCanvas';
import type { RigProportions, SolvedPose, Vec2 } from './skeleton';
import {
  uprightTrailRad,
  type SecondaryMotion,
} from './secondaryMotion';

/**
 * The whiteboard skin: RoughJS strokes over the same solved skeleton every other
 * skin consumes, so a walk cycle is one mechanism wearing a pencil.
 */
export interface RoughSkinInput {
  ctx: ProceduralCanvas2DContext;
  pose: SolvedPose;
  rig: RigProportions;
  /** Canvas px per rig unit. */
  unit: number;
  /** Ground line in canvas px. */
  groundY: number;
  char: ResolvedCharacter;
  traits: CharacterTraits;
  style: VisualStyle;
  timeSec: number;
  seed: number;
  /** 0..1 draw-in of the whiteboard reveal. */
  inkProgress: number;
  facingDir: 1 | -1;
  /** Lids, brows, pupils and mouth silhouette, solved once per character. */
  face: FaceParams;
  /** Head lag behind the body, solved once per character. */
  secondary: SecondaryMotion;
  squash: { scaleX: number; scaleY: number };
  tumbleRad: number;
}

export interface RoughSkinResult {
  headX: number;
  headTopY: number;
}

/** Regenerating the jitter at 12fps is what makes the line feel hand drawn. */
const BOIL_FPS = 12;

export function drawRoughCharacter(input: RoughSkinInput): RoughSkinResult {
  const {
    ctx,
    pose,
    rig,
    unit,
    groundY,
    char,
    traits,
    style,
    timeSec,
    seed,
    inkProgress,
    facingDir,
    face,
    secondary,
    squash,
    tumbleRad,
  } = input;

  const isChalk = style === 'chalkboard';
  const stroke = isChalk ? '#f8fafc' : '#0f172a';
  const paper = isChalk ? '#132a1e' : '#ffffff';
  const sw = 4.2;
  const headR = rig.headRadius;
  const gen = createRoughGenerator(seed + Math.floor(timeSec * BOIL_FPS));

  ctx.save();
  ctx.translate(0, groundY);
  ctx.scale(unit, unit);

  ctx.fillStyle = `rgba(0, 0, 0, ${(pose.shadow.alpha * 0.5).toFixed(3)})`;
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

  const sketch = (a: Vec2, b: Vec2, width: number, roughness: number): void => {
    drawRoughDrawable(
      ctx,
      gen.line(a.x, a.y, b.x, b.y, { stroke, strokeWidth: width, roughness }),
      inkProgress,
    );
  };
  const chain = (points: Vec2[], width = sw): void => {
    for (let i = 1; i < points.length; i += 1) {
      sketch(points[i - 1], points[i], width, 1.15);
    }
  };

  // Legs, spine, shoulders and arms come straight off the solved joints, so the
  // pencil figure bends at elbows and knees like every other skin.
  chain([pose.hipL, pose.kneeL, pose.ankleL]);
  chain([pose.hipR, pose.kneeR, pose.ankleR]);
  chain([pose.ankleL, pose.toeL], 3.4);
  chain([pose.ankleR, pose.toeR], 3.4);
  chain([pose.pelvis, pose.neck], sw + 0.4);
  chain([pose.shoulderL, pose.shoulderR], 3.6);
  chain([pose.shoulderL, pose.elbowL, pose.handL]);
  chain([pose.shoulderR, pose.elbowR, pose.handR]);

  for (const hand of [pose.handL, pose.handR]) {
    drawRoughDrawable(
      ctx,
      gen.circle(hand.x, hand.y, 11, {
        stroke,
        strokeWidth: 2.6,
        fill: stroke,
        fillStyle: 'solid',
        roughness: 0.8,
      }),
      inkProgress,
    );
  }

  ctx.save();
  ctx.translate(pose.head.x, pose.head.y);
  ctx.rotate(pose.headTilt + uprightTrailRad(secondary.headRad, facingDir));

  drawRoughDrawable(
    ctx,
    gen.circle(0, 0, headR * 2, {
      stroke,
      strokeWidth: sw + 0.8,
      fill: paper,
      fillStyle: 'solid',
      roughness: 1.3,
    }),
    inkProgress,
  );

  const eyeY = -0.14 * headR;
  const eyeSpread = 0.36 * headR;
  const eyeOpen = Math.max(0.08, face.eyeOpen);
  const pupilX = face.pupilX * 2.6;
  const wide = eyeOpen > 1.02;
  const lid = Math.min(1, eyeOpen);
  ctx.strokeStyle = stroke;
  ctx.fillStyle = stroke;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  if (lid < 0.35) {
    ctx.beginPath();
    ctx.moveTo(-eyeSpread - 6, eyeY);
    ctx.lineTo(-eyeSpread + 6, eyeY);
    ctx.moveTo(eyeSpread - 6, eyeY);
    ctx.lineTo(eyeSpread + 6, eyeY);
    ctx.stroke();
  } else {
    for (const side of [-1, 1] as const) {
      ctx.save();
      ctx.translate(side * eyeSpread + pupilX, eyeY);
      ctx.scale(1, lid);
      ctx.beginPath();
      if (wide) {
        ctx.lineWidth = 2.6;
        ctx.arc(0, 0, 7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, 2.4, 0, Math.PI * 2);
      } else {
        ctx.arc(0, 0, 4.6, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.restore();
    }
    const browY = eyeY - 12 - face.browRaise * 6;
    const innerDrop = -face.browInner * 5;
    if (face.browRaise !== 0 || face.browInner !== 0) {
      ctx.beginPath();
      ctx.lineWidth = 3;
      ctx.moveTo(-eyeSpread - 8, browY);
      ctx.lineTo(-eyeSpread + 8, browY + innerDrop);
      ctx.moveTo(eyeSpread + 8, browY);
      ctx.lineTo(eyeSpread - 8, browY + innerDrop);
      ctx.stroke();
    }
  }

  drawMouthByParams(ctx, face.mouth, 0.62 * headR, 1, stroke);

  let glyph = '';
  if (char.action === 'think') glyph = '?';
  else if (char.action === 'point') glyph = '!';
  else if (char.action === 'celebrate') glyph = '★';
  else if (char.action === 'hug') glyph = '♥';
  if (glyph && inkProgress > 0.6) {
    ctx.fillStyle = traits.accentColor;
    ctx.font = '900 34px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      glyph,
      58 * facingDir,
      -headR - 6 + Math.sin(timeSec * 4) * 5,
    );
  }

  ctx.restore(); // head
  ctx.restore(); // rig space

  return {
    headX: pose.head.x * unit,
    headTopY: groundY + (pose.head.y - headR) * unit,
  };
}
