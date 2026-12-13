import { solveTwoBone } from './ik';
import { lerp } from './easing';

export interface Vec2 {
  x: number;
  y: number;
}

/**
 * Bone lengths in rig units (1 unit = 1 px at charScale 1). `hipHeight` is
 * always a fraction of the full leg length so a standing pose keeps a small
 * knee bend, which keeps the IK bend side well defined.
 */
export interface RigProportions {
  hipHeight: number;
  hipHalf: number;
  spineLen: number;
  neckLen: number;
  shoulderDrop: number;
  shoulderHalf: number;
  headRadius: number;
  upperArm: number;
  lowerArm: number;
  upperLeg: number;
  lowerLeg: number;
  footLen: number;
  stanceHalf: number;
}

export const STICK_RIG: RigProportions = {
  upperLeg: 70,
  lowerLeg: 66,
  // A 1.5% shortfall leaves a knee jut of about a tenth of the leg, which reads
  // as a relaxed joint. Deeper and the figure stands with skis instead of legs.
  hipHeight: 0.985 * (70 + 66),
  hipHalf: 8,
  spineLen: 104,
  neckLen: 30,
  shoulderDrop: 14,
  shoulderHalf: 18,
  headRadius: 32,
  upperArm: 52,
  lowerArm: 48,
  footLen: 12,
  stanceHalf: 18,
};

/**
 * The whiteboard pencil figure: stick limbs, but a larger head and a wider
 * stance so the face and the planted feet stay readable at rough stroke widths.
 */
export const ROUGH_RIG: RigProportions = {
  ...STICK_RIG,
  headRadius: 42,
  stanceHalf: 22,
};

/**
 * The stocky outfit proportions: a wide shoulder line, a short leg and a large
 * head, so the flat skins read as characters rather than as diagrams.
 */
export const FLAT_RIG: RigProportions = {
  upperLeg: 36,
  lowerLeg: 35,
  hipHeight: 0.985 * (36 + 35),
  hipHalf: 16,
  spineLen: 98,
  neckLen: 39,
  shoulderDrop: 14,
  shoulderHalf: 34,
  headRadius: 46,
  upperArm: 44,
  lowerArm: 42,
  footLen: 16,
  stanceHalf: 22,
};

export type ContactId = 'none' | 'forehead' | 'chin' | 'cheek' | 'chest';

export interface ArmSpec {
  /** FK angle from straight down, positive swings the arm outward. */
  upper: number;
  /** FK forearm flex relative to the upper arm. */
  elbow: number;
  /** 0..1 blend from the FK hand toward the contact point. */
  reach: number;
  contact: ContactId;
}

export interface FootSpec {
  /** World X relative to the anchor, in stanceHalf units. */
  x: number;
  /** Height above the ground, in leg-length units. */
  y: number;
  pitch: number;
}

/**
 * One number per animated quantity, in normalised rig units so the same pose
 * library drives every skin. Blend these, never solved joint positions.
 */
export interface PoseSpec {
  /** World X relative to the anchor, in stanceHalf units. */
  rootX: number;
  /** Pelvis height above the ground, in hipHeight units (1 = neutral stand). */
  rootY: number;
  spineBend: number;
  headTilt: number;
  /** Shoulder raise, in shoulderHalf units. */
  shoulderLift: number;
  armL: ArmSpec;
  armR: ArmSpec;
  footL: FootSpec;
  footR: FootSpec;
  browL: number;
  browR: number;
  eyeOpen: number;
  mouthSmile: number;
}

export interface MouthParams {
  halfW: number;
  halfH: number;
  teeth: number;
  tongue: number;
  curve: number;
  round: number;
}

/** World-space joints in rig units: origin at (anchorX, groundY), y down. */
export interface SolvedPose {
  pelvis: Vec2;
  chest: Vec2;
  neck: Vec2;
  head: Vec2;
  shoulderL: Vec2;
  shoulderR: Vec2;
  elbowL: Vec2;
  elbowR: Vec2;
  handL: Vec2;
  handR: Vec2;
  hipL: Vec2;
  hipR: Vec2;
  kneeL: Vec2;
  kneeR: Vec2;
  ankleL: Vec2;
  ankleR: Vec2;
  toeL: Vec2;
  toeR: Vec2;
  headTilt: number;
  spineBend: number;
  eyeOpen: number;
  browL: number;
  browR: number;
  mouth: MouthParams;
  plantedL: boolean;
  plantedR: boolean;
  elevationPx: number;
  shadow: { cx: number; rx: number; ry: number; alpha: number };
}

