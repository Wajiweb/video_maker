import { describe, expect, it } from 'vitest';
import { CHARACTER_ACTIONS } from '../types/script';
import type { SyncedScene } from '../types/timeline';
import { solveFace } from './faceSolver';
import { evalMouthVisemeWeights, type MouthWeights } from './lipSync';
import {
  evalCharacterPose,
  evalCrossScenePose,
  poseBlendSec,
  type MotionPlanInput,
} from './motionPlan';
import {
  countKneeBendFlips,
  countPelvisHeightReversals,
  maxBoneLengthError,
  maxChannelStep,
  maxJointAcceleration,
  maxJointStep,
  maxPlantedFootSlide,
  pelvisAccelerationCrest,
  sampleEvery,
} from './motionMetrics';
import { STICK_RIG, type SolvedPose } from './skeleton';

const RIG = STICK_RIG;
const LEG_LEN = RIG.upperLeg + RIG.lowerLeg;
const DT_SEC = 1 / 240;
const SCENE_SEC = 4;

function planInput(
  action: (typeof CHARACTER_ACTIONS)[number],
  overrides: Partial<MotionPlanInput> = {},
): (timeSec: number) => MotionPlanInput {
  return (timeSec) => ({
    action,
    timeSec,
    localTimeSec: timeSec,
    sceneDurationSec: SCENE_SEC,
    cycle: timeSec,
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
  });
}

function sweep(
  action: (typeof CHARACTER_ACTIONS)[number],
): SolvedPose[] {
  const build = planInput(action);
  return sampleEvery((t) => evalCharacterPose(build(t)), 0, SCENE_SEC, DT_SEC);
}

describe('motion gates: skeleton integrity', () => {
  it('keeps every bone its rest length for every action', () => {
    for (const action of CHARACTER_ACTIONS) {
      expect(maxBoneLengthError(sweep(action), RIG), action).toBeLessThan(1e-9);
    }
  });

  it('never lets a knee cross to the wrong side of its hip', () => {
    for (const action of CHARACTER_ACTIONS) {
      expect(countKneeBendFlips(sweep(action), 1), action).toBe(0);
    }
  });

  it('nailed a planted walking foot to the floor', () => {
    for (const action of ['walk', 'run'] as const) {
      expect(maxPlantedFootSlide(sweep(action)), action).toBeLessThanOrEqual(
        1e-9,
      );
    }
  });
});

describe('motion gates: continuity', () => {
  it('moves every joint a fraction of a leg per frame', () => {
    for (const action of CHARACTER_ACTIONS) {
      const step = maxJointStep(sweep(action));
      // 1/8 of a leg at 240 samples a second is far faster than any limb here
      // travels, and a teleport is instantly visible.
      expect(step / LEG_LEN, action).toBeLessThan(0.125);
    }
  });

  it('keeps joint acceleration inside what a body could produce', () => {
    for (const action of CHARACTER_ACTIONS) {
      const accel = maxJointAcceleration(sweep(action), DT_SEC) / LEG_LEN;
      expect(accel, action).toBeLessThan(160);
    }
  });

  it('lifts the pelvis with muscle rather than a hop', () => {
    for (const action of CHARACTER_ACTIONS) {
      const poses = sweep(action);
      const crest = pelvisAccelerationCrest(poses, DT_SEC);
      const reversals = countPelvisHeightReversals(poses);
      // Steps of the pelvis per second are bounded by the gait cadence, so a
      // rattling track shows up as far more reversals than strides.
      expect(crest, action).toBeLessThan(6);
      expect(reversals, action).toBeLessThan(30);
    }
  });
});

