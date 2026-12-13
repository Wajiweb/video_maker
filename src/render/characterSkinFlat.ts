import type { VisualStyle } from '../types/script';
import {
  drawDeityAndSpeciesOverlays,
  drawHeldItem,
  drawMouthByParams,
} from './characterParts';
import type { FaceParams } from './faceSolver';
import type { ProceduralCanvas2DContext } from './proceduralWorld';
import type { CharacterTraits, ResolvedCharacter } from './proceduralCharacters';
import type { RigProportions, SolvedPose, Vec2 } from './skeleton';
import {
  hangingTrailX,
  uprightTrailRad,
  type SecondaryMotion,
} from './secondaryMotion';

/**
 * The stocky outfit skin: flat fills and thick rounded limbs over the same
 * solved skeleton the ink skin uses, so a walk or a punch is identical
 * mechanics under every costume.
 */
export interface FlatSkinInput {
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
  slotIndex: number;
  facingDir: 1 | -1;
  /** Lids, brows, pupils and mouth silhouette, solved once per character. */
  face: FaceParams;
  /** Cape, hair, tie and prop lag, solved once per character. */
  secondary: SecondaryMotion;
  squash: { scaleX: number; scaleY: number };
  tumbleRad: number;
  /** Scale from the figure's entrance spring, 1 once settled. */
  entryScale: number;
}

export interface FlatSkinResult {
  /** Head centre in canvas px, for speech bubbles and held items. */
  headX: number;
  headTopY: number;
}

/** Pixel art snaps the whole figure to a coarse grid instead of a new skeleton. */
const PIXEL_GRID = 7;

function snapVec(v: Vec2): Vec2 {
  return {
    x: Math.round(v.x / PIXEL_GRID) * PIXEL_GRID,
    y: Math.round(v.y / PIXEL_GRID) * PIXEL_GRID,
  };
}

/** A filled square of `cells` grid steps, centred on a point in rig units. */
function pixelCell(
  ctx: ProceduralCanvas2DContext,
  x: number,
  y: number,
  cells: number,
): void {
  const s = cells * PIXEL_GRID;
  ctx.fillRect(
    Math.round(x / PIXEL_GRID) * PIXEL_GRID - s / 2,
    Math.round(y / PIXEL_GRID) * PIXEL_GRID - s / 2,
    s,
    s,
  );
}

/** Joint-quantised copy of the pose, so a blocky skin never drifts off grid. */
function quantisePose(pose: SolvedPose): SolvedPose {
  return {
    ...pose,
    pelvis: snapVec(pose.pelvis),
    chest: snapVec(pose.chest),
    neck: snapVec(pose.neck),
    head: snapVec(pose.head),
    shoulderL: snapVec(pose.shoulderL),
    shoulderR: snapVec(pose.shoulderR),
    elbowL: snapVec(pose.elbowL),
    elbowR: snapVec(pose.elbowR),
    handL: snapVec(pose.handL),
    handR: snapVec(pose.handR),
    hipL: snapVec(pose.hipL),
    hipR: snapVec(pose.hipR),
    kneeL: snapVec(pose.kneeL),
    kneeR: snapVec(pose.kneeR),
    ankleL: snapVec(pose.ankleL),
    ankleR: snapVec(pose.ankleR),
    toeL: snapVec(pose.toeL),
    toeR: snapVec(pose.toeR),
  };
}

