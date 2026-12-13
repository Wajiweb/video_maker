import { describe, expect, it } from 'vitest';
import { solveTwoBone } from './ik';

/** Deterministic LCG so the sweep never depends on Math.random. */
function lcg(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

describe('solveTwoBone', () => {
  it('preserves both bone lengths exactly for any reachable target', () => {
    const rand = lcg(20261212);
    for (let i = 0; i < 500; i += 1) {
      const a = 40 + rand() * 40;
      const b = 30 + rand() * 40;
      const rx = (rand() - 0.5) * 200;
      const ry = (rand() - 0.5) * 200;
      const tx = rx + (rand() - 0.5) * 400;
      const ty = ry + (rand() - 0.5) * 400;
      const bendSign: 1 | -1 = rand() < 0.5 ? 1 : -1;

      const s = solveTwoBone(rx, ry, tx, ty, a, b, bendSign);

      expect(Math.hypot(s.mx - rx, s.my - ry)).toBeCloseTo(a, 9);
      expect(Math.hypot(s.ex - s.mx, s.ey - s.my)).toBeCloseTo(b, 9);
    }
  });

  it('never flips the bend side, including when the target crosses under the root', () => {
    const rand = lcg(7);
    for (let i = 0; i < 300; i += 1) {
      const a = 50;
      const b = 46;
      const rx = (rand() - 0.5) * 50;
      const ry = (rand() - 0.5) * 50;
      const bendSign: 1 | -1 = rand() < 0.5 ? 1 : -1;

      for (let dx = -90; dx <= 90; dx += 3) {
        const s = solveTwoBone(rx, ry, rx + dx, ry + 70, a, b, bendSign);
        const cross =
          (s.mx - rx) * (s.ey - ry) - (s.my - ry) * (s.ex - rx);
        // cross === -h * bendSign * reach, and both factors are strictly positive.
        expect(cross * bendSign).toBeLessThan(0);
      }
    }
  });

  it('is finite when the target coincides with the root or lies far out of reach', () => {
    const atRoot = solveTwoBone(10, 10, 10, 10, 50, 46, 1);
    expect(Number.isFinite(atRoot.mx)).toBe(true);
    expect(Number.isFinite(atRoot.my)).toBe(true);
    expect(Number.isFinite(atRoot.ex)).toBe(true);
    expect(Number.isFinite(atRoot.ey)).toBe(true);
    expect(Math.hypot(atRoot.mx - 10, atRoot.my - 10)).toBeCloseTo(50, 9);

    const far = solveTwoBone(0, 0, 5000, 0, 50, 46, -1);
    expect(Math.hypot(far.ex, far.ey)).toBeCloseTo(96 * 0.999, 9);
    expect(Math.hypot(far.mx, far.my)).toBeCloseTo(50, 9);
  });

  it('reaches a target inside the workspace exactly', () => {
    const s = solveTwoBone(0, 0, 30, 40, 50, 46, 1);
    expect(s.ex).toBeCloseTo(30, 9);
    expect(s.ey).toBeCloseTo(40, 9);
  });
});
