import {
  bumpC1,
  bumpC2,
  smootherstep,
  smootherstepIntegral,
  softMin,
} from './easing';

/**
 * Locomotion as a closed-form function of time. Feet are planted in world
 * space for the whole stance phase, so a planted foot has exactly zero slide
 * by construction; every curve is C2 at its ends so nothing kinks.
 */

export interface GaitParams {
  /** Fraction of the cycle a foot spends planted. Above 0.5 there is double support. */
  dutyBeta: number;
  /** Seconds per full stride (two steps). */
  cycleSec: number;
  /** Stride length in leg-lengths. */
  strideLegLens: number;
  /** 0.5 puts the body over the foot at mid-stance; lower lands the foot further ahead. */
  plantBias: number;
  /** Pelvis bob amplitude in leg-lengths. */
  bobLegLens: number;
  /** +1 peaks at mid-stance (walk), -1 peaks in flight (run). */
  bobSign: 1 | -1 | 0;
  /** Swing foot clearance in leg-lengths. */
  liftLegLens: number;
  /** Forward lean at full speed, radians. */
  leanRad: number;
  /** Arm swing amplitude at full speed, radians. */
  armSwing: number;
  /** Elbow flex range across the swing, radians. */
  elbowSwing: number;
  /** Pelvis sway toward the stance foot, in stanceHalf units. */
  swayStanceHalfs: number;
  /**
   * How far the cadence may slow to fit a short stage before the stride gives
   * way instead. A walk can stroll; a run that slows its legs reads as a walk.
   */
  maxCycleScale: number;
}

/**
 * Stride and pelvis heights are tuned so the guard stays idle: it only acts
 * within a quarter of a rig unit of the true reach limit, which keeps normal
 * locomotion free of the pelvis jerk a wide soft clamp would add.
 */
export const WALK_GAIT: GaitParams = {
  dutyBeta: 0.62,
  cycleSec: 1.04,
  strideLegLens: 1.0,
  plantBias: 0.5,
  bobLegLens: 0.03,
  bobSign: 1,
  liftLegLens: 0.22,
  leanRad: 0.06,
  armSwing: 0.36,
  elbowSwing: 0.3,
  swayStanceHalfs: 0.22,
  maxCycleScale: 1.35,
};

export const RUN_GAIT: GaitParams = {
  dutyBeta: 0.42,
  cycleSec: 0.62,
  strideLegLens: 1.35,
  plantBias: 0.35,
  bobLegLens: 0.045,
  bobSign: -1,
  liftLegLens: 0.36,
  leanRad: 0.22,
  armSwing: 0.52,
  elbowSwing: 0.5,
  swayStanceHalfs: 0.12,
  maxCycleScale: 1.05,
};

/** Left foot lands on integer phases, right foot half a cycle later. */
const PHASE_OFFSET_L = 0;
const PHASE_OFFSET_R = 0.5;

/** Keeps the leg out of full extension, where the IK bend side is undefined. */
const REACH_SAFETY = 0.985;

/** Leg extension a planted foot may stand at, as a fraction of leg length. */
const STAND_REACH = 0.97;

/**
 * How far the body outruns a foot that has just left the ground and is still
 * too low to widen its own reach. Added to the stance spread so the pelvis
 * height clears the tightest moment of the cycle, not just mid-stance.
 */
const SWING_LEAD = 0.12;

/** A stride clamped to the travel budget still has to clear the ground. */
const MIN_LIFT_SCALE = 0.35;

export interface GaitFoot {
  /** World X relative to the anchor, rig units. */
  x: number;
  /** Height above the ground, rig units. */
  y: number;
  /** Toe pitch in radians; negative points the toe down during the swing. */
  pitch: number;
  planted: boolean;
}

export interface GaitState {
  /** Stride phase; one unit is a full cycle. */
  phase: number;
  /** 0..1 fraction of cruising speed at this instant. */
  speedFrac: number;
  /** World speed in rig units per second. */
  velocity: number;
  /** Pelvis X relative to the anchor, rig units. */
  rootX: number;
  /** Pelvis height above the ground, rig units. */
  rootY: number;
  /** Pelvis height before the reach guard; equals `rootY` when the guard is idle. */
  bobY: number;
  /** Pelvis shift toward the stance foot, rig units. */
  swayX: number;
  leanRad: number;
  footL: GaitFoot;
  footR: GaitFoot;
  /** Additive arm-shoulder angle, radians. */
  armSwingL: number;
  armSwingR: number;
  /** Additive elbow flex, radians. */
  elbowL: number;
  elbowR: number;
}

