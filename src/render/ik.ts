/**
 * Analytic two-bone IK. Bone lengths are exact for every target because the
 * joint offset comes from the law of cosines on a *clamped* reach.
 */

export interface TwoBoneSolution {
  /** Middle joint (elbow / knee). */
  mx: number;
  my: number;
  /** End effector after the reach clamp (hand / ankle). */
  ex: number;
  ey: number;
}

/**
 * @param rx,ry root joint (shoulder / hip)
 * @param tx,ty target (hand / ankle)
 * @param a upper bone length
 * @param b lower bone length
 * @param bendSign constant per limb, never derived from the target direction:
 *   a sign that depends on dx flips the knee when a foot passes under the hip.
 */
export function solveTwoBone(
  rx: number,
  ry: number,
  tx: number,
  ty: number,
  a: number,
  b: number,
  bendSign: 1 | -1,
): TwoBoneSolution {
  let dx = tx - rx;
  let dy = ty - ry;
  let d = Math.hypot(dx, dy);
  if (d < 1e-6) {
    // Degenerate target: aim straight down with a unit direction.
    dx = 0;
    dy = 1;
    d = 1;
  }

  // Never reach full extension: h -> 0 there and the bend side becomes undefined.
  const maxReach = (a + b) * 0.999;
  const minReach = Math.abs(a - b) * 1.001 + 1e-3;
  const reach = Math.min(maxReach, Math.max(minReach, d));

  const ux = dx / d;
  const uy = dy / d;
  const along = (a * a - b * b + reach * reach) / (2 * reach);
  const h = Math.sqrt(Math.max(0, a * a - along * along));

  return {
    mx: rx + ux * along - uy * h * bendSign,
    my: ry + uy * along + ux * h * bendSign,
    ex: rx + ux * reach,
    ey: ry + uy * reach,
  };
}
