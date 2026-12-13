import { clamp01 } from './easing';

/**
 * Overlapping action. An appendage never follows the body exactly: it reads the
 * body's speed and acceleration from a moment ago, and the further down the
 * chain it hangs, the later and harder it reads them. That delay, not a bigger
 * sine wave, is what makes a cape, a ponytail or a held prop look like it has
 * weight.
 *
 * Every value is a closed-form function of time, so a preview seek and a
 * sequential export agree to the pixel.
 */

/** Seconds between the samples of the band-limited velocity / acceleration. */
export const LAG_SAMPLE_SEC = 1 / 120;

export interface LagLink {
  /** Chain depth from the body; drives the flutter phase offset. */
  index: number;
  /** How far behind the body this link reads, seconds. */
  lagSec: number;
  /** Radians at full body acceleration. */
  inertiaRad: number;
  /** Radians at full body speed. */
  dragRad: number;
  /** Radians of trailing flutter at full speed. */
  flutterRad: number;
  flutterHz: number;
}

/** Head lags least and is the only link that should ever be subtle. */
export const LAG_HEAD: LagLink = {
  index: 0,
  lagSec: 0.06,
  inertiaRad: 0.03,
  dragRad: 0.022,
  flutterRad: 0.006,
  flutterHz: 2.3,
};

export const LAG_HAIR: LagLink = {
  index: 1,
  lagSec: 0.08,
  inertiaRad: 0.13,
  dragRad: 0.09,
  flutterRad: 0.03,
  flutterHz: 2.9,
};

export const LAG_ITEM: LagLink = {
  index: 2,
  lagSec: 0.09,
  inertiaRad: 0.16,
  dragRad: 0.1,
  flutterRad: 0.035,
  flutterHz: 3.4,
};

export const LAG_TIE: LagLink = {
  index: 3,
  lagSec: 0.12,
  inertiaRad: 0.2,
  dragRad: 0.14,
  flutterRad: 0.05,
  flutterHz: 2.6,
};

export const LAG_CAPE: LagLink = {
  index: 4,
  lagSec: 0.1,
  inertiaRad: 0.18,
  dragRad: 0.3,
  flutterRad: 0.05,
  flutterHz: 1.7,
};

/** The hem reads the body ~0.09 s after the shoulders do, and reads it harder. */
export const LAG_CAPE_TIP: LagLink = {
  index: 5,
  lagSec: 0.19,
  inertiaRad: 0.26,
  dragRad: 0.42,
  flutterRad: 0.09,
  flutterHz: 1.3,
};

export interface SecondaryMotionInput {
  /** The time argument `bodyX` expects — local scene seconds. */
  timeSec: number;
  /** Body position along the facing direction, rig units. */
  bodyX: (timeSec: number) => number;
  /**
   * Beat response in 0..1, folded into the body track as a short lunge, so a
   * punch or a dodge kicks the appendages even though the feet never move.
   */
  pulse?: (timeSec: number) => number;
  /** Rig units the body travels at full pulse. */
  pulseTravel?: number;
  /** Rig units per second that reads as full speed. */
  velocityRef: number;
  /** Rig units per second squared that reads as full acceleration. */
  accelRef: number;
  /** Scales every link, for styles that want the lag louder or quieter. */
  gain?: number;
}

export interface SecondaryMotion {
  headRad: number;
  hairRad: number;
  itemRad: number;
  tieRad: number;
  capeRad: number;
  capeTipRad: number;
}

/**
 * Smooth saturation in [-1, 1]. A hard clamp would flatten the response into a
 * plateau with a kinked edge; this keeps every derivative finite.
 */
function softUnit(value: number): number {
  return value / (1 + Math.abs(value));
}

/** Centred first difference, so a C2 position track yields a C1 velocity. */
export function sampleVelocity(
  position: (timeSec: number) => number,
  timeSec: number,
  h: number = LAG_SAMPLE_SEC,
): number {
  return (position(timeSec + h) - position(timeSec - h)) / (2 * h);
}

/**
 * Second difference of position. Sampling at three points instead of reading an
 * analytic derivative keeps the estimate band-limited, which is what stops a
 * ramp's corner from turning into a visible snap in the cape.
 */
export function sampleAcceleration(
  position: (timeSec: number) => number,
  timeSec: number,
  h: number = LAG_SAMPLE_SEC,
): number {
  return (
    (position(timeSec + h) - 2 * position(timeSec) + position(timeSec - h)) /
    (h * h)
  );
}

/**
 * Canvas rotation for a link that hangs below its joint (cape, ponytail, tie) so
 * a positive lag swings its tip backward, against the direction of travel.
 */
export function hangingTrailRad(
  lagRad: number,
  facingDir: 1 | -1,
): number {
  return facingDir * lagRad;
}

/**
 * Canvas X of a hanging link's tip, given its lag and how far it drops from the
 * pivot. Negative means the tip trails behind a figure moving forward.
 */
export function hangingTrailX(
  lagRad: number,
  dropLen: number,
  facingDir: 1 | -1,
): number {
  return -dropLen * Math.sin(hangingTrailRad(lagRad, facingDir));
}

/**
 * The same for a link that points up from its joint (a held torch or staff),
 * whose tip is on the other side of the pivot.
 */
export function uprightTrailRad(
  lagRad: number,
  facingDir: 1 | -1,
): number {
  return -facingDir * lagRad;
}

/**
 * One link's response. Positive trails the body, so a cape hangs backward while
 * the figure runs forward and swings past neutral when it stops.
 */
export function evalLinkLag(
  link: LagLink,
  bodyX: (timeSec: number) => number,
  timeSec: number,
  velocityRef: number,
  accelRef: number,
): number {
  const read = timeSec - link.lagSec;
  const velocity = sampleVelocity(bodyX, read);
  const acceleration = sampleAcceleration(bodyX, read);
  const speed = clamp01(Math.abs(velocity) / velocityRef);
  const flutter =
    link.flutterRad * speed * Math.sin(2 * Math.PI * link.flutterHz * timeSec - link.index * 0.9);

  return (
    softUnit(acceleration / accelRef) * link.inertiaRad +
    softUnit(velocity / velocityRef) * link.dragRad +
    flutter
  );
}

export function evalSecondaryMotion(
  input: SecondaryMotionInput,
): SecondaryMotion {
  const { bodyX, velocityRef, accelRef, gain = 1 } = input;
  const pulse = input.pulse;
  const pulseTravel = input.pulseTravel ?? 0;
  const drive =
    pulse && pulseTravel !== 0
      ? (timeSec: number) => bodyX(timeSec) + pulse(timeSec) * pulseTravel
      : bodyX;

  const at = (link: LagLink) =>
    gain * evalLinkLag(link, drive, input.timeSec, velocityRef, accelRef);

  return {
    headRad: at(LAG_HEAD),
    hairRad: at(LAG_HAIR),
    itemRad: at(LAG_ITEM),
    tieRad: at(LAG_TIE),
    capeRad: at(LAG_CAPE),
    capeTipRad: at(LAG_CAPE_TIP),
  };
}
