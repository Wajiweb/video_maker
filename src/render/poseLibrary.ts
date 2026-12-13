import type { CharacterAction } from '../types/script';
import type { ArmSpec, ContactId, FootSpec, PoseSpec } from './skeleton';

/**
 * Static pose per action plus the action's own closed-form modulation. Every
 * value is a pure function of time, so a seek and a sequential export produce
 * identical pixels.
 */

const arm = (
  upper: number,
  elbow: number,
  reach = 0,
  contact: ContactId = 'none',
): ArmSpec => ({ upper, elbow, reach, contact });

const foot = (x: number, y = 0, pitch = 0): FootSpec => ({ x, y, pitch });

const NEUTRAL: PoseSpec = {
  rootX: 0,
  rootY: 1,
  spineBend: 0,
  headTilt: 0,
  shoulderLift: 0,
  armL: arm(0.24, 0.14),
  armR: arm(0.24, 0.14),
  footL: foot(-1),
  footR: foot(1),
  browL: 0,
  browR: 0,
  eyeOpen: 1,
  mouthSmile: 0,
};

/** `cycle` is the per-slot phase-shifted clock the existing animations use. */
export interface PoseEvalContext {
  /** Absolute scene time in seconds. */
  timeSec: number;
  /** Slot-shifted clock so two characters never move in lockstep. */
  cycle: number;
  isSpeaking: boolean;
}

function withBase(overrides: Partial<PoseSpec>): PoseSpec {
  return { ...NEUTRAL, ...overrides };
}

export function evalActionPose(
  action: CharacterAction,
  ctx: PoseEvalContext,
): PoseSpec {
  const { timeSec, cycle } = ctx;

  switch (action) {
    case 'talk': {
      // A speaker gestures from the elbow with the hand in front of the chest.
      // The same shape at a fraction of the travel reads as listening.
      const beat = ctx.isSpeaking ? 1 : 0.3;
      const wave = Math.sin(timeSec * 9) * 0.22 * beat;
      const lift = Math.sin(timeSec * 3.3) * 0.16 * beat;
      return withBase({
        spineBend: 0.03 * beat,
        armL: arm(0.3 + lift * 0.3, 0.2),
        armR: arm(0.82 + wave * 0.5, 1.3 - wave - lift),
        headTilt: Math.sin(cycle * 1.9) * 0.05 * (ctx.isSpeaking ? 1 : 0.4),
      });
    }

    case 'fight': {
      const bobFists = Math.sin(cycle * 9) * 0.05;
      return withBase({
        rootY: 0.958,
        spineBend: 0.12,
        footL: foot(-1.667),
        footR: foot(1.667),
        armL: arm(0.95, 2.7 + bobFists),
        armR: arm(0.95, 2.7 - bobFists),
      });
    }

    case 'punch': {
      const thrust = 0.35 + 0.65 * (0.5 - 0.5 * Math.cos(cycle * 7));
      return withBase({
        rootY: 0.958,
        spineBend: 0.12,
        footL: foot(-1.667),
        footR: foot(1.667),
        armL: arm(0.95, 2.6),
        armR: arm(0.9 + thrust * 0.55, 2.7 - thrust * 2.55),
      });
    }

    case 'kick': {
      const thrust = 0.45 + 0.55 * (0.5 - 0.5 * Math.cos(cycle * 3.4));
      return withBase({
        footL: foot(-0.778),
        // Foot height is in leg-lengths, so the knee raise stays proportional
        // if the rig grows.
        footR: foot(
          (44 + thrust * 44) / 18,
          0.43 + thrust * 0.25,
          -0.5 * thrust,
        ),
        armL: arm(1.05, 2.5),
        armR: arm(1.15, 2.4),
      });
    }

    case 'dodge':
      return withBase({
        rootY: 0.909,
        spineBend: -0.46,
        footL: foot(-1.889),
        footR: foot(1.667),
        armL: arm(1.65, 1.1),
        armR: arm(1.85, 1.25),
      });

    case 'dance': {
      const sway = Math.sin(cycle * 8);
      const bounce = Math.sin(cycle * 16);
      const groove = Math.sin(cycle * 9) * 0.55;
      return withBase({
        // Feet stay planted, so the pelvis has to stay inside leg reach: it
        // dips at the extremes of the sway and rises through the centre.
        rootY: 0.975 - sway * sway * 0.03 + bounce * 0.008,
        rootX: (sway * 9) / 18,
        footL: foot(-1.444),
        footR: foot(1.444),
        armL: arm(1.7 + groove, 0.5),
        armR: arm(1.7 - groove, 0.5),
      });
    }

    case 'celebrate': {
      const cheer = Math.sin(cycle * 10) * 0.16;
      const hop = 0.5 - 0.5 * Math.cos(cycle * 5);
      return withBase({
        rootY: 1 + hop * 0.12,
        // The feet tuck up with the jump so the legs never over-extend.
        footL: foot(-1 - Math.sin(cycle * 10) * 0.16, hop * 0.11),
        footR: foot(1 + Math.sin(cycle * 10) * 0.16, hop * 0.11),
        armL: arm(2.42 + cheer, 0.18),
        armR: arm(2.42 - cheer, 0.18),
        shoulderLift: 0.3,
      });
    }

    case 'shock':
      return withBase({
        armL: arm(2.3, 0.4),
        armR: arm(2.3, 0.4),
        shoulderLift: 0.35,
        headTilt: -0.06,
      });

    case 'cry': {
      const sob = Math.sin(cycle * 11) * 2;
      return withBase({
        spineBend: 0.05,
        headTilt: 0.14,
        armL: arm(0.9, 1.6, 1, 'cheek'),
        armR: arm(0.9, 1.6, 1, 'cheek'),
        shoulderLift: sob * 0.02,
      });
    }

    case 'hug':
      return withBase({
        spineBend: 0.05,
        armL: arm(1.38, 0.38),
        armR: arm(1.38, 0.42),
        headTilt: 0.08,
      });

    case 'think':
      return withBase({
        spineBend: 0.07,
        headTilt: 0.1 + Math.sin(cycle * 1.3) * 0.03,
        armL: arm(0.24, 0.16),
        armR: arm(0.8, 1.7, 1, 'chin'),
      });

    case 'point':
      return withBase({
        armL: arm(0.28, 0.18),
        armR: arm(1.45 + Math.sin(cycle * 5) * 0.05, 0.22),
        headTilt: 0.04,
      });

    case 'facepalm':
      return withBase({
        spineBend: 0.05,
        headTilt: 0.16,
        armL: arm(0.22, 0.16),
        armR: arm(0.8, 1.7, 1, 'forehead'),
      });

    case 'shrug': {
      const lift = 0.35 + Math.sin(cycle * 2.2) * 0.06;
      return withBase({
        shoulderLift: lift,
        headTilt: -0.08,
        armL: arm(1.55, 1.02),
        armR: arm(1.55, 1.02),
      });
    }

    case 'fall':
      return withBase({
        armL: arm(2.1, 0.5),
        armR: arm(2.3, 0.4),
        footL: foot(-1.2, 0.1),
        footR: foot(1.2, 0.18),
      });

    case 'walk':
    case 'run':
    case 'idle':
    default: {
      const sway = Math.sin(cycle * 2.6) * 0.06;
      return withBase({
        armL: arm(0.24 + sway, 0.14),
        armR: arm(0.24 - sway, 0.14),
        headTilt: Math.sin(cycle * 1.7) * 0.025,
      });
    }
  }
}

export { NEUTRAL as NEUTRAL_POSE };
