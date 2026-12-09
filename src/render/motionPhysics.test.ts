import { describe, expect, it } from 'vitest';
import {
  evalAnticipation,
  evalBallisticArc,
  evalFollowThrough,
  evalFootPlant,
  evalHitStop,
  evalMomentumLean,
  evalTumble,
} from './motionPhysics';

function sweep(fn: (t: number) => number, from: number, to: number, step = 0.005): number[] {
  const values: number[] = [];
  for (let t = from; t <= to; t += step) {
    values.push(fn(t));
  }
  return values;
}

function maxJump(values: number[]): number {
  let worst = 0;
  for (let i = 1; i < values.length; i += 1) {
    worst = Math.max(worst, Math.abs(values[i] - values[i - 1]));
  }
  return worst;
}

describe('evalBallisticArc', () => {
  it('starts and ends on the ground and peaks mid-flight', () => {
    expect(evalBallisticArc(0, 0.5, 40)).toEqual({ y: 0, vy: 0 });
    expect(evalBallisticArc(0.5, 0.5, 40)).toEqual({ y: 0, vy: 0 });
    expect(evalBallisticArc(0.25, 0.5, 40).y).toBeCloseTo(-40, 6);
  });

  it('is zero outside the flight and for invalid input', () => {
    expect(evalBallisticArc(-1, 0.5, 40).y).toBe(0);
    expect(evalBallisticArc(0.9, 0.5, 40).y).toBe(0);
    expect(evalBallisticArc(0.2, 0, 40).y).toBe(0);
    expect(evalBallisticArc(Number.NaN, 0.5, 40).y).toBe(0);
  });

  it('rises then falls continuously and deterministically', () => {
    const ys = sweep((t) => evalBallisticArc(t, 0.5, 40).y, 0, 0.5);
    expect(maxJump(ys)).toBeLessThan(2);
    expect(evalBallisticArc(0.1, 0.5, 40)).toEqual(evalBallisticArc(0.1, 0.5, 40));
  });
});

describe('evalHitStop', () => {
  it('pins the clock inside the freeze and skips the frozen span after it', () => {
    expect(evalHitStop(0.9, 1, 0.1)).toBe(0.9);
    expect(evalHitStop(1.04, 1, 0.1)).toBe(1);
    expect(evalHitStop(1.25, 1, 0.1)).toBeCloseTo(1.15, 6);
  });

  it('never moves time forwards or backwards', () => {
    let previous = -Infinity;
    for (let t = 0; t <= 3; t += 0.01) {
      const value = evalHitStop(t, 1, 0.1);
      expect(value).toBeLessThanOrEqual(t + 1e-9);
      expect(value).toBeGreaterThanOrEqual(previous - 1e-9);
      previous = value;
    }
  });

  it('is identity for non-finite input or a zero hold', () => {
    expect(evalHitStop(2, 1, 0)).toBe(2);
    expect(evalHitStop(Number.NaN, 1, 0.1)).toBeNaN();
  });
});

describe('evalTumble', () => {
  const opts = {
    fallDurationSec: 0.4,
    bounceHeightPx: 40,
    restitution: 0.5,
    bounces: 3,
    rotationRad: -1.2,
  };

  it('is zero before the trigger', () => {
    expect(evalTumble(0.5, 1, opts)).toEqual({
      heightPx: 0,
      rotationRad: 0,
      settled: false,
    });
  });

  it('stays planted while it rotates over, then bounces lower each time', () => {
    const midFall = evalTumble(1.2, 1, opts);
    expect(midFall.heightPx).toBe(0);
    expect(midFall.rotationRad).toBeLessThan(0);

    const firstBounce = evalTumble(1.45, 1, opts);
    const secondBounce = evalTumble(1.7, 1, opts);
    expect(firstBounce.heightPx).toBeGreaterThan(0);
    expect(firstBounce.heightPx).toBeGreaterThan(secondBounce.heightPx);

    const settled = evalTumble(10, 1, opts);
    expect(settled.settled).toBe(true);
    expect(settled.heightPx).toBe(0);
    expect(settled.rotationRad).toBeCloseTo(-1.2, 6);
  });

  it('stays continuous across the whole tumble', () => {
    const heights = sweep((t) => evalTumble(t, 1, opts).heightPx, 0.99, 3);
    expect(maxJump(heights)).toBeLessThan(6);
    const rotations = sweep((t) => evalTumble(t, 1, opts).rotationRad, 0.99, 3);
    expect(maxJump(rotations)).toBeLessThan(0.05);
  });
});

describe('evalFootPlant', () => {
  it('lifts exactly one foot at a time and plants both at cycle boundaries', () => {
    const start = evalFootPlant(0);
    expect(start).toEqual({ liftL: 0, liftR: 0, plantedL: true, plantedR: true });

    const left = evalFootPlant(0.25);
    expect(left.liftL).toBeGreaterThan(0);
    expect(left.liftR).toBe(0);
    expect(left.plantedR).toBe(true);

    const right = evalFootPlant(0.75);
    expect(right.liftR).toBeGreaterThan(0);
    expect(right.liftL).toBe(0);
    expect(right.plantedL).toBe(true);
  });

  it('is periodic and continuous', () => {
    expect(evalFootPlant(1.25)).toEqual(evalFootPlant(0.25));
    const lifts = sweep((p) => evalFootPlant(p).liftL, 0, 1);
    expect(maxJump(lifts)).toBeLessThan(0.05);
    expect(evalFootPlant(Number.NaN).liftL).toBe(0);
  });
});

describe('evalMomentumLean', () => {
  it('leans into forward velocity and back against it', () => {
    expect(evalMomentumLean(1, 1)).toBeGreaterThan(0);
    expect(evalMomentumLean(1, -1)).toBeLessThan(0);
    expect(evalMomentumLean(-1, 1)).toBeLessThan(0);
    expect(evalMomentumLean(0, 1)).toBe(0);
    expect(evalMomentumLean(5, 1, 0.2)).toBeCloseTo(0.2, 6);
    expect(evalMomentumLean(Number.NaN, 1)).toBe(0);
  });
});

describe('evalFollowThrough', () => {
  it('stays at zero until the delay has elapsed, then settles at one', () => {
    expect(evalFollowThrough(0.5, 1, 0.1)).toBe(0);
    expect(evalFollowThrough(1.1, 1, 0.1)).toBe(0);
    expect(evalFollowThrough(1.2, 1, 0.1)).toBeGreaterThan(0);
    expect(evalFollowThrough(8, 1, 0.1, 130, 9)).toBeCloseTo(1, 4);
  });
});

describe('evalAnticipation', () => {
  it('winds up before the move and returns to identity', () => {
    expect(evalAnticipation(0)).toBe(0);
    expect(evalAnticipation(0.1, 0.2)).toBeLessThan(0);
    expect(evalAnticipation(0.2, 0.2)).toBe(0);
    expect(evalAnticipation(0.8, 0.2)).toBe(0);
    expect(evalAnticipation(0.1, 0)).toBe(0);
  });

  it('stays continuous through the wind-up window', () => {
    const values = sweep((p) => evalAnticipation(p, 0.2), 0, 0.25);
    expect(maxJump(values)).toBeLessThan(0.05);
  });
});
