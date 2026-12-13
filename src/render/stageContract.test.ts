import { describe, expect, it } from 'vitest';
import { SAMPLE_3_SCENE_SCRIPT } from '../prompts/masterPrompt';
import type { SceneSetting, VisualStyle } from '../types/script';
import type { SyncedScene } from '../types/timeline';
import { drawProceduralWorld } from './proceduralWorld';
import {
  buildStageFrame,
  GROUND_Y_FRAC_DEFAULT,
  resolveGroundParallax,
  resolveGroundY,
} from './stageContract';

const HEIGHT = 1920;
const WIDTH = 1080;

/**
 * Settings whose world paints a full-width floor band. The figure standing in
 * that world has to be planted on exactly that y, not a nearby one.
 */
const BANDED_SETTINGS: SceneSetting[] = [
  'forest',
  'room',
  'office',
  'stage',
  'market',
  'classroom',
  'hospital',
  'beach',
  'stadium',
  'alley',
  'cave',
  'river',
];

interface RecordedContext {
  ctx: Parameters<typeof drawProceduralWorld>[0];
  bandTops: number[];
}

function createRecordingContext(): RecordedContext {
  const bandTops: number[] = [];
  const gradient = { addColorStop: () => undefined };
  const note = (y: number) => {
    bandTops.push(y);
  };
  const target: Record<string, unknown> = {
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    measureText: (text: string) => ({ width: String(text).length * 10 }),
    fillRect: (_x: number, y: number) => note(y),
    rect: (_x: number, y: number) => note(y),
    // The sketch styles draw their horizon as a stroke path rather than a band.
    moveTo: (_x: number, y: number) => note(y),
  };

  const ctx = new Proxy(target, {
    get(obj, prop: string | symbol) {
      if (!(prop in obj)) {
        obj[prop as string] = () => undefined;
      }
      return obj[prop as string];
    },
    set(obj, prop: string | symbol, value) {
      obj[prop as string] = value;
      return true;
    },
  }) as unknown as RecordedContext['ctx'];

  return { ctx, bandTops };
}

function worldScene(setting: SceneSetting, style: VisualStyle): SyncedScene {
  return {
    ...SAMPLE_3_SCENE_SCRIPT.scenes[0],
    setting,
    style,
    startSec: 0,
    endSec: 4,
  } as unknown as SyncedScene;
}

function worldBandTops(setting: SceneSetting, style: VisualStyle): number[] {
  const { ctx, bandTops } = createRecordingContext();
  drawProceduralWorld(ctx, {
    width: WIDTH,
    height: HEIGHT,
    scale: 1,
    scene: worldScene(setting, style),
    style,
    theme: 'dark_gold',
    timeSec: 1.5,
    localTimeSec: 1.5,
    sceneProgress: 0.4,
    cameraOffsetXFrac: 0,
    cameraZoom: 1,
  });
  return bandTops;
}

describe('stage contract: ground line', () => {
  it('falls back to the shared floor fraction', () => {
    expect(resolveGroundY(HEIGHT)).toBe(Math.round(HEIGHT * GROUND_Y_FRAC_DEFAULT));
    expect(resolveGroundY(HEIGHT, 'space')).toBe(Math.round(HEIGHT * 0.66));
  });

  it('puts figures on the floor each surveyed world actually paints', () => {
    expect(resolveGroundY(HEIGHT, 'forest')).toBe(Math.round(HEIGHT * 0.76));
    expect(resolveGroundY(HEIGHT, 'room')).toBe(Math.round(HEIGHT * 0.74));
    expect(resolveGroundY(HEIGHT, 'office')).toBe(Math.round(HEIGHT * 0.74));
    expect(resolveGroundY(HEIGHT, 'stage')).toBe(Math.round(HEIGHT * 0.72));
    expect(resolveGroundY(HEIGHT, 'river')).toBe(Math.round(HEIGHT * 0.78));
    expect(resolveGroundY(HEIGHT, 'alley')).toBe(Math.round(HEIGHT * 0.68));
    expect(resolveGroundY(HEIGHT, 'cave')).toBe(Math.round(HEIGHT * 0.68));
  });

  it('lets a whole-frame backdrop outrank the setting it is drawn over', () => {
    expect(resolveGroundY(HEIGHT, 'forest', 'stick_figure')).toBe(
      Math.round(HEIGHT * 0.66),
    );
    expect(resolveGroundY(HEIGHT, 'city', 'whiteboard_sketch')).toBe(
      Math.round(HEIGHT * 0.68),
    );
    // Styles without their own backdrop keep the setting's floor.
    expect(resolveGroundY(HEIGHT, 'forest', 'flat_vector')).toBe(
      resolveGroundY(HEIGHT, 'forest'),
    );
  });

  /**
   * A flat world paints its floor band at exactly the resolved line; the sketch
   * styles run theirs through a jittered stroke, so the gate is that the painted
   * ground lands within a few pixels of where the figures are planted.
   */
  function nearestGap(paintedYs: number[], groundY: number): number {
    let best = Number.POSITIVE_INFINITY;
    for (const y of paintedYs) {
      best = Math.min(best, Math.abs(y - groundY));
    }
    return best;
  }

  it('plants figures on the band every flat world paints', () => {
    for (const setting of BANDED_SETTINGS) {
      const groundY = resolveGroundY(HEIGHT, setting, 'flat_vector');
      expect(nearestGap(worldBandTops(setting, 'flat_vector'), groundY), setting).toBeLessThan(
        1,
      );
    }
  });

  it('plants figures on the horizon the two backdrop styles draw', () => {
    const ink = resolveGroundY(HEIGHT, 'stage', 'stick_figure');
    expect(nearestGap(worldBandTops('stage', 'stick_figure'), ink)).toBeLessThan(4);
    const rough = resolveGroundY(HEIGHT, 'city', 'whiteboard_sketch');
    expect(nearestGap(worldBandTops('city', 'whiteboard_sketch'), rough)).toBeLessThan(4);
  });
});

describe('stage contract: camera frame', () => {
  it('carries the ground line and raw camera travel of its setting', () => {
    const stage = buildStageFrame({
      width: WIDTH,
      height: HEIGHT,
      unit: 1,
      setting: 'forest',
      cameraScale: 1.16,
      offsetXFrac: 0.05,
      offsetYFrac: 0.02,
      timeSec: 3,
    });
    expect(stage.groundY).toBe(resolveGroundY(HEIGHT, 'forest'));
    expect(stage.pivotX).toBe(WIDTH / 2);
    expect(stage.pivotY).toBe(HEIGHT / 2);
    expect(stage.panPx).toBe(0.05 * WIDTH);
    expect(stage.panY).toBe(0.02 * HEIGHT);
    expect(stage.groundParallax).toBe(resolveGroundParallax('forest'));
    expect(stage.windPhase).toBe(3);
  });

  it('keeps ground parallax inside the depth range of the layers it stands on', () => {
    expect(resolveGroundParallax()).toBe(0.6);
    for (const setting of [
      'city',
      'forest',
      'room',
      'stadium',
      'abstract',
    ] as SceneSetting[]) {
      const factor = resolveGroundParallax(setting);
      expect(factor, setting).toBeGreaterThan(0);
      expect(factor, setting).toBeLessThanOrEqual(1);
    }
  });
});
