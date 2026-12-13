import { describe, expect, it } from 'vitest';
import {
  evalGait,
  planGait,
  rampIntegral,
  rampSpeed,
  RUN_GAIT,
  WALK_GAIT,
  type GaitEvalInput,
  type GaitParams,
} from './gait';

const STICK = {
  legLen: 126,
  hipHeight: 0.96 * 126,
  stanceHalf: 18,
  hipHalf: 8,
};

function inputFor(
  params: GaitParams,
  timeSec: number,
  endSec = 4,
): GaitEvalInput {
  return {
    timeSec,
    rampUpSec: 0.35,
    rampDownSec: 0.35,
    endSec,
    params,
    strideLen: params.strideLegLens * STICK.legLen,
    cycleSec: params.cycleSec,
    ...STICK,
  };
}

const DT = 1e-5;
const deriv = (f: (x: number) => number, x: number) =>
  (f(x + DT) - f(x - DT)) / (2 * DT);

describe('speed ramp', () => {
  it('is zero outside the window and one while cruising', () => {
    for (const [up, down, end] of [
      [0.35, 0.35, 4],
      [0, 0, 4],
      [1, 1, 2],
    ] as const) {
      expect(rampSpeed(-1, up, down, end)).toBe(0);
      expect(rampSpeed(0, up, down, end)).toBe(0);
      expect(rampSpeed(end, up, down, end)).toBe(0);
      expect(rampSpeed(end + 3, up, down, end)).toBe(0);
      if (up > 0 && down > 0 && end > up + down) {
        expect(rampSpeed((up + end - down) / 2, up, down, end)).toBeCloseTo(1, 12);
      }
    }
  });

  it('never exceeds the cruise speed', () => {
    for (let t = 0; t <= 4; t += 0.01) {
      const v = rampSpeed(t, 0.35, 0.35, 4);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });

  it('has an exact antiderivative', () => {
    for (const [up, down, end] of [
      [0.35, 0.35, 4],
      [0, 0, 4],
      [1, 1, 2],
    ] as const) {
      for (let i = 1; i < 40; i += 1) {
        const t = (i / 40) * (end + 0.5);
        const expected = rampSpeed(t, up, down, end);
        if (Math.abs(expected) < 1e-6) continue;
        expect(deriv((x) => rampIntegral(x, up, down, end), t)).toBeCloseTo(
          expected,
          4,
        );
      }
    }
  });
});

describe.each([
  ['walk', WALK_GAIT],
  ['run', RUN_GAIT],
])('%s gait', (_name, params) => {
  const strideLen = params.strideLegLens * STICK.legLen;
  const sampleCount = 4000;
  const endSec = 4;
  const samples = Array.from({ length: sampleCount + 1 }, (_, i) =>
    evalGait(inputFor(params, (i / sampleCount) * endSec, endSec)),
  );

  it('keeps a planted foot perfectly still', () => {
    for (const key of ['footL', 'footR'] as const) {
      let runStart = -1;
      for (let i = 0; i <= sampleCount; i += 1) {
        const foot = samples[i][key];
        if (foot.planted) {
          if (runStart < 0) runStart = i;
          expect(foot.y).toBe(0);
          expect(foot.pitch).toBe(0);
          // Bit-identical to the first sample of the same stance.
          expect(foot.x).toBe(samples[runStart][key].x);
        } else {
          runStart = -1;
        }
      }
    }
  });

  it('never teleports a foot between samples', () => {
    const dt = endSec / sampleCount;
    // Swing peak speed is the smootherstep peak slope over the swing window.
    const swingSec = (1 - params.dutyBeta) * params.cycleSec;
    const maxStep = (1.875 * strideLen / swingSec) * dt;
    for (let i = 1; i <= sampleCount; i += 1) {
      for (const key of ['footL', 'footR'] as const) {
        const dx = Math.abs(samples[i][key].x - samples[i - 1][key].x);
        const dy = Math.abs(samples[i][key].y - samples[i - 1][key].y);
        expect(dx).toBeLessThanOrEqual(maxStep);
        expect(dy).toBeLessThanOrEqual(maxStep);
      }
    }
  });

  it('never leaves a foot below the ground or above the lift height', () => {
    const lift = params.liftLegLens * STICK.legLen;
    for (const s of samples) {
      for (const key of ['footL', 'footR'] as const) {
        expect(s[key].y).toBeGreaterThanOrEqual(0);
        expect(s[key].y).toBeLessThanOrEqual(lift + 1e-9);
      }
    }
  });

  it('keeps the pelvis reachable by both legs', () => {
    const reach = 0.999 * STICK.legLen;
    for (const s of samples) {
      const distL = Math.hypot(
        s.footL.x - (s.rootX - STICK.hipHalf),
        s.rootY - s.footL.y,
      );
      const distR = Math.hypot(
        s.footR.x - (s.rootX + STICK.hipHalf),
        s.rootY - s.footR.y,
      );
      expect(distL).toBeLessThanOrEqual(reach);
      expect(distR).toBeLessThanOrEqual(reach);
    }
  });

  it('never engages the reach guard, so the pelvis never jerks', () => {
    for (const s of samples) {
      expect(s.rootY).toBeCloseTo(s.bobY, 5);
    }
  });

  it('bobs the pelvis at twice the stride frequency', () => {
    // A pure cosine: the second difference stays near A * (4*pi / Tc)^2.
    let maxAccel = 0;
    for (let i = 2; i <= sampleCount; i += 1) {
      const a =
        samples[i].rootY - 2 * samples[i - 1].rootY + samples[i - 2].rootY;
      maxAccel = Math.max(maxAccel, Math.abs(a));
    }
    const dt = endSec / sampleCount;
    const expected =
      params.bobLegLens * STICK.legLen * ((4 * Math.PI) / params.cycleSec) ** 2;
    expect(maxAccel / (dt * dt)).toBeLessThan(expected * 1.5);
  });

  it('moves forward monotonically once cruising', () => {
    for (let i = 1; i <= sampleCount; i += 1) {
      if (samples[i].speedFrac > 0.05) {
        expect(samples[i].phase).toBeGreaterThanOrEqual(samples[i - 1].phase);
      }
    }
  });
});

describe('stride-adaptive standing height', () => {
  const peakRootY = (params: GaitParams, strideFrac: number): number => {
    const strideLen = params.strideLegLens * STICK.legLen * strideFrac;
    let peak = -Infinity;
    for (let i = 0; i <= 600; i += 1) {
      const s = evalGait({ ...inputFor(params, (i / 600) * 4), strideLen });
      peak = Math.max(peak, s.rootY);
    }
    return peak;
  };

  it('stands taller on a budget-clamped stride than on a full one', () => {
    const full = peakRootY(WALK_GAIT, 1);
    const short = peakRootY(WALK_GAIT, 0.25);
    expect(short).toBeGreaterThan(full);
    // The sweep samples a cosine, so it lands a hair under the true peak.
    expect(short).toBeCloseTo(STICK.hipHeight, 2);
  });

  it('never lets the stride reach the full leg length, which would flip the knee', () => {
    for (const params of [WALK_GAIT, RUN_GAIT]) {
      for (const frac of [1, 0.6, 0.25]) {
        expect(peakRootY(params, frac)).toBeLessThan(STICK.legLen);
      }
    }
  });
});

describe('stride phase offset', () => {
  const at = (offset: number) =>
    evalGait({ ...inputFor(WALK_GAIT, 2), phaseOffset: offset });

  it('shifts the limb rhythm without moving the body track', () => {
    const base = at(0);
    const shifted = at(0.37);
    expect(shifted.phase).toBeCloseTo(base.phase + 0.37, 9);
    expect(shifted.rootX - shifted.swayX).toBeCloseTo(
      base.rootX - base.swayX,
      9,
    );
    expect(shifted.footL.x).not.toBeCloseTo(base.footL.x, 6);
  });

  it('keeps the reach guard idle at every phase', () => {
    for (let offset = 0; offset < 1; offset += 0.1) {
      for (let i = 0; i <= 200; i += 1) {
        const s = evalGait({
          ...inputFor(WALK_GAIT, (i / 200) * 4),
          phaseOffset: offset,
        });
        expect(s.rootY).toBeCloseTo(s.bobY, 5);
      }
    }
  });
});

describe('planGait', () => {
  const nominal = WALK_GAIT.strideLegLens * STICK.legLen;
  const travelSec = rampIntegral(4, 0.35, 0.35, 4);
  /** Budget that a natural walk covers in exactly `travelSec`. */
  const freeBudget = (nominal / WALK_GAIT.cycleSec) * travelSec;

  it('leaves a stage with room to spare at the natural gait', () => {
    expect(planGait(WALK_GAIT, STICK.legLen, freeBudget * 3, 0.35, 0.35, 4)).toEqual(
      { strideLen: nominal, cycleSec: WALK_GAIT.cycleSec },
    );
  });

  it('splits the lost speed evenly between stride and cadence', () => {
    const budget = freeBudget * 0.8;
    const plan = planGait(WALK_GAIT, STICK.legLen, budget, 0.35, 0.35, 4);
    expect(plan.cycleSec).toBeGreaterThan(WALK_GAIT.cycleSec);
    expect(plan.strideLen).toBeLessThan(nominal);
    // strideScale * cycleScale == 1 is the geometric-mean split.
    expect((plan.strideLen / nominal) * (plan.cycleSec / WALK_GAIT.cycleSec)).toBeCloseTo(
      1,
      9,
    );
    expect((plan.strideLen / plan.cycleSec) * travelSec).toBeCloseTo(budget, 9);
  });

  it('pins the cadence and shortens the stride once it would read as slow motion', () => {
    const budget = freeBudget * 0.2;
    const plan = planGait(WALK_GAIT, STICK.legLen, budget, 0.35, 0.35, 4);
    expect(plan.cycleSec).toBeCloseTo(
      WALK_GAIT.cycleSec * WALK_GAIT.maxCycleScale,
      9,
    );
    expect(plan.strideLen).toBeLessThan(nominal);
    expect((plan.strideLen / plan.cycleSec) * travelSec).toBeCloseTo(budget, 9);
  });

  it('keeps a run on its feet by spending the budget on stride, not cadence', () => {
    const runNominal = RUN_GAIT.strideLegLens * STICK.legLen;
    const runFree = (runNominal / RUN_GAIT.cycleSec) * travelSec;
    const plan = planGait(RUN_GAIT, STICK.legLen, runFree * 0.5, 0.35, 0.35, 4);
    expect(plan.cycleSec).toBeCloseTo(
      RUN_GAIT.cycleSec * RUN_GAIT.maxCycleScale,
      9,
    );
    expect(plan.strideLen).toBeLessThan(runNominal * 0.75);
  });

  it('falls back to the nominal gait for a zero-length window', () => {
    expect(planGait(WALK_GAIT, STICK.legLen, 100, 0.35, 0.35, 0)).toEqual({
      strideLen: nominal,
      cycleSec: WALK_GAIT.cycleSec,
    });
  });
});
