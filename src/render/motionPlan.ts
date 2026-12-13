import type { CharacterAction, TransitionType } from '../types/script';
import { clamp01, lerp } from './easing';
import {
  evalGait,
  planGait,
  rampIntegral,
  RUN_GAIT,
  WALK_GAIT,
} from './gait';
import { evalActionPose } from './poseLibrary';
import type {
  ArmSpec,
  FootSpec,
  PoseSpec,
  RigProportions,
  SolvedPose,
} from './skeleton';
import { solvePose } from './skeleton';
import { evalSecondaryMotion, type SecondaryMotion } from './secondaryMotion';

/** Per-character secondary motion the existing physics layer already computes. */
export interface MotionOverlay {
  /** Vertical offset in canvas px (negative is up). */
  liftPx: number;
  /** Signed lean in radians, already oriented by facing direction. */
  leanRad: number;
  squash: { scaleX: number; scaleY: number };
  tumbleRad: number;
  /**
   * Beat response in 0..1 as a function of local scene time. Secondary motion
   * differentiates it so a punch kicks the cape without the feet moving.
   */
  pulseAt?: (localTimeSec: number) => number;
}

export interface MotionPlanInput {
  action: CharacterAction;
  /** Absolute scene time in seconds. */
  timeSec: number;
  /** Seconds since the scene started. */
  localTimeSec: number;
  sceneDurationSec: number;
  /** Slot-shifted clock so two characters never move in lockstep. */
  cycle: number;
  isSpeaking: boolean;
  facingDir: 1 | -1;
  rig: RigProportions;
  overlay: MotionOverlay;
  floats: boolean;
  /** Canvas px per rig unit. */
  unit: number;
  /** Stage centre in rig units. */
  stageCenterX: number;
  /** Largest distance the character may travel, rig units. */
  travelBudget: number;
}

const RAMP_SEC = 0.35;

/**
 * How far a locomotion action may travel without the figure leaving the shot.
 * The span is centred on the character's slot and bounded by the nearer frame
 * edge, less a margin, so an off-centre character takes a shorter walk than a
 * centred one instead of strolling out of frame.
 */
export function locomotionBudget(
  slotCenterPx: number,
  widthPx: number,
  unit: number,
): number {
  const room = Math.min(slotCenterPx, widthPx - slotCenterPx) - widthPx * 0.12;
  return Math.max(widthPx * 0.15, room * 2) / unit;
}

function isLocomotion(action: CharacterAction): boolean {
  return action === 'walk' || action === 'run';
}

function rampWindow(sceneDurationSec: number): {
  rampUpSec: number;
  rampDownSec: number;
} {
  const each = Math.min(RAMP_SEC, Math.max(0.05, sceneDurationSec * 0.25));
  return { rampUpSec: each, rampDownSec: each };
}

/**
 * Stride length and start anchor for a locomotion action, so the whole walk
 * stays on stage and is centred on `stageCenterX`.
 */
function planLocomotion(input: MotionPlanInput): {
  strideLen: number;
  cycleSec: number;
  anchorX: number;
} {
  const params = input.action === 'run' ? RUN_GAIT : WALK_GAIT;
  const legLen = input.rig.upperLeg + input.rig.lowerLeg;
  const { rampUpSec, rampDownSec } = rampWindow(input.sceneDurationSec);
  const { strideLen, cycleSec } = planGait(
    params,
    legLen,
    input.travelBudget,
    rampUpSec,
    rampDownSec,
    input.sceneDurationSec,
  );
  const travelSec = rampIntegral(
    input.sceneDurationSec,
    rampUpSec,
    rampDownSec,
    input.sceneDurationSec,
  );
  // rootX advances strideLen per cycle.
  const travelled = (strideLen / cycleSec) * travelSec;
  const anchorX = input.stageCenterX - (input.facingDir * travelled) / 2;
  return { strideLen, cycleSec, anchorX };
}

/** Where in the stride this character's slot starts, in cycles. */
function slotPhaseOffset(input: MotionPlanInput, cycleSec: number): number {
  return (input.cycle - input.timeSec) / cycleSec;
}

