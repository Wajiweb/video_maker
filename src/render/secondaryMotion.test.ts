import { describe, expect, it } from 'vitest';
import { smootherstep } from './easing';
import {
  evalLinkLag,
  evalSecondaryMotion,
  LAG_CAPE,
  LAG_CAPE_TIP,
  sampleAcceleration,
  sampleVelocity,
} from './secondaryMotion';

/** A single step forward: the body covers one rig unit between 0.4 s and 0.6 s. */
const STEP = (t: number) => smootherstep((t - 0.4) / 0.2);

const VELOCITY_REF = 6;
const ACCEL_REF = 60;

function peakTime(valueAt: (t: number) => number): number {
  let best = -Infinity;
  let bestT = 0;
  for (let t = 0; t <= 1.6; t += 1 / 240) {
    const value = valueAt(t);
    if (value > best) {
      best = value;
      bestT = t;
    }
  }
  return bestT;
}

function secondaryAt(t: number) {
  return evalSecondaryMotion({
    timeSec: t,
    bodyX: STEP,
    velocityRef: VELOCITY_REF,
    accelRef: ACCEL_REF,
  });
}

describe('sampleVelocity / sampleAcceleration', () => {
  it('matches the analytic derivative of a quadratic track', () => {
    const pos = (t: number) => 3 * t * t - 2 * t + 5;
    expect(sampleVelocity(pos, 1.3)).toBeCloseTo(2 * 3 * 1.3 - 2, 6);
    expect(sampleAcceleration(pos, 1.3)).toBeCloseTo(6, 4);
  });

  it('is zero for a still body', () => {
    const flat = () => 12;
    expect(sampleVelocity(flat, 0.7)).toBe(0);
    expect(sampleAcceleration(flat, 0.7)).toBe(0);
  });
});

describe('evalLinkLag', () => {
  it('leans a link backward while the body moves forward', () => {
    expect(evalLinkLag(LAG_CAPE, STEP, 0.5, VELOCITY_REF, ACCEL_REF)).toBeGreaterThan(0);
  });

  it('settles back to rest once the body stops', () => {
    const late = evalLinkLag(LAG_CAPE, STEP, 1.5, VELOCITY_REF, ACCEL_REF);
    expect(Math.abs(late)).toBeLessThan(0.01);
  });

  it('carries past the shoulder when the body brakes', () => {
    // Deceleration runs 0.5..0.6, so just after it the hem is still swinging
    // forward through the resting angle instead of snapping to it.
    const during = evalLinkLag(LAG_CAPE, STEP, 0.45, VELOCITY_REF, ACCEL_REF);
    const after = evalLinkLag(LAG_CAPE, STEP, 0.66, VELOCITY_REF, ACCEL_REF);
    expect(after).toBeLessThan(during);
  });
});

describe('evalSecondaryMotion', () => {
  it('lags each link of the chain by its own delay', () => {
    const capePeak = peakTime((t) => evalLinkLag(LAG_CAPE, STEP, t, VELOCITY_REF, ACCEL_REF));
    const tipPeak = peakTime(
      (t) => evalLinkLag(LAG_CAPE_TIP, STEP, t, VELOCITY_REF, ACCEL_REF),
    );
    // Authored 0.10 s and 0.19 s, so the hem answers about 0.09 s later.
    expect(tipPeak - capePeak).toBeGreaterThan(0.05);
    expect(tipPeak - capePeak).toBeLessThan(0.13);
  });

  it('keeps the head steadier than anything hanging from it', () => {
    const swing = (rad: (s: ReturnType<typeof secondaryAt>) => number) => {
      let worst = 0;
      for (let t = 0; t <= 1.2; t += 1 / 120) worst = Math.max(worst, Math.abs(rad(secondaryAt(t))));
      return worst;
    };
    expect(swing((s) => s.headRad)).toBeLessThan(swing((s) => s.capeTipRad));
    expect(swing((s) => s.tieRad)).toBeLessThan(swing((s) => s.capeTipRad));
  });

  it('is silent for a body that never moves', () => {
    const still = evalSecondaryMotion({
      timeSec: 2.4,
      bodyX: () => 40,
      velocityRef: VELOCITY_REF,
      accelRef: ACCEL_REF,
    });
    expect(still).toEqual({
      headRad: 0,
      hairRad: 0,
      itemRad: 0,
      tieRad: 0,
      capeRad: 0,
      capeTipRad: 0,
    });
  });

  it('answers a beat pulse even with the feet nailed down', () => {
    const pulse = (t: number) => smootherstep((t - 1) / 0.12) * Math.exp(-Math.max(0, t - 1) * 9);
    const idle = evalSecondaryMotion({
      timeSec: 1.3,
      bodyX: () => 40,
      velocityRef: VELOCITY_REF,
      accelRef: ACCEL_REF,
    });
    const punched = evalSecondaryMotion({
      timeSec: 1.3,
      bodyX: () => 40,
      pulse,
      pulseTravel: 6,
      velocityRef: VELOCITY_REF,
      accelRef: ACCEL_REF,
    });
    expect(idle.capeTipRad).toBe(0);
    expect(Math.abs(punched.capeTipRad)).toBeGreaterThan(0.02);
  });

  it('has no kink: halving the sample step halves the frame delta', () => {
    // A jump keeps its size when the clock is refined; a smooth curve shrinks
    // with it. Comparing the two is a scale-free way to fail a discontinuity.
    const worstStep = (dt: number) => {
      let previous = secondaryAt(0);
      let worst = 0;
      for (let t = dt; t <= 1.2; t += dt) {
        const current = secondaryAt(t);
        for (const key of Object.keys(current) as Array<keyof typeof current>) {
          worst = Math.max(worst, Math.abs(current[key] - previous[key]));
        }
        previous = current;
      }
      return worst;
    };
    expect(worstStep(1 / 480)).toBeLessThan(worstStep(1 / 120) * 0.6);
  });

  it('is a closed-form function of time', () => {
    const times = [0.2, 0.5, 0.55, 0.9, 1.4];
    const forward = times.map(secondaryAt);
    const reverse = times.slice().reverse().map(secondaryAt).reverse();
    expect(reverse).toEqual(forward);
  });
});