export interface GaitEvalInput {
  /** Seconds since the locomotion started. */
  timeSec: number;
  rampUpSec: number;
  rampDownSec: number;
  /** Seconds at which the locomotion stops. */
  endSec: number;
  params: GaitParams;
  /** Stride length in rig units, as planned for this stage. */
  strideLen: number;
  /**
   * Seconds per full stride. Comes from the plan, which may run a slower
   * cadence than `params.cycleSec` to fit a short stage.
   */
  cycleSec: number;
  legLen: number;
  hipHeight: number;
  stanceHalf: number;
  hipHalf: number;
  /**
   * Where in the stride the legs start, in cycles. Shifts the limb rhythm
   * without moving the body's track, so two characters on one stage never step
   * in lockstep.
   */
  phaseOffset?: number;
}

/** Speed fraction: C2 ramp up from 0, C2 ramp down to 0 at `endSec`. */
export function rampSpeed(
  t: number,
  rampUpSec: number,
  rampDownSec: number,
  endSec: number,
): number {
  const up =
    rampUpSec > 0 ? smootherstep(t / rampUpSec) : t > 0 ? 1 : 0;
  const down =
    rampDownSec > 0
      ? smootherstep((t - (endSec - rampDownSec)) / rampDownSec)
      : t >= endSec
        ? 1
        : 0;
  return up - down;
}

/** Exact antiderivative of `rampSpeed`; phase advance in seconds of travel. */
export function rampIntegral(
  t: number,
  rampUpSec: number,
  rampDownSec: number,
  endSec: number,
): number {
  const up =
    rampUpSec > 0 ? rampUpSec * smootherstepIntegral(t / rampUpSec) : 0;
  const down =
    rampDownSec > 0
      ? rampDownSec * smootherstepIntegral((t - (endSec - rampDownSec)) / rampDownSec)
      : Math.max(0, t - endSec);
  return up + Math.max(0, t - rampUpSec) - down;
}

/**
 * X of a foot planted on stride index `k`. `latticeShift` places the lattice
 * under this character's body track: it carries the slot offset, which foot is
 * which, and the re-anchoring of the phase offset.
 */
function plantX(
  k: number,
  latticeShift: number,
  strideLen: number,
  beta: number,
  plantBias: number,
): number {
  // The constant term puts the body directly over the foot at mid-stance.
  const base = strideLen * beta * (0.5 - plantBias);
  return base + strideLen * (k + beta * plantBias) + latticeShift;
}

function evalFoot(
  q: number,
  latticeShift: number,
  strideLen: number,
  beta: number,
  plantBias: number,
  lift: number,
): GaitFoot {
  const k = Math.floor(q);
  const u = q - k;

  if (u <= beta) {
    return {
      x: plantX(k, latticeShift, strideLen, beta, plantBias),
      y: 0,
      pitch: 0,
      planted: true,
    };
  }

  const w = (u - beta) / (1 - beta);
  const from = plantX(k, latticeShift, strideLen, beta, plantBias);
  return {
    x: from + strideLen * smootherstep(w),
    y: lift * bumpC2(w),
    pitch: -0.55 * bumpC1(w),
    planted: false,
  };
}

