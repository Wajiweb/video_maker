import { describe, expect, it } from 'vitest';
import { CHARACTER_ACTIONS } from '../types/script';
import { WALK_GAIT } from './gait';
import { evalCharacterPose, type MotionPlanInput } from './motionPlan';
import { NEUTRAL_POSE } from './poseLibrary';
import { solvePose, STICK_RIG, type SolvedPose, type Vec2 } from './skeleton';

const RIG = STICK_RIG;
const LEG_LEN = RIG.upperLeg + RIG.lowerLeg;

const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);

function planInput(
  action: (typeof CHARACTER_ACTIONS)[number],
  localTimeSec: number,
  overrides: Partial<MotionPlanInput> = {},
): MotionPlanInput {
  return {
    action,
    timeSec: localTimeSec,
    localTimeSec,
    sceneDurationSec: 4,
    cycle: localTimeSec,
    isSpeaking: false,
    facingDir: 1,
    rig: RIG,
    overlay: {
      liftPx: 0,
      leanRad: 0,
      squash: { scaleX: 1, scaleY: 1 },
      tumbleRad: 0,
    },
    floats: false,
    unit: 1,
    stageCenterX: 0,
    travelBudget: 600,
    ...overrides,
  };
}

function assertBones(pose: SolvedPose): void {
  expect(dist(pose.pelvis, pose.neck)).toBeCloseTo(RIG.spineLen, 9);
  expect(dist(pose.neck, pose.head)).toBeCloseTo(RIG.neckLen, 9);
  expect(dist(pose.shoulderL, pose.shoulderR)).toBeCloseTo(2 * RIG.shoulderHalf, 9);
  expect(dist(pose.hipL, pose.hipR)).toBeCloseTo(2 * RIG.hipHalf, 9);
  expect(dist(pose.shoulderL, pose.elbowL)).toBeCloseTo(RIG.upperArm, 9);
  expect(dist(pose.elbowL, pose.handL)).toBeCloseTo(RIG.lowerArm, 9);
  expect(dist(pose.shoulderR, pose.elbowR)).toBeCloseTo(RIG.upperArm, 9);
  expect(dist(pose.elbowR, pose.handR)).toBeCloseTo(RIG.lowerArm, 9);
  expect(dist(pose.hipL, pose.kneeL)).toBeCloseTo(RIG.upperLeg, 9);
  expect(dist(pose.kneeL, pose.ankleL)).toBeCloseTo(RIG.lowerLeg, 9);
  expect(dist(pose.hipR, pose.kneeR)).toBeCloseTo(RIG.upperLeg, 9);
  expect(dist(pose.kneeR, pose.ankleR)).toBeCloseTo(RIG.lowerLeg, 9);
  expect(dist(pose.ankleL, pose.toeL)).toBeCloseTo(RIG.footLen, 9);
  expect(dist(pose.ankleR, pose.toeR)).toBeCloseTo(RIG.footLen, 9);
}

const JOINTS: Array<keyof SolvedPose> = [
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
  'kneeL',
  'kneeR',
  'ankleL',
  'ankleR',
];