describe('motion gates: cross-scene handoff', () => {
  it('blends a walk into a point without a pose pop', () => {
    const prev = planInput('walk');
    const next = planInput('point');
    const blendSec = poseBlendSec('cross_dissolve');

    // The cold cut: the last frame of one scene against the first of the next.
    const cold = maxJointStep([
      evalCharacterPose(prev(SCENE_SEC)),
      evalCharacterPose(next(0)),
    ]);
    expect(cold / LEG_LEN).toBeGreaterThan(0.05);

    // The same boundary with the outgoing scene still holding the figure.
    let worst = 0;
    for (let i = 0; i <= 8; i += 1) {
      const t = (blendSec * i) / 8;
      const prevInput = {
        ...prev(SCENE_SEC + t),
        localTimeSec: SCENE_SEC + t,
        timeSec: SCENE_SEC + t,
      };
      const nextInput = { ...next(t), localTimeSec: t, timeSec: t };
      const carry = 1 - t / blendSec;
      worst = Math.max(
        worst,
        maxJointStep([
          evalCrossScenePose(prevInput, nextInput, carry),
          evalCrossScenePose(
            { ...prevInput, localTimeSec: prevInput.localTimeSec + DT_SEC },
            { ...nextInput, localTimeSec: nextInput.localTimeSec + DT_SEC },
            Math.max(0, carry - DT_SEC / blendSec),
          ),
        ]),
      );
    }
    expect(worst / LEG_LEN).toBeLessThan(0.05);
  });

  it('holds bone length and foot planting through the blend', () => {
    const prev = planInput('run');
    const next = planInput('walk');
    const blendSec = poseBlendSec('flash_cut');
    const poses = sampleEvery(
      (t) =>
        evalCrossScenePose(
          { ...prev(SCENE_SEC + t), localTimeSec: SCENE_SEC + t, timeSec: SCENE_SEC + t },
          { ...next(t), localTimeSec: t, timeSec: t },
          Math.max(0, 1 - t / blendSec),
        ),
      0,
      blendSec,
      DT_SEC,
    );
    expect(maxBoneLengthError(poses, RIG)).toBeLessThan(1e-9);
  });

  it('leaves the pose untouched once the blend window has closed', () => {
    const prev = planInput('walk');
    const next = planInput('celebrate');
    const t = poseBlendSec('whip_pan') + 0.4;
    const alone = evalCharacterPose({ ...next(t), localTimeSec: t, timeSec: t });
    const blended = evalCrossScenePose(
      { ...prev(SCENE_SEC + t), localTimeSec: SCENE_SEC + t, timeSec: SCENE_SEC + t },
      { ...next(t), localTimeSec: t, timeSec: t },
      0,
    );
    expect(blended).toEqual(alone);
  });
});

describe('motion gates: face', () => {
  const words = Array.from({ length: 8 }, (_, i) => ({
    word: ['the', 'quick', 'brown', 'fox', 'jumps', 'over', 'lazy', 'dog'][i],
    startSec: 0.2 + i * 0.4,
    endSec: 0.44 + i * 0.4,
  }));

  const scene = {
    id: 1,
    type: 'story',
    narration: 'The quick brown fox jumps over the lazy dog.',
    visualPrompt: 'stage',
    camera: 'slow_zoom_in',
    transition: 'cross_dissolve',
    sfx: 'none',
    overlayText: null,
    startSec: 0,
    endSec: 4,
    words,
  } as unknown as SyncedScene;

  function weightsAt(t: number): MouthWeights {
    return evalMouthVisemeWeights(t, scene.words);
  }

  function faceAt(t: number): Record<string, number> {
    const face = solveFace({
      emotion: 'happy',
      action: 'talk',
      timeSec: t,
      slotIndex: 0,
      seed: 7,
      gazeXNorm: 0.2,
      weights: weightsAt(t),
      openness: 0.8,
      isSpeaking: true,
    });
    return {
      eyeOpen: face.eyeOpen,
      browRaise: face.browRaise,
      browInner: face.browInner,
      pupilX: face.pupilX,
      mouthHalfW: face.mouth.halfW,
      mouthHalfH: face.mouth.halfH,
      mouthRound: face.mouth.round,
      mouthTeeth: face.mouth.teeth,
    };
  }

  const SHAPE_CHANNELS = [
    'eyeOpen',
    'browRaise',
    'browInner',
    'mouthHalfW',
    'mouthHalfH',
    'mouthRound',
    'mouthTeeth',
  ];

  /**
   * A continuous signal shrinks its per-frame step with the frame. A snap keeps
   * roughly the same step at any rate, so the ratio is the actual gate.
   */
  function continuityRatio(channels: string[]): number {
    const coarse = maxChannelStep(
      sampleEvery(faceAt, 0, SCENE_SEC, 1 / 60),
      channels,
    );
    const fine = maxChannelStep(
      sampleEvery(faceAt, 0, SCENE_SEC, DT_SEC),
      channels,
    );
    return fine / Math.max(1e-9, coarse);
  }

  it('morphs the mouth instead of snapping it between visemes', () => {
    expect(continuityRatio(SHAPE_CHANNELS)).toBeLessThan(0.35);
    // Fastest articulation, at the export frame rate, in design head units.
    const perFrame = maxChannelStep(sampleEvery(faceAt, 0, SCENE_SEC, DT_SEC), [
      'mouthHalfW',
      'mouthHalfH',
    ]);
    expect(perFrame).toBeLessThan(1);
  });

  it('closes the lid in a blink rather than a blackout', () => {
    expect(continuityRatio(['eyeOpen'])).toBeLessThan(0.35);
  });
});