function locomotionPose(
  input: MotionPlanInput,
  base: PoseSpec,
): { pose: PoseSpec; anchorX: number } {
  const params = input.action === 'run' ? RUN_GAIT : WALK_GAIT;
  const { rig, facingDir } = input;
  const legLen = rig.upperLeg + rig.lowerLeg;
  const { rampUpSec, rampDownSec } = rampWindow(input.sceneDurationSec);
  const { strideLen, cycleSec, anchorX } = planLocomotion(input);

  const gait = evalGait({
    timeSec: input.localTimeSec,
    rampUpSec,
    rampDownSec,
    endSec: input.sceneDurationSec,
    params,
    strideLen,
    cycleSec,
    // The slot shift keeps two walkers out of lockstep; expressed in strides it
    // moves the limb rhythm without touching the body's track.
    phaseOffset: slotPhaseOffset(input, cycleSec),
    legLen,
    hipHeight: rig.hipHeight,
    stanceHalf: rig.stanceHalf,
    hipHalf: rig.hipHalf,
  });

  const xSign = facingDir;
  // A runner carries the arms forward and folded; a walker lets them hang and
  // swing. Both bases ride on the facing direction so an arm never hangs
  // backward just because the character walks left.
  const armBase = input.action === 'run' ? 0.34 : 0.22;
  const elbowBase = input.action === 'run' ? 1.15 : 0.16;

  return {
    anchorX,
    pose: {
      ...base,
      rootX: (xSign * gait.rootX) / rig.stanceHalf,
      rootY: gait.rootY / rig.hipHeight,
      spineBend: gait.leanRad,
      headTilt: 0.02,
      footL: {
        x: (xSign * gait.footL.x) / rig.stanceHalf,
        y: gait.footL.y / legLen,
        pitch: gait.footL.pitch,
      },
      footR: {
        x: (xSign * gait.footR.x) / rig.stanceHalf,
        y: gait.footR.y / legLen,
        pitch: gait.footR.pitch,
      },
      armL: {
        upper: xSign * (armBase + gait.armSwingL),
        elbow: elbowBase + gait.elbowL,
        reach: 0,
        contact: 'none',
      },
      armR: {
        upper: xSign * (armBase + gait.armSwingR),
        elbow: elbowBase + gait.elbowR,
        reach: 0,
        contact: 'none',
      },
    },
  };
}

/** Breathing keeps a still figure alive without any stateful accumulator. */
function applyBreathing(pose: PoseSpec, cycle: number): void {
  const breath = Math.sin(cycle * 2.4);
  pose.spineBend += 0.012 * breath;
  pose.shoulderLift += 0.05 * breath;
  pose.rootY += 0.008 * breath;
}

function planPose(input: MotionPlanInput): {
  spec: PoseSpec;
  anchorX: number;
} {
  const { rig, facingDir, overlay, unit } = input;
  const legLen = rig.upperLeg + rig.lowerLeg;

  let anchorX = input.stageCenterX;
  let pose = evalActionPose(input.action, {
    timeSec: input.timeSec,
    cycle: input.cycle,
    isSpeaking: input.isSpeaking,
  });

  if (isLocomotion(input.action)) {
    const planned = locomotionPose(input, pose);
    pose = planned.pose;
    anchorX = planned.anchorX;
  } else {
    applyBreathing(pose, input.cycle);
  }

  const liftRig = -overlay.liftPx / unit;
  pose.rootY += liftRig / rig.hipHeight;
  pose.spineBend += overlay.leanRad * facingDir;

  if (input.floats) {
    const floatRig = 30 + Math.sin(input.cycle * 2.4) * 8;
    pose.rootY += floatRig / rig.hipHeight;
    pose.footL = { ...pose.footL, y: pose.footL.y + floatRig / legLen };
    pose.footR = { ...pose.footR, y: pose.footR.y + floatRig / legLen };
  }

  return { spec: pose, anchorX };
}

function blendArm(from: ArmSpec, to: ArmSpec, k: number): ArmSpec {
  return {
    upper: lerp(from.upper, to.upper, k),
    elbow: lerp(from.elbow, to.elbow, k),
    reach: lerp(from.reach, to.reach, k),
    // A hand target is discrete. Both arms are near the same place at the
    // midpoint, so switching there reads as the hand arriving, not teleporting.
    contact: k < 0.5 ? from.contact : to.contact,
  };
}

function blendFoot(from: FootSpec, to: FootSpec, k: number): FootSpec {
  return {
    x: lerp(from.x, to.x, k),
    y: lerp(from.y, to.y, k),
    pitch: lerp(from.pitch, to.pitch, k),
  };
}

/**
 * Mix two poses channel by channel. Solved joints must never be interpolated
 * directly: averaging world positions shortens bones mid-blend.
 */