export function drawFlatCharacter(input: FlatSkinInput): FlatSkinResult {
  const {
    ctx,
    rig,
    unit,
    groundY,
    char,
    traits,
    style,
    timeSec,
    slotIndex,
    facingDir,
    face,
    secondary,
    squash,
    tumbleRad,
    entryScale,
  } = input;

  const pixel = style === 'pixel_art';
  const pose = pixel ? quantisePose(input.pose) : input.pose;

  const outlineW = style === 'comic' ? 5 : 2.5;
  const outlineColor = '#09090b';
  const outlined = style === 'comic' || style === 'paper_cutout';
  const horror = style === 'horror';
  const skinTone = horror ? '#d4d4d8' : traits.skinTone;
  const outfit = horror ? '#27272a' : (char.color ?? traits.outfitColor);
  const limbColor = horror ? '#3f3f46' : (char.color ?? traits.outfitColor);
  const torsoW = rig.shoulderHalf * 2 + 6;
  const headR = rig.headRadius;
  /** Head block for the pixel skin: an even number of grid steps, in rig units. */
  const headBox = Math.round((2 * headR) / PIXEL_GRID) * PIXEL_GRID;

  ctx.save();
  ctx.translate(0, groundY);
  ctx.scale(unit, unit);
  ctx.lineCap = pixel ? 'butt' : 'round';
  ctx.lineJoin = pixel ? 'miter' : 'round';

  // Grounded contact shadow, sized by the solved foot spread.
  ctx.fillStyle = `rgba(0, 0, 0, ${input.pose.shadow.alpha.toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(
    input.pose.shadow.cx,
    0,
    input.pose.shadow.rx,
    input.pose.shadow.ry,
    0,
    0,
    Math.PI * 2,
  );
  ctx.fill();

  // Squash, tumble and the entrance spring pivot on the floor, so a stretched
  // figure keeps its feet planted instead of sinking through the stage.
  ctx.translate(pose.pelvis.x, 0);
  if (tumbleRad !== 0) ctx.rotate(tumbleRad);
  ctx.scale(squash.scaleX * entryScale, squash.scaleY * entryScale);
  ctx.translate(-pose.pelvis.x, 0);

  if (style === 'paper_cutout') {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
    ctx.shadowBlur = 20;
    ctx.shadowOffsetY = 10;
  } else if (style === 'glow_sketch') {
    ctx.shadowColor = '#fbbf24';
    ctx.shadowBlur = 18;
  }

  drawDeityAndSpeciesOverlays(
    ctx,
    char,
    1,
    pose.head.x,
    pose.head.y,
    headR,
    pose.neck.y,
    timeSec,
    style,
  );

  if (char.cape || style === 'mythology') {
    // The hem reads the body ~0.09 s after the shoulders and reads it harder, so
    // a start, a stop or a punch rolls up the cape instead of sliding a panel.
    const capeLen = rig.spineLen + 78;
    const billow = Math.sin(timeSec * 1.7 - 0.55) * 0.035;
    const shoulderSway =
      hangingTrailX(secondary.capeRad, capeLen * 0.4, facingDir) - facingDir * 7;
    const hemSway =
      hangingTrailX(secondary.capeTipRad + billow, capeLen, facingDir) -
      facingDir * 20;
    ctx.save();
    ctx.fillStyle = char.color ?? traits.accentColor;
    ctx.beginPath();
    ctx.moveTo(pose.pelvis.x - torsoW * 0.35 + shoulderSway * 0.4, pose.shoulderL.y + 8);
    ctx.lineTo(pose.pelvis.x + torsoW * 0.35 + shoulderSway, pose.shoulderR.y + 8);
    ctx.lineTo(pose.pelvis.x + torsoW * 0.58 + hemSway, pose.pelvis.y + 78);
    ctx.lineTo(pose.pelvis.x - torsoW * 0.58 + hemSway * 0.82, pose.pelvis.y + 78);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  const boneChain = (points: Vec2[], width: number): void => {
    if (pixel) {
      // A bone is a row of grid cells, which is what makes the figure read as
      // pixel art rather than as a chunky vector with the joints quantised.
      ctx.fillStyle = limbColor;
      const cells = Math.max(1, Math.round(width / PIXEL_GRID));
      for (let i = 1; i < points.length; i += 1) {
        const a = points[i - 1];
        const b = points[i];
        const steps = Math.max(
          1,
          Math.round(Math.hypot(b.x - a.x, b.y - a.y) / (PIXEL_GRID * 0.5)),
        );
        for (let s = 0; s <= steps; s += 1) {
          const k = s / steps;
          pixelCell(
            ctx,
            a.x + (b.x - a.x) * k,
            a.y + (b.y - a.y) * k,
            cells,
          );
        }
      }
      return;
    }
    ctx.strokeStyle = limbColor;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i].x, points[i].y);
    ctx.stroke();
  };

  // Legs are two IK bones each, so a planted foot stays exactly where it landed.
  boneChain([pose.hipL, pose.kneeL, pose.ankleL], 18);
  boneChain([pose.hipR, pose.kneeR, pose.ankleR], 18);
  boneChain([pose.ankleL, pose.toeL], 15);
  boneChain([pose.ankleR, pose.toeR], 15);

  // Torso rides the solved spine, so lean and breathing come from the pose.
  ctx.save();
  ctx.translate(pose.pelvis.x, pose.pelvis.y);
  ctx.rotate(pose.spineBend);
  ctx.fillStyle = outfit;
  ctx.beginPath();
  ctx.roundRect(-torsoW / 2, -rig.spineLen, torsoW, rig.spineLen, pixel ? 0 : 24);
  ctx.fill();
  if (outlined) {
    ctx.lineWidth = outlineW;
    ctx.strokeStyle = outlineColor;
    ctx.stroke();
  }

  if (traits.accessory === 'tie') {
    // A tie is a short hanging link, so it answers the body late and its tip
    // travels further than the knot does.
    const tieSway = hangingTrailX(
      secondary.tieRad + Math.sin(timeSec * 2.1 - 0.5) * 0.03,
      60,
      facingDir,
    );
    ctx.fillStyle = traits.accentColor;
    ctx.beginPath();
    ctx.moveTo(0, -rig.spineLen + 6);
    ctx.lineTo(9 + tieSway * 0.45, -rig.spineLen + 52);
    ctx.lineTo(tieSway, -rig.spineLen + 66);
    ctx.lineTo(-9 + tieSway * 0.45, -rig.spineLen + 52);
    ctx.closePath();
    ctx.fill();
  } else if (traits.accessory === 'scarf') {
    ctx.fillStyle = traits.accentColor;
    ctx.fillRect(-torsoW * 0.44, -rig.spineLen - 4, torsoW * 0.88, 18);
  }
  ctx.restore();

  // Arms get real elbows from the same IK the legs use. The far arm is drawn
  // first so the near one crosses over it.
  const drawArm = (shoulder: Vec2, elbow: Vec2, hand: Vec2): void => {
    boneChain([shoulder, elbow, hand], 15);
    ctx.fillStyle = skinTone;
    if (pixel) {
      pixelCell(ctx, hand.x, hand.y, 2);
      return;
    }
    ctx.beginPath();
    ctx.arc(hand.x, hand.y, 9, 0, Math.PI * 2);
    ctx.fill();
  };
  const arms: Array<[Vec2, Vec2, Vec2]> =
    facingDir === 1
      ? [
          [pose.shoulderL, pose.elbowL, pose.handL],
          [pose.shoulderR, pose.elbowR, pose.handR],
        ]
      : [
          [pose.shoulderR, pose.elbowR, pose.handR],
          [pose.shoulderL, pose.elbowL, pose.handL],
        ];
  for (const [shoulder, elbow, hand] of arms) drawArm(shoulder, elbow, hand);

  const heldItemName = char.hold ?? char.items?.[0];
  if (heldItemName) {
    drawHeldItem(
      ctx,
      heldItemName,
      pose.handR.x,
      pose.handR.y,
      uprightTrailRad(
        secondary.itemRad + Math.sin(timeSec * 2.4 - 0.7) * 0.05,
        facingDir,
      ),
      1,
      facingDir,
    );
  }

  // Head, tilted with the solved spine plus its own nod and its lag behind the
  // body. A pixel head stays axis-aligned, because a rotated block lands off grid.
  ctx.save();
  ctx.translate(pose.head.x, pose.head.y);
  if (!pixel) {
    ctx.rotate(pose.headTilt + uprightTrailRad(secondary.headRad, facingDir));
  }

  ctx.fillStyle = skinTone;
  if (pixel) {
    ctx.fillRect(-headBox / 2, -headBox / 2, headBox, headBox);
  } else {
    ctx.beginPath();
    ctx.arc(0, 0, headR, 0, Math.PI * 2);
    ctx.fill();
    if (outlined) {
      ctx.lineWidth = outlineW;
      ctx.strokeStyle = outlineColor;
      ctx.stroke();
    }
  }

  // Hair rides the head a beat late: it swings back as the figure accelerates
  // and settles down after the head has already stopped.
  ctx.save();
  if (!pixel) {
    ctx.rotate(uprightTrailRad(secondary.hairRad * 1.6, facingDir));
  }
  ctx.translate(
    0,
    Math.abs(secondary.hairRad) * headR * 1.1 +
      Math.sin(timeSec * 2.2 + slotIndex) * 1.5,
  );
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.fillStyle = traits.hairColor;
  ctx.beginPath();
  if (pixel) {
    ctx.rect(-headBox / 2, -headBox / 2, headBox, 2 * PIXEL_GRID);
    if (traits.hairStyle === 'spiky') {
      ctx.rect(-headBox / 2, -headBox / 2 - PIXEL_GRID, 2 * PIXEL_GRID, PIXEL_GRID);
      ctx.rect(headBox / 2 - 2 * PIXEL_GRID, -headBox / 2 - PIXEL_GRID, 2 * PIXEL_GRID, PIXEL_GRID);
    } else if (traits.hairStyle === 'bun') {
      ctx.rect(-PIXEL_GRID, -headBox / 2 - 2 * PIXEL_GRID, 2 * PIXEL_GRID, 2 * PIXEL_GRID);
    }
    ctx.fill();
  } else if (traits.hairStyle === 'spiky') {
    ctx.arc(0, -6, headR * 1.02, Math.PI, Math.PI * 2);
    ctx.lineTo(headR * 0.85, -headR * 1.18);
    ctx.lineTo(0, -headR * 1.38);
    ctx.lineTo(-headR * 0.72, -headR * 1.14);
    ctx.closePath();
  } else if (traits.hairStyle === 'bun') {
    ctx.arc(0, -4, headR * 1.02, Math.PI, Math.PI * 2);
    ctx.arc(0, -headR * 1.18, headR * 0.42, 0, Math.PI * 2);
  } else if (traits.hairStyle === 'hoodie') {
    ctx.arc(0, 0, headR * 1.15, Math.PI * 0.85, Math.PI * 2.15);
  } else {
    ctx.arc(0, -6, headR * 1.04, Math.PI * 0.95, Math.PI * 2.05);
  }
  ctx.fill();
  ctx.restore();

  const eyeY = pixel ? -PIXEL_GRID : -4;
  const eyeOffsetX = pixel ? 2 * PIXEL_GRID : 16;
  const pupilShiftX = pixel ? 0 : face.pupilX * 4.5;
  const eyeOpen = Math.max(0.08, face.eyeOpen);
  const eyeR = 5 + Math.max(0, eyeOpen - 1) * 12;

  for (const side of [-1, 1] as const) {
    ctx.save();
    ctx.translate(side * eyeOffsetX + pupilShiftX, eyeY);
    ctx.scale(1, Math.min(1, eyeOpen));
    ctx.fillStyle = '#09090b';
    if (pixel) {
      ctx.fillRect(-4, -4, 8, 8);
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, eyeR, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(1.8, -1.8, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // One brow signal for every emotion: raise lifts both ends, inner tilts the
  // ends nearest the nose up (sad) or down (angry).
  const browY = eyeY - 12 - face.browRaise * 6;
  const innerDrop = -face.browInner * 5;
  ctx.strokeStyle = traits.hairColor;
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(-eyeOffsetX - 8, browY);
  ctx.lineTo(-eyeOffsetX + 8, browY + innerDrop);
  ctx.moveTo(eyeOffsetX + 8, browY);
  ctx.lineTo(eyeOffsetX - 8, browY + innerDrop);
  ctx.stroke();

  if (traits.accessory === 'glasses') {
    ctx.strokeStyle = '#18181b';
    ctx.lineWidth = 2.6;
    ctx.strokeRect(-eyeOffsetX - 10, eyeY - 8, 20, 16);
    ctx.strokeRect(eyeOffsetX - 10, eyeY - 8, 20, 16);
    ctx.beginPath();
    ctx.moveTo(-eyeOffsetX + 10, eyeY);
    ctx.lineTo(eyeOffsetX - 10, eyeY);
    ctx.stroke();
  } else if (traits.accessory === 'headphones') {
    ctx.strokeStyle = traits.accentColor;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, headR * 1.08, Math.PI, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = traits.accentColor;
    ctx.fillRect(-headR * 1.15, -10, 10, 24);
    ctx.fillRect(headR * 0.95, -10, 10, 24);
  }

  drawMouthByParams(
    ctx,
    face.mouth,
    18,
    1,
    horror ? '#18181b' : '#09090b',
  );

  if (face.tears > 0) {
    ctx.fillStyle = '#38bdf8';
    for (let t = 0; t < 2; t += 1) {
      const dropY = (timeSec * 75 + t * 22) % 36;
      const side = t === 0 ? -eyeOffsetX : eyeOffsetX;
      ctx.beginPath();
      ctx.arc(side, eyeY + 8 + dropY, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (face.sweat > 0) {
    const drip = (timeSec * 1.4) % 1;
    ctx.save();
    ctx.globalAlpha = Math.max(0.2, 1 - drip);
    ctx.fillStyle = '#7dd3fc';
    ctx.beginPath();
    ctx.arc(headR * 0.82, -headR * 0.4 + drip * 26, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (char.action === 'celebrate') {
    ctx.fillStyle = traits.accentColor;
    for (let s = 0; s < 4; s += 1) {
      const angle = timeSec * 3 + (s * Math.PI) / 2;
      ctx.beginPath();
      ctx.arc(Math.cos(angle) * 75, -40 + Math.sin(angle * 2) * 16, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore(); // head
  ctx.restore(); // rig space

  return {
    headX: pose.head.x * unit,
    headTopY: groundY + (pose.head.y - headR) * unit,
  };
}
