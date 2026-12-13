import type { RigProportions, SolvedPose } from './skeleton';

/**
 * Numeric gates for the character motion layer. Every function here measures a
 * finished sweep of poses so a regression shows up as a number in a test failure
 * rather than as something a reviewer has to notice by eye.
 */

const JOINT_KEYS = [
  'pelvis',
  'chest',
  'neck',
  'head',
  'shoulderL',
  'shoulderR',
  'elbowL',
  'elbowR',
  'handL',
  'handR',
  'hipL',
  'hipR',
  'kneeL',
  'kneeR',
  'ankleL',
  'ankleR',
  'toeL',
  'toeR',
] as const;

type JointKey = (typeof JOINT_KEYS)[number];

/** Bones the solver must never stretch, as pairs and their rest lengths. */
const BONES: Array<[JointKey, JointKey, keyof RigProportions]> = [
  ['pelvis', 'neck', 'spineLen'],
  ['neck', 'head', 'neckLen'],
  ['shoulderL', 'elbowL', 'upperArm'],
  ['elbowL', 'handL', 'lowerArm'],
  ['shoulderR', 'elbowR', 'upperArm'],
  ['elbowR', 'handR', 'lowerArm'],
  ['hipL', 'kneeL', 'upperLeg'],
  ['kneeL', 'ankleL', 'lowerLeg'],
  ['hipR', 'kneeR', 'upperLeg'],
  ['kneeR', 'ankleR', 'lowerLeg'],
  ['ankleL', 'toeL', 'footLen'],
  ['ankleR', 'toeR', 'footLen'],
];

export function sampleEvery<T>(
  read: (timeSec: number) => T,
  fromSec: number,
  toSec: number,
  dtSec: number,
): T[] {
  const steps = Math.max(1, Math.round((toSec - fromSec) / dtSec));
  const out: T[] = [];
  for (let i = 0; i <= steps; i += 1) {
    out.push(read(fromSec + i * dtSec));
  }
  return out;
}

/** Largest distance any single joint travels between two consecutive samples. */
export function maxJointStep(poses: SolvedPose[]): number {
  let worst = 0;
  for (let i = 1; i < poses.length; i += 1) {
    for (const key of JOINT_KEYS) {
      const a = poses[i - 1][key];
      const b = poses[i][key];
      worst = Math.max(worst, Math.hypot(b.x - a.x, b.y - a.y));
    }
  }
  return worst;
}

/**
 * How far a foot with `planted` set slides along the floor between frames. Zero is
 * the whole point of world-space foot planting: a step that grips should never
 * creep, or the figure reads as ice-skating.
 */
export function maxPlantedFootSlide(poses: SolvedPose[]): number {
  let worst = 0;
  for (let i = 1; i < poses.length; i += 1) {
    const prev = poses[i - 1];
    const next = poses[i];
    if (prev.plantedL && next.plantedL) {
      worst = Math.max(worst, Math.abs(next.ankleL.x - prev.ankleL.x));
    }
    if (prev.plantedR && next.plantedR) {
      worst = Math.max(worst, Math.abs(next.ankleR.x - prev.ankleR.x));
    }
  }
  return worst;
}

/** Worst |solved length - rest length| across every bone and every frame. */
export function maxBoneLengthError(
  poses: SolvedPose[],
  rig: RigProportions,
): number {
  let worst = 0;
  for (const pose of poses) {
    for (const [fromKey, toKey, lenKey] of BONES) {
      const a = pose[fromKey];
      const b = pose[toKey];
      const rest = rig[lenKey] as number;
      worst = Math.max(worst, Math.abs(Math.hypot(b.x - a.x, b.y - a.y) - rest));
    }
  }
  return worst;
}

/**
 * Times a knee crosses from the facing side of its hip to the other. A bend that
 * flips mid-stride inverts the leg and looks like a broken hinge.
 */
export function countKneeBendFlips(
  poses: SolvedPose[],
  facingDir: 1 | -1,
): number {
  const side = (pose: SolvedPose): number =>
    facingDir * (pose.kneeL.x - pose.hipL.x) +
    facingDir * (pose.kneeR.x - pose.hipR.x);

  let flips = 0;
  let prevSign = 0;
  for (const pose of poses) {
    const value = side(pose);
    // Both knees straight is the crossing point, not a flip; hold the last side.
    if (Math.abs(value) < 1e-6) {
      continue;
    }
    const sign = value > 0 ? 1 : -1;
    if (prevSign !== 0 && sign !== prevSign) {
      flips += 1;
    }
    prevSign = sign;
  }
  return flips;
}

/** Worst magnitude of the second difference of any joint, in rig units per s^2. */
export function maxJointAcceleration(
  poses: SolvedPose[],
  dtSec: number,
): number {
  const invSq = 1 / (dtSec * dtSec);
  let worst = 0;
  for (let i = 1; i < poses.length - 1; i += 1) {
    for (const key of JOINT_KEYS) {
      const a = poses[i - 1][key];
      const b = poses[i][key];
      const c = poses[i + 1][key];
      const ax = (c.x - 2 * b.x + a.x) * invSq;
      const ay = (c.y - 2 * b.y + a.y) * invSq;
      worst = Math.max(worst, Math.hypot(ax, ay));
    }
  }
  return worst;
}

/** Times the pelvis reverses its vertical travel, ignoring numeric stillness. */
export function countPelvisHeightReversals(
  poses: SolvedPose[],
  epsilon = 1e-7,
): number {
  let reversals = 0;
  let prevSign = 0;
  for (let i = 1; i < poses.length; i += 1) {
    const delta = poses[i].pelvis.y - poses[i - 1].pelvis.y;
    if (Math.abs(delta) < epsilon) {
      continue;
    }
    const sign = delta > 0 ? 1 : -1;
    if (prevSign !== 0 && sign !== prevSign) {
      reversals += 1;
    }
    prevSign = sign;
  }
  return reversals;
}

/**
 * Peak divided by root-mean-square of the pelvis's vertical acceleration. A gait
 * that lifts the body with muscle has a crest near 1.4; one that teleports it
 * upward spikes far above that.
 */
export function pelvisAccelerationCrest(
  poses: SolvedPose[],
  dtSec: number,
): number {
  const invSq = 1 / (dtSec * dtSec);
  const values: number[] = [];
  for (let i = 1; i < poses.length - 1; i += 1) {
    values.push((poses[i + 1].pelvis.y - 2 * poses[i].pelvis.y + poses[i - 1].pelvis.y) * invSq);
  }
  if (values.length === 0) {
    return 0;
  }
  const rms = Math.sqrt(values.reduce((sum, v) => sum + v * v, 0) / values.length);
  if (rms < 1e-9) {
    return 0;
  }
  return Math.max(...values.map((v) => Math.abs(v))) / rms;
}

/**
 * Worst per-frame change of any numeric channel of a face or mouth sample. Lips
 * and brows are continuous signals; a jump here is a viseme or a blink snapping
 * rather than moving.
 */
export function maxChannelStep(
  samples: Array<Record<string, number>>,
  channels: readonly string[],
): number {
  let worst = 0;
  for (let i = 1; i < samples.length; i += 1) {
    for (const channel of channels) {
      const a = samples[i - 1][channel];
      const b = samples[i][channel];
      if (a === undefined || b === undefined) {
        continue;
      }
      worst = Math.max(worst, Math.abs(b - a));
    }
  }
  return worst;
}