export interface PoseContext {
  facingDir: 1 | -1;
  /** Anchor X in rig units; the skin translates to it before scaling. */
  anchorX: number;
}

const NEUTRAL_MOUTH: MouthParams = {
  halfW: 9,
  halfH: 2,
  teeth: 0,
  tongue: 0,
  curve: 0,
  round: 0,
};

function resolveContact(
  contact: ContactId,
  side: 1 | -1,
  head: Vec2,
  chest: Vec2,
  rig: RigProportions,
  facingDir: 1 | -1,
): Vec2 {
  const r = rig.headRadius;
  switch (contact) {
    case 'forehead':
      return { x: head.x + 0.44 * r * facingDir, y: head.y + 0.12 * r };
    case 'chin':
      return { x: head.x + 0.31 * r * facingDir, y: head.y + 0.94 * r };
    case 'cheek':
      return { x: head.x + side * 0.62 * r, y: head.y + 0.5 * r };
    case 'chest':
      return { x: chest.x, y: chest.y + 0.2 * rig.spineLen };
    default:
      return head;
  }
}

function solveArm(
  shoulder: Vec2,
  side: 1 | -1,
  spec: ArmSpec,
  contactPoint: Vec2,
  rig: RigProportions,
): { elbow: Vec2; hand: Vec2 } {
  const a = rig.upperArm;
  const b = rig.lowerArm;

  const fkElbow: Vec2 = {
    x: shoulder.x + side * Math.sin(spec.upper) * a,
    y: shoulder.y + Math.cos(spec.upper) * a,
  };
  const fkHand: Vec2 = {
    x: fkElbow.x + side * Math.sin(spec.upper + spec.elbow) * b,
    y: fkElbow.y + Math.cos(spec.upper + spec.elbow) * b,
  };

  const reach = Math.min(1, Math.max(0, spec.reach));
  const target: Vec2 = {
    x: lerp(fkHand.x, contactPoint.x, reach),
    y: lerp(fkHand.y, contactPoint.y, reach),
  };

  // Keep the elbow on the same side the FK arm put it, so the bend never flips
  // while a pose blends in or out.
  const cross =
    (target.x - shoulder.x) * (fkElbow.y - shoulder.y) -
    (target.y - shoulder.y) * (fkElbow.x - shoulder.x);
  const bendSign: 1 | -1 = cross > 0 ? -1 : 1;

  const s = solveTwoBone(
    shoulder.x,
    shoulder.y,
    target.x,
    target.y,
    a,
    b,
    bendSign,
  );
  return { elbow: { x: s.mx, y: s.my }, hand: { x: s.ex, y: s.ey } };
}

/**
 * Blend a PoseSpec into world-space joints. IK runs once, after blending, so
 * every bone keeps its exact length for any blended pose.
 */
