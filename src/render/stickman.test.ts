import { describe, expect, it } from 'vitest';
import {
  CHARACTER_ACTIONS,
  CHARACTER_EMOTIONS,
  MasterScriptSchema,
  STICKMAN_ACCESSORIES,
  resolveStickmanAccessory,
  type StickmanAccessory,
  type VisualStyle,
} from '../types/script';
import type { SyncedScene } from '../types/timeline';
import { drawProceduralCharacters } from './proceduralCharacters';
import { drawProceduralWorld } from './proceduralWorld';
import { SCENE_SETTINGS, type SceneSetting, type Theme } from '../types/script';
import charactersSource from './proceduralCharacters.ts?raw';
import worldSource from './proceduralWorld.ts?raw';

const ASPECTS = [
  { aspectRatio: '9:16', width: 1080, height: 1920 },
  { aspectRatio: '16:9', width: 1920, height: 1080 },
  { aspectRatio: '4:5', width: 1080, height: 1350 },
  { aspectRatio: '1:1', width: 1080, height: 1080 },
] as const;

const THEMES: Theme[] = ['dark_gold', 'neon', 'clean_light'];

interface MockContext {
  ctx: Parameters<typeof drawProceduralWorld>[0];
  opCount: () => number;
}

function createMockContext(): MockContext {
  let ops = 0;
  const gradient = { addColorStop: () => undefined };
  const target: Record<string, unknown> = {
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    measureText: (text: string) => ({ width: String(text).length * 10 }),
  };
  const ctx = new Proxy(target, {
    get(obj, prop: string | symbol) {
      if (!(prop in obj)) {
        obj[prop as string] = () => {
          ops += 1;
        };
      }
      return obj[prop as string];
    },
    set(obj, prop: string | symbol, value) {
      obj[prop as string] = value;
      return true;
    },
  }) as unknown as MockContext['ctx'];
  return { ctx, opCount: () => ops };
}

function buildScript(style: string, overrides: Record<string, unknown> = {}) {
  return {
    title: 'Stickman validation script',
    aspectRatio: '9:16',
    style,
    theme: 'dark_gold',
    bgmMood: 'upbeat',
    voiceDirection: 'Punchy comic energy.',
    ...overrides,
    scenes: [
      {
        id: 1,
        type: 'hook',
        narration: 'A stickman punches the deadline boss and celebrates.',
        visualPrompt: 'Ink stickman duel on a glowing stage',
        camera: 'punch_zoom_in',
        transition: 'flash_cut',
        sfx: 'punch',
        overlayText: 'BOOM!',
        ...((overrides.scene as Record<string, unknown>) ?? {}),
      },
    ],
  };
}

function buildSyncedScene(
  action: (typeof CHARACTER_ACTIONS)[number],
  emotion: (typeof CHARACTER_EMOTIONS)[number],
  accessory: StickmanAccessory,
  setting: SceneSetting,
): SyncedScene {
  return {
    id: 1,
    type: 'hook',
    narration: 'A stickman acts out the beat.',
    visualPrompt: 'Stickman studio stage',
    camera: 'punch_zoom_in',
    transition: 'flash_cut',
    sfx: 'pop',
    overlayText: null,
    setting,
    characters: [
      {
        id: 'hero',
        role: 'hero',
        emotion,
        action,
        stickmanAccessory: accessory,
        speechBubble: 'GO!',
      },
    ],
    startSec: 0,
    endSec: 3,
    words: [],
  };
}