describe('solvePose', () => {
  it('keeps every bone at its exact length', () => {
    for (const action of CHARACTER_ACTIONS) {
      for (let t = 0; t <= 4; t += 0.05) {
        assertBones(evalCharacterPose(planInput(action, t)));
      }
    }
  });

  it('bends both knees toward the facing direction', () => {
    const right = solvePose(NEUTRAL_POSE, RIG, { facingDir: 1, anchorX: 0 });
    expect(right.kneeL.x).toBeGreaterThan(right.hipL.x);
    expect(right.kneeR.x).toBeGreaterThan(right.hipR.x);

    const left = solvePose(NEUTRAL_POSE, RIG, { facingDir: -1, anchorX: 0 });
    expect(left.kneeL.x).toBeLessThan(left.hipL.x);
    expect(left.kneeR.x).toBeLessThan(left.hipR.x);
  });

  it('is a pure function of its inputs', () => {
    for (const action of CHARACTER_ACTIONS) {
      const a = evalCharacterPose(planInput(action, 1.37));
      const b = evalCharacterPose(planInput(action, 1.37));
      expect(a).toEqual(b);
    }
  });

  it('never lets a leg or arm exceed its reach', () => {
    for (const action of CHARACTER_ACTIONS) {
      for (let t = 0; t <= 4; t += 0.05) {
        const pose = evalCharacterPose(planInput(action, t));
        expect(dist(pose.hipL, pose.ankleL)).toBeLessThanOrEqual(LEG_LEN);
        expect(dist(pose.hipR, pose.ankleR)).toBeLessThanOrEqual(LEG_LEN);
        expect(dist(pose.shoulderL, pose.handL)).toBeLessThanOrEqual(
          RIG.upperArm + RIG.lowerArm,
        );
        expect(dist(pose.shoulderR, pose.handR)).toBeLessThanOrEqual(
          RIG.upperArm + RIG.lowerArm,
        );
      }
    }
  });

  it('keeps a planted foot on the ground', () => {
    for (const action of CHARACTER_ACTIONS) {
      for (let t = 0; t <= 4; t += 0.05) {
        const pose = evalCharacterPose(planInput(action, t));
        if (pose.plantedL) expect(pose.ankleL.y).toBeCloseTo(0, 9);
        if (pose.plantedR) expect(pose.ankleR.y).toBeCloseTo(0, 9);
      }
    }
  });

  it(
    'moves every joint continuously, with no pops across a scene',
    () => {
      const dt = 1 / 240;
      for (const action of CHARACTER_ACTIONS) {
        let prev = evalCharacterPose(planInput(action, 0));
        for (let i = 1; i <= 4 * 240; i += 1) {
          const next = evalCharacterPose(planInput(action, i * dt));
          for (const joint of JOINTS) {
            const a = prev[joint] as Vec2;
            const b = next[joint] as Vec2;
            const step = Math.hypot(a.x - b.x, a.y - b.y);
            // A teleport would be tens of rig units in one 1/240 s sample.
            expect(
              step,
              `${action} ${joint} at t=${(i * dt).toFixed(3)}`,
            ).toBeLessThan(6);
          }
          prev = next;
        }
      }
    },
    30000,
  );

  it('keeps a walking foot planted in world space through the solver', () => {
    const dt = 1 / 240;
    let prev = evalCharacterPose(planInput('walk', 0));
    for (let i = 1; i <= 4 * 240; i += 1) {
      const next = evalCharacterPose(planInput('walk', i * dt));
      if (prev.plantedL && next.plantedL) {
        expect(next.ankleL.x).toBeCloseTo(prev.ankleL.x, 9);
      }
      if (prev.plantedR && next.plantedR) {
        expect(next.ankleR.x).toBeCloseTo(prev.ankleR.x, 9);
      }
      prev = next;
    }
  });

  it('centres a walk on the stage and stays inside the travel budget', () => {
    const budget = 240;
    const swayAmp = WALK_GAIT.swayStanceHalfs * RIG.stanceHalf;
    const first = evalCharacterPose(planInput('walk', 0, { travelBudget: budget }));
    const last = evalCharacterPose(planInput('walk', 4, { travelBudget: budget }));
    // The pelvis carries the gait sway on top of the linear track, so each end
    // sits within one sway amplitude of its budget edge.
    expect(Math.abs(first.pelvis.x + budget / 2)).toBeLessThanOrEqual(swayAmp + 1e-6);
    expect(Math.abs(last.pelvis.x - budget / 2)).toBeLessThanOrEqual(swayAmp + 1e-6);
  });

  it('mirrors a leftward walk without changing the gait', () => {
    const right = evalCharacterPose(planInput('walk', 1.2));
    const left = evalCharacterPose(planInput('walk', 1.2, { facingDir: -1 }));
    expect(left.pelvis.x).toBeCloseTo(-right.pelvis.x, 9);
    expect(left.pelvis.y).toBeCloseTo(right.pelvis.y, 9);
    expect(left.ankleL.x).toBeCloseTo(-right.ankleL.x, 9);
    expect(left.ankleR.x).toBeCloseTo(-right.ankleR.x, 9);
  });
});
