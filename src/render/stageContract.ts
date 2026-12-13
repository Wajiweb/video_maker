import type { SceneSetting, VisualStyle } from '../types/script';

export type StageCanvas2DContext =
  | CanvasRenderingContext2D
  | OffscreenCanvasRenderingContext2D;

export const GROUND_Y_FRAC_DEFAULT = 0.66;
export const CAMERA_PIVOT_Y_FRAC = 0.5;
export const GROUND_PARALLAX_DEFAULT = 0.6;

/**
 * Where each world actually paints the top of its floor band, as a fraction of
 * height. Only settings that differ from the default are listed: a figure can
 * stand anywhere *inside* a floor band, so a drawn floor above 0.66 needs no
 * entry (the body simply stands nearer the camera), while a floor that starts
 * lower leaves the feet hanging in the air.
 */
const GROUND_Y_FRAC_BY_SETTING: Partial<Record<SceneSetting, number>> = {
  alley: 0.68,
  cave: 0.68,
  forest: 0.76,
  night_sky: 0.7,
  office: 0.74,
  room: 0.74,
  river: 0.78,
  stage: 0.72,
};

/**
 * Two styles replace the setting world with a single all-purpose backdrop whose
 * ground line never moves, so they outrank the per-setting table above.
 */
const GROUND_Y_FRAC_BY_STYLE: Partial<Record<VisualStyle, number>> = {
  stick_figure: 0.66,
  whiteboard_sketch: 0.68,
};

/**
 * Parallax factor of the layer a character stands on, read from the nearest
 * layer each world draws today. Worlds missing here fall back to the shared
 * constant until stage 2 unifies their ground layers onto it.
 */
const GROUND_PARALLAX_BY_SETTING: Partial<Record<SceneSetting, number>> = {
  city: 0.85,
  forest: 0.8,
  mountain: 0.72,
  desert: 0.85,
  stadium: 0.45,
  night_rooftop: 0.5,
  room: 0.35,
  office: 0.35,
  classroom: 0.35,
  hospital: 0.3,
  market: 0.35,
  abstract: 0.4,
};

export function resolveGroundY(
  height: number,
  setting?: SceneSetting,
  style?: VisualStyle,
): number {
  const frac =
    (style && GROUND_Y_FRAC_BY_STYLE[style]) ??
    (setting && GROUND_Y_FRAC_BY_SETTING[setting]) ??
    GROUND_Y_FRAC_DEFAULT;
  return Math.round(height * frac);
}

export function resolveGroundParallax(setting?: SceneSetting): number {
  return (
    (setting && GROUND_PARALLAX_BY_SETTING[setting]) ?? GROUND_PARALLAX_DEFAULT
  );
}

/** One ground line and one camera frame, shared by every layer. */
export interface StageFrame {
  width: number;
  height: number;
  /** px per rig unit. */
  unit: number;
  groundY: number;
  cameraScale: number;
  pivotX: number;
  pivotY: number;
  /** Raw camera pan in px at full depth; multiply by a layer's parallax. */
  panPx: number;
  panY: number;
  /** Parallax factor of the layer a character stands on. */
  groundParallax: number;
  windPhase: number;
}

export interface StageFrameInput {
  width: number;
  height: number;
  unit: number;
  setting?: SceneSetting;
  style?: VisualStyle;
  cameraScale: number;
  offsetXFrac: number;
  offsetYFrac: number;
  timeSec: number;
}

export function buildStageFrame(input: StageFrameInput): StageFrame {
  const {
    width,
    height,
    unit,
    setting,
    style,
    cameraScale,
    offsetXFrac,
    offsetYFrac,
    timeSec,
  } = input;

  return {
    width,
    height,
    unit,
    groundY: resolveGroundY(height, setting, style),
    cameraScale,
    pivotX: width / 2,
    pivotY: height * CAMERA_PIVOT_Y_FRAC,
    panPx: offsetXFrac * width,
    panY: offsetYFrac * height,
    groundParallax: resolveGroundParallax(setting),
    windPhase: timeSec,
  };
}

/**
 * Zoom about the stage pivot, then travel at the depth of the layer a figure
 * stands on. Each world layer adds its own horizontal parallax on top of this.
 */
export function applyStageCamera(
  ctx: StageCanvas2DContext,
  stage: StageFrame,
): void {
  ctx.translate(stage.pivotX, stage.pivotY);
  ctx.scale(stage.cameraScale, stage.cameraScale);
  ctx.translate(
    -stage.pivotX + stage.panPx * stage.groundParallax,
    -stage.pivotY + stage.panY,
  );
}
