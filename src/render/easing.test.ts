import { describe, expect, it } from 'vitest';
import {
  bumpC1,
  bumpC2,
  clamp01,
  easeInOutQuint,
  easeOutBack,
  easeOutQuint,
  lerp,
  softMin,
  smootherstep,
  smootherstepIntegral,
} from './easing';

const DT = 1e-5;
const deriv = (f: (x: number) => number, x: number) =>
  (f(x + DT) - f(x - DT)) / (2 * DT);
const secondDeriv = (f: (x: number) => number, x: number) =>
  (f(x + DT) - 2 * f(x) + f(x - DT)) / (DT * DT);

describe('smootherstep', () => {
  it('is pinned at both ends with zero first and second derivative there', () => {
    expect(smootherstep(0)).toBe(0);
    expect(smootherstep(1)).toBe(1);
    expect(smootherstep(-3)).toBe(0);
    expect(smootherstep(7)).toBe(1);

    for (const x of [0, 1]) {
      expect(Math.abs(deriv(smootherstep, x))).toBeLessThan(1e-3);
      expect(Math.abs(secondDeriv(smootherstep, x))).toBeLessThan(1e-2);
    }
  });

  it('is monotonically increasing', () => {
    let prev = -1;
    for (let i = 0; i <= 200; i += 1) {
      const v = smootherstep(i / 200);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
  });
});

describe('smootherstepIntegral', () => {
  it('is the exact antiderivative of smootherstep', () => {
    for (let i = 1; i < 100; i += 1) {
      const u = i / 100;
      expect(deriv(smootherstepIntegral, u)).toBeCloseTo(smootherstep(u), 6);
    }
  });

  it('reaches exactly 0.5 at u = 1 and 0 at u = 0', () => {
    expect(smootherstepIntegral(0)).toBe(0);
    expect(smootherstepIntegral(1)).toBeCloseTo(0.5, 12);
    expect(smootherstepIntegral(5)).toBeCloseTo(0.5, 12);
  });
});

describe('bumpC1 / bumpC2', () => {
  it('peak at 1 in the middle and vanish at both ends', () => {
    expect(bumpC1(0.5)).toBeCloseTo(1, 12);
    expect(bumpC2(0.5)).toBeCloseTo(1, 12);
    expect(bumpC1(0)).toBe(0);
    expect(bumpC1(1)).toBe(0);
    expect(bumpC2(0)).toBe(0);
    expect(bumpC2(1)).toBe(0);
  });

  it('bumpC2 has zero velocity and acceleration at both ends', () => {
    for (const x of [0, 1]) {
      expect(Math.abs(deriv(bumpC2, x))).toBeLessThan(1e-3);
      expect(Math.abs(secondDeriv(bumpC2, x))).toBeLessThan(1e-2);
    }
  });

  it('bumpC1 has zero velocity at both ends', () => {
    for (const x of [0, 1]) {
      expect(Math.abs(deriv(bumpC1, x))).toBeLessThan(1e-3);
    }
  });

  it('clamp outside [0, 1] instead of going negative', () => {
    expect(bumpC1(-0.5)).toBe(0);
    expect(bumpC2(1.5)).toBe(0);
  });
});

describe('quintic and back easings', () => {
  it('hit the expected endpoints', () => {
    expect(easeOutQuint(0)).toBe(0);
    expect(easeOutQuint(1)).toBe(1);
    expect(easeInOutQuint(0)).toBe(0);
    expect(easeInOutQuint(1)).toBe(1);
    expect(easeInOutQuint(0.5)).toBeCloseTo(0.5, 12);
    expect(easeOutBack(0)).toBeCloseTo(0, 12);
    expect(easeOutBack(1)).toBeCloseTo(1, 12);
  });

  it('easeOutBack overshoots past 1 before settling', () => {
    let max = 0;
    for (let i = 0; i <= 100; i += 1) max = Math.max(max, easeOutBack(i / 100));
    expect(max).toBeGreaterThan(1);
  });
});

describe('softMin', () => {
  it('approaches min for a large separation without overflowing', () => {
    // |b - a| / k = 8 is not a large separation: the soft blend is still visible.
    expect(softMin(1, 5, 0.5)).toBeLessThan(1);
    expect(softMin(1, 5, 0.5)).toBeGreaterThan(0.99);
    // Symmetric in its arguments.
    expect(softMin(5, 1, 0.5)).toBeCloseTo(softMin(1, 5, 0.5), 12);
    // Far beyond the blend width it collapses onto the hard minimum.
    expect(softMin(1, 50, 0.5)).toBe(1);
    expect(softMin(0, 1e6, 2)).toBe(0);
    expect(Number.isFinite(softMin(0, 1e9, 2))).toBe(true);
  });

  it('is symmetric at the crossover and never exceeds the hard minimum', () => {
    expect(softMin(3, 3, 2)).toBeCloseTo(3 - 2 * Math.LN2, 12);
    for (let i = -20; i <= 20; i += 1) {
      const a = 4 + i * 0.3;
      expect(softMin(a, 4, 2)).toBeLessThanOrEqual(Math.min(a, 4));
    }
  });

  it('is monotonic in each argument', () => {
    let prev = -Infinity;
    for (let i = 0; i <= 40; i += 1) {
      const v = softMin(i * 0.25, 10, 2);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
  });
});

describe('clamp01 / lerp', () => {
  it('clamps and interpolates', () => {
    expect(clamp01(-1)).toBe(0);
    expect(clamp01(0.4)).toBe(0.4);
    expect(clamp01(2)).toBe(1);
    expect(lerp(10, 20, 0)).toBe(10);
    expect(lerp(10, 20, 1)).toBe(20);
    expect(lerp(10, 20, 0.25)).toBe(12.5);
  });
});