describe('stickman schema aliases & actions', () => {
  it('normalizes stickman style aliases to the canonical style', () => {
    for (const alias of ['stickman', 'stick_man', 'stick_figures', 'stick-figure']) {
      const parsed = MasterScriptSchema.safeParse(buildScript(alias));
      expect(parsed.success, `style alias ${alias} rejected`).toBe(true);
      if (parsed.success) {
        expect(parsed.data.style).toBe('stick_figure');
      }
    }
  });

  it('accepts every action and stickman accessory', () => {
    const scene = {
      characters: CHARACTER_ACTIONS.map((action, index) => ({
        id: `actor-${index}`,
        role: 'performer',
        action,
        stickmanAccessory: STICKMAN_ACCESSORIES[index % STICKMAN_ACCESSORIES.length],
      })),
    };
    const parsed = MasterScriptSchema.safeParse(buildScript('stick_figure', { scene }));
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      const slots = parsed.data.scenes[0].characters ?? [];
      expect(slots).toHaveLength(CHARACTER_ACTIONS.length);
      expect(slots.map((slot) => slot.action)).toEqual([...CHARACTER_ACTIONS]);
    }
  });

  it('maps legacy action aliases onto the new kinematic actions', () => {
    const scene = {
      characters: [
        { id: 'a', action: 'attack' },
        { id: 'b', action: 'jump' },
        { id: 'c', action: 'confused' },
        { id: 'd', action: 'face_palm' },
      ],
    };
    const parsed = MasterScriptSchema.safeParse(buildScript('stickman', { scene }));
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.scenes[0].characters?.map((slot) => slot.action)).toEqual([
        'fight',
        'celebrate',
        'shrug',
        'facepalm',
      ]);
    }
  });

  it('infers role accessories with explicit values winning', () => {
    expect(resolveStickmanAccessory('class teacher')).toBe('pointer_stick');
    expect(resolveStickmanAccessory('startup boss')).toBe('tie');
    expect(resolveStickmanAccessory('king of the hill')).toBe('crown');
    expect(resolveStickmanAccessory('masked villain')).toBe('horns');
    expect(resolveStickmanAccessory('nerdy scientist')).toBe('glasses');
    expect(resolveStickmanAccessory('street fighter')).toBe('headband');
    expect(resolveStickmanAccessory('everyday hero')).toBe('cape');
    expect(resolveStickmanAccessory('teacher', 'none')).toBe('none');
    expect(resolveStickmanAccessory('teacher', 'horns')).toBe('horns');
  });
});

describe('stickman renderer coverage', () => {
  it('renders every emotion × action × theme × aspect ratio without throwing', () => {
    for (const aspect of ASPECTS) {
      const scale = Math.min(aspect.width, aspect.height) / 1080;
      for (const theme of THEMES) {
        for (const emotion of CHARACTER_EMOTIONS) {
          for (const action of CHARACTER_ACTIONS) {
            const { ctx, opCount } = createMockContext();
            drawProceduralCharacters(ctx, {
              width: aspect.width,
              height: aspect.height,
              scale,
              scene: buildSyncedScene(action, emotion, 'none', 'office'),
              style: 'stick_figure' as VisualStyle,
              theme,
              timeSec: 1.7,
              localTimeSec: 0.8,
              isSpeaking: true,
              actingMode: 'script_only',
              characterSeed: 42,
            });
            expect(opCount(), `${aspect.aspectRatio} ${theme} ${emotion} ${action}`).toBeGreaterThan(10);
          }
        }
      }
    }
  });

  it('renders every accessory and scene setting on both light and dark stages', () => {
    for (const theme of ['clean_light', 'dark_gold'] as Theme[]) {
      for (const setting of SCENE_SETTINGS) {
        for (const accessory of STICKMAN_ACCESSORIES) {
          const { ctx, opCount } = createMockContext();
          const scene = buildSyncedScene('dodge', 'surprised', accessory, setting);
          drawProceduralWorld(ctx, {
            width: 1080,
            height: 1920,
            scale: 1,
            scene,
            style: 'stick_figure',
            theme,
            timeSec: 2.3,
            localTimeSec: 1,
            sceneProgress: 0.5,
            cameraOffsetXFrac: 0,
            cameraZoom: 1,
          });
          drawProceduralCharacters(ctx, {
            width: 1080,
            height: 1920,
            scale: 1,
            scene,
            style: 'stick_figure',
            theme,
            timeSec: 2.3,
            localTimeSec: 1,
            isSpeaking: true,
            actingMode: 'script_only',
            characterSeed: 7,
          });
          expect(opCount(), `${theme} ${setting} ${accessory}`).toBeGreaterThan(10);
        }
      }
    }
  });
});

describe('stickman render purity', () => {
  it('keeps render modules free of DOM globals', () => {
    const domPattern = /\b(window|document|HTMLElement|SVGElement)\b/;
    expect(domPattern.test(charactersSource)).toBe(false);
    expect(domPattern.test(worldSource)).toBe(false);
  });
});