export function solvePose(
  spec: PoseSpec,
  rig: RigProportions,
  ctx: PoseContext,
): SolvedPose {
  const { facingDir, anchorX } = ctx;
  const legLen = rig.upperLeg + rig.lowerLeg;

  const pelvis: Vec2 = {
    x: anchorX + spec.rootX * rig.stanceHalf,
    y: -spec.rootY * rig.hipHeight,
  };

  const bend = spec.spineBend * facingDir;
  const sx = Math.sin(bend);
  const sy = -Math.cos(bend);
  const rx = Math.cos(bend);
  const ry = Math.sin(bend);

  const chest: Vec2 = {
    x: pelvis.x + sx * rig.spineLen * 0.55,
    y: pelvis.y + sy * rig.spineLen * 0.55,
  };
  const neck: Vec2 = {
    x: pelvis.x + sx * rig.spineLen,
    y: pelvis.y + sy * rig.spineLen,
  };

  const lift = spec.shoulderLift * rig.shoulderHalf;
  const shoulderCenterX = neck.x - sx * (rig.shoulderDrop - lift);
  const shoulderCenterY = neck.y - sy * (rig.shoulderDrop - lift);
  const shoulderL: Vec2 = {
    x: shoulderCenterX - rx * rig.shoulderHalf,
    y: shoulderCenterY - ry * rig.shoulderHalf,
  };
  const shoulderR: Vec2 = {
    x: shoulderCenterX + rx * rig.shoulderHalf,
    y: shoulderCenterY + ry * rig.shoulderHalf,
  };

  const tilt = bend + spec.headTilt * facingDir;
  const head: Vec2 = {
    x: neck.x + Math.sin(tilt) * rig.neckLen,
    y: neck.y - Math.cos(tilt) * rig.neckLen,
  };

  const hipL: Vec2 = { x: pelvis.x - rig.hipHalf, y: pelvis.y };
  const hipR: Vec2 = { x: pelvis.x + rig.hipHalf, y: pelvis.y };

  const footTargetL: Vec2 = {
    x: anchorX + spec.footL.x * rig.stanceHalf,
    y: -spec.footL.y * legLen,
  };
  const footTargetR: Vec2 = {
    x: anchorX + spec.footR.x * rig.stanceHalf,
    y: -spec.footR.y * legLen,
  };

  // Knees always bend toward the facing direction; a constant sign per limb.
  const legBendSign: 1 | -1 = facingDir === 1 ? -1 : 1;
  const legL = solveTwoBone(
    hipL.x,
    hipL.y,
    footTargetL.x,
    footTargetL.y,
    rig.upperLeg,
    rig.lowerLeg,
    legBendSign,
  );
  const legR = solveTwoBone(
    hipR.x,
    hipR.y,
    footTargetR.x,
    footTargetR.y,
    rig.upperLeg,
    rig.lowerLeg,
    legBendSign,
  );

  // The ankle is the IK end effector, so the lower-leg bone keeps its exact
  // length even when a pose asks for a target the leg cannot reach.
  const ankleL: Vec2 = { x: legL.ex, y: legL.ey };
  const ankleR: Vec2 = { x: legR.ex, y: legR.ey };

  // Foot direction is normalised so the toe stays exactly footLen from the
  // ankle at any pitch; the small upward bias keeps the sole off the floor.
  const toeOffset = (pitch: number): Vec2 => {
    const fx = Math.cos(pitch) * facingDir;
    const fy = -Math.sin(pitch) - 0.085;
    const n = Math.hypot(fx, fy);
    return { x: (fx / n) * rig.footLen, y: (fy / n) * rig.footLen };
  };
  const offL = toeOffset(spec.footL.pitch);
  const offR = toeOffset(spec.footR.pitch);
  const toeL: Vec2 = { x: ankleL.x + offL.x, y: ankleL.y + offL.y };
  const toeR: Vec2 = { x: ankleR.x + offR.x, y: ankleR.y + offR.y };

  const armL = solveArm(
    shoulderL,
    -1,
    spec.armL,
    resolveContact(spec.armL.contact, -1, head, chest, rig, facingDir),
    rig,
  );
  const armR = solveArm(
    shoulderR,
    1,
    spec.armR,
    resolveContact(spec.armR.contact, 1, head, chest, rig, facingDir),
    rig,
  );

  const elevation = Math.max(0, -pelvis.y - rig.hipHeight);
  const footSpread = Math.abs(ankleR.x - ankleL.x);
  const shadowScale = Math.max(0.42, 1 - (elevation / (200 * legLen)) * 0.55);

  return {
    pelvis,
    chest,
    neck,
    head,
    shoulderL,
    shoulderR,
    elbowL: armL.elbow,
    elbowR: armR.elbow,
    handL: armL.hand,
    handR: armR.hand,
    hipL,
    hipR,
    kneeL: { x: legL.mx, y: legL.my },
    kneeR: { x: legR.mx, y: legR.my },
    ankleL,
    ankleR,
    toeL,
    toeR,
    headTilt: tilt,
    spineBend: bend,
    eyeOpen: spec.eyeOpen,
    browL: spec.browL,
    browR: spec.browR,
    mouth: NEUTRAL_MOUTH,
    plantedL: spec.footL.y <= 0,
    plantedR: spec.footR.y <= 0,
    elevationPx: elevation,
    shadow: {
      cx: (ankleL.x + ankleR.x) / 2,
      rx: Math.max(18, footSpread / 2 + 22) * shadowScale,
      ry: Math.max(18, footSpread / 2 + 22) * 0.22 * shadowScale,
      alpha: 0.34 * shadowScale,
    },
  };
}