function blendPoseSpec(from: PoseSpec, to: PoseSpec, k: number): PoseSpec {
  return {
    rootX: lerp(from.rootX, to.rootX, k),
    rootY: lerp(from.rootY, to.rootY, k),
    spineBend: lerp(from.spineBend, to.spineBend, k),
    headTilt: lerp(from.headTilt, to.headTilt, k),
    shoulderLift: lerp(from.shoulderLift, to.shoulderLift, k),
    armL: blendArm(from.armL, to.armL, k),
    armR: blendArm(from.armR, to.armR, k),
    footL: blendFoot(from.footL, to.footL, k),
    footR: blendFoot(from.footR, to.footR, k),
    browL: lerp(from.browL, to.browL, k),
    browR: lerp(from.browR, to.browR, k),
    eyeOpen: lerp(from.eyeOpen, to.eyeOpen, k),
    mouthSmile: lerp(from.mouthSmile, to.mouthSmile, k),
  };
}

export function evalCharacterPose(input: MotionPlanInput): SolvedPose {
  const { spec, anchorX } = planPose(input);
  return solvePose(spec, input.rig, {
    facingDir: input.facingDir,
    anchorX,
  });
}

/**
 * Seconds a scene keeps answering to the one before it. A dissolve or a whip pan
 * already hides the change, so a short carry is enough; a flash cut shows the new
 * frame plainly, so the figure is given a little longer to arrive.
 */
export function poseBlendSec(transition: TransitionType): number {
  return transition === 'flash_cut' ? 0.22 : 0.2;
}

/**
 * The first frames of a scene continue the pose of the one before it instead of
 * snapping to the new action. Both scenes are planned as specs and only the
 * blend is solved, so bones stay exactly their length all the way through.
 *
 * `carry` is how much of the outgoing scene remains: 1 is entirely the previous
 * pose, 0 entirely the new one.
 */
export function evalCrossScenePose(
  prev: MotionPlanInput,
  next: MotionPlanInput,
  carry: number,
): SolvedPose {
  const k = clamp01(carry);
  if (k <= 0) return evalCharacterPose(next);

  const from = planPose(next);
  const to = planPose(prev);
  const spec = blendPoseSpec(from.spec, to.spec, k);
  const anchorX = lerp(from.anchorX, to.anchorX, k);

  return solvePose(spec, next.rig, {
    facingDir: next.facingDir,
    anchorX,
  });
}

/**
 * The pelvis track in rig units as a closed-form function of local scene time.
 * Secondary motion differentiates this rather than reading the solved pose, so a
 * cape answers the body's acceleration without any simulation state, and a seek
 * recomputes exactly the same angle.
 */
function bodyTrack(input: MotionPlanInput): (localTimeSec: number) => number {
  const { rig, facingDir } = input;

  if (!isLocomotion(input.action)) {
    return (t) => {
      const spec = evalActionPose(input.action, {
        timeSec: t,
        cycle: t,
        isSpeaking: input.isSpeaking,
      });
      return input.stageCenterX + (facingDir * spec.rootX * rig.stanceHalf);
    };
  }

  const params = input.action === 'run' ? RUN_GAIT : WALK_GAIT;
  const { rampUpSec, rampDownSec } = rampWindow(input.sceneDurationSec);
  const { strideLen, cycleSec, anchorX } = planLocomotion(input);
  const offset = slotPhaseOffset(input, cycleSec);
  const swayAmp = params.swayStanceHalfs * rig.stanceHalf;

  return (t) => {
    const travelled = rampIntegral(
      t,
      rampUpSec,
      rampDownSec,
      input.sceneDurationSec,
    );
    const cycles = travelled / cycleSec;
    const sway =
      -swayAmp * Math.cos(2 * Math.PI * (cycles + offset - params.dutyBeta / 2));
    return anchorX + facingDir * (strideLen * cycles + sway);
  };
}

/**
 * Overlapping action for one character. Cape, hair, tie and held prop each read
 * the body's speed and acceleration from a moment earlier, further down the
 * chain reading later and harder.
 */
export function evalCharacterSecondary(
  input: MotionPlanInput,
): SecondaryMotion {
  const legLen = input.rig.upperLeg + input.rig.lowerLeg;
  const pulseAt = input.overlay.pulseAt;
  return evalSecondaryMotion({
    timeSec: input.localTimeSec,
    bodyX: bodyTrack(input),
    pulse: pulseAt,
    pulseTravel: pulseAt ? 0.06 * legLen : 0,
    velocityRef: 1.6 * legLen,
    accelRef: 6 * legLen,
  });
}