export function evalGait(input: GaitEvalInput): GaitState {
  const { params, strideLen, legLen, hipHeight, stanceHalf, hipHalf } = input;
  const { dutyBeta: beta, plantBias } = params;
  const cycleSec = input.cycleSec;

  const speedFrac = rampSpeed(
    input.timeSec,
    input.rampUpSec,
    input.rampDownSec,
    input.endSec,
  );
  const travelled = rampIntegral(
    input.timeSec,
    input.rampUpSec,
    input.rampDownSec,
    input.endSec,
  );
  const cycles = travelled / cycleSec;
  const offset = input.phaseOffset ?? 0;
  const phase = cycles + offset;
  const velocity = (strideLen / cycleSec) * speedFrac;

  // The travel budget was spent on the unshifted clock, so put the stride
  // lattice back under it. Only the rhythm, not the track, belongs to the slot.
  const latticeShift = -strideLen * offset;

  // A stride clamped to the travel budget lifts the foot proportionally less,
  // so a short step never turns into marching on the spot.
  const liftScale = Math.min(
    1,
    Math.max(MIN_LIFT_SCALE, strideLen / (params.strideLegLens * legLen)),
  );
  const lift = params.liftLegLens * legLen * liftScale;
  const footL = evalFoot(
    phase - PHASE_OFFSET_L,
    latticeShift + strideLen * PHASE_OFFSET_L,
    strideLen,
    beta,
    plantBias,
    lift,
  );
  const footR = evalFoot(
    phase - PHASE_OFFSET_R,
    latticeShift + strideLen * PHASE_OFFSET_R,
    strideLen,
    beta,
    plantBias,
    lift,
  );

  const bob = params.bobLegLens * legLen * params.bobSign;
  const rootXBare = strideLen * cycles;
  const swayX =
    -params.swayStanceHalfs * stanceHalf * Math.cos(2 * Math.PI * (phase - beta / 2));
  const rootX = rootXBare + swayX;

  // Derive the standing height from the stride instead of pinning it to a
  // constant. The pelvis has to clear two reach limits per cycle: the tall
  // mid-stance with the foot under the body, and the low moment when a foot is
  // at full stretch just after liftoff. A budget-clamped short stride therefore
  // stands upright with a near-straight stance leg, and only a long stride
  // drops into the crouch its geometry demands.
  const reach = STAND_REACH * legLen;
  const stanceDx =
    (strideLen * beta) / 2 +
    hipHalf +
    strideLen * (1 - beta) * SWING_LEAD;
  const midDx = hipHalf + params.swayStanceHalfs * stanceHalf;
  const capTouch = Math.sqrt(Math.max(0, reach * reach - stanceDx * stanceDx));
  const capMid = Math.min(
    hipHeight,
    Math.sqrt(Math.max(0, reach * reach - midDx * midDx)),
  );
  const amp = params.bobLegLens * legLen;
  const touchCos = Math.cos(2 * Math.PI * beta);
  const baseRootY = Math.min(
    capMid - amp * params.bobSign,
    capTouch - amp * params.bobSign * touchCos,
  );

  const bobY = baseRootY + bob * Math.cos(4 * Math.PI * (phase - beta / 2));

  // Drop the pelvis smoothly rather than let a leg hyperextend, which would
  // pull the ankle off its plant and reintroduce slide.
  const reachLimit = REACH_SAFETY * legLen;
  const limitFor = (foot: GaitFoot, hipX: number): number => {
    const dx = foot.x - hipX;
    const vertical = Math.sqrt(Math.max(0, reachLimit * reachLimit - dx * dx));
    return foot.y + vertical;
  };
  const hipX = rootX;
  const reachCap = Math.min(
    limitFor(footL, hipX - hipHalf),
    limitFor(footR, hipX + hipHalf),
  );
  const rootY = softMin(bobY, reachCap, 0.25);

  const swing = params.armSwing * Math.cos(2 * Math.PI * phase);
  const flex = params.elbowSwing * 0.5 * Math.cos(2 * Math.PI * phase);

  return {
    phase,
    speedFrac,
    velocity,
    rootX,
    rootY,
    bobY,
    swayX,
    leanRad: params.leanRad * speedFrac,
    footL,
    footR,
    armSwingL: swing,
    armSwingR: -swing,
    // The elbow closes as the arm comes forward and opens as it goes back,
    // which is what separates a run from a punch.
    elbowL: params.elbowSwing * 0.5 + flex,
    elbowR: params.elbowSwing * 0.5 - flex,
  };
}

/**
 * Stride and cadence that keep the whole ramp inside `budget` rig units.
 *
 * A stage too small for the natural speed loses it the way a real gait does:
 * evenly between stride length and cadence, so the product of the two scales
 * is one. Push the cadence down alone and the walk turns into slow motion;
 * shorten the stride alone and it turns into a shuffle. Each gait sets how far
 * its cadence may drop before the stride absorbs everything left.
 */
export function planGait(
  params: GaitParams,
  legLen: number,
  budget: number,
  rampUpSec: number,
  rampDownSec: number,
  endSec: number,
): { strideLen: number; cycleSec: number } {
  const nominalStride = params.strideLegLens * legLen;
  const travelSec = rampIntegral(endSec, rampUpSec, rampDownSec, endSec);
  if (travelSec <= 1e-6) {
    return { strideLen: nominalStride, cycleSec: params.cycleSec };
  }

  const nominalVelocity = nominalStride / params.cycleSec;
  const maxVelocity = budget / travelSec;
  if (maxVelocity >= nominalVelocity) {
    return { strideLen: nominalStride, cycleSec: params.cycleSec };
  }

  const cycleSec =
    params.cycleSec *
    Math.min(
      params.maxCycleScale,
      Math.sqrt(nominalVelocity / maxVelocity),
    );
  return {
    strideLen: Math.min(nominalStride, maxVelocity * cycleSec),
    cycleSec,
  };
}
