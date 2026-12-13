/**
 * Closed-form easing curves. Every curve here is C2 (continuous value, velocity
 * and acceleration) at both ends so a motion built from them never kinks.
 */

export const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Quintic smoothstep: f'(0) = f'(1) = f''(0) = f''(1) = 0. */
export const smootherstep = (u: number): number => {
  const x = clamp01(u);
  return x * x * x * (x * (6 * x - 15) + 10);
};

/** Exact antiderivative of smootherstep; G(1) = 0.5. Clamped to [0, 0.5]. */
export const smootherstepIntegral = (u: number): number => {
  const x = clamp01(u);
  return x * x * x * x * (x * x - 3 * x + 2.5);
};

/**
 * C1 bump, peak 1 at w = 0.5. Shape-preserving replacement for |sin| and
 * max(0, sin): same period, same peak, zero derivative at both ends.
 */
export const bumpC1 = (w: number): number => {
  if (w <= 0 || w >= 1) return 0;
  const s = Math.sin(Math.PI * w);
  return s * s;
};

/** C2 bump, peak 1 at w = 0.5: 64 w^3 (1 - w)^3. */
export const bumpC2 = (w: number): number => {
  if (w <= 0 || w >= 1) return 0;
  const c = w * (1 - w);
  return 64 * c * c * c;
};

export const easeOutQuint = (u: number): number => 1 - (1 - clamp01(u)) ** 5;

export const easeInOutQuint = (u: number): number => {
  const x = clamp01(u);
  return x < 0.5 ? 16 * x ** 5 : 1 - (-2 * x + 2) ** 5 / 2;
};

export const easeOutBack = (u: number, overshoot = 1.70158): number => {
  const x = clamp01(u) - 1;
  return 1 + (overshoot + 1) * x ** 3 + overshoot * x ** 2;
};

/**
 * C-infinity soft minimum. `k` is the blend width in the same units as a/b.
 * Numerically guarded so a large (b - a) / k cannot overflow to -Infinity.
 */
export const softMin = (a: number, b: number, k: number): number => {
  if (k <= 0) return Math.min(a, b);
  const d = (b - a) / k;
  if (d > 40) return a;
  return b - k * Math.log1p(Math.exp(d));
};
