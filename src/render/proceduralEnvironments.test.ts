import { describe, expect, it } from 'vitest';
import { DEFAULT_PROMPT_CONFIG, SAMPLE_3_SCENE_SCRIPT, buildInteractiveDirectorPrompt, buildViralMasterPrompt } from '../prompts/masterPrompt';
import { MasterScriptSchema, KIT_SCENE_SETTINGS, SCENE_SETTINGS, type SceneSetting, type VisualStyle } from '../types/script';
import type { SyncedScene } from '../types/timeline';
import { parseMasterScript } from '../utils/scriptParser';
import proceduralWorldRaw from './proceduralWorld.ts?raw';
import {
  drawForegroundParallax,
  drawProceduralWorld,
  inferSceneSetting,
  isExpandedSceneSetting,
} from './proceduralWorld';

const ASPECT_DIMENSIONS = [
  { aspectRatio: '9:16', width: 1080, height: 1920 },
  { aspectRatio: '16:9', width: 1920, height: 1080 },
  { aspectRatio: '4:5', width: 1080, height: 1350 },
  { aspectRatio: '1:1', width: 1080, height: 1080 },
] as const;

const EXPANDED_SETTINGS: SceneSetting[] = [
  'beach',
  'mountain',
  'stadium',
  'market',
  'classroom',
  'night_rooftop',
  'hospital',
  'desert',
  ...KIT_SCENE_SETTINGS,
];

const ENVIRONMENT_STYLES: VisualStyle[] = [
  'flat_vector',
  'comic',
  'paper_cutout',
  'horror',
  'chalkboard',
  'glow_sketch',
  'pixel_art',
  'mythology',
];

const ALIAS_CASES: Array<[string, SceneSetting]> = [
  ['rooftop', 'night_rooftop'],
  ['terrace', 'night_rooftop'],
  ['bazaar', 'market'],
  ['street_market', 'market'],
  ['shop', 'market'],
  ['school', 'classroom'],
  ['lecture_hall', 'classroom'],
  ['arena', 'stadium'],
  ['ground', 'stadium'],
  ['pitch', 'stadium'],
  ['hills', 'mountain'],
  ['peak', 'mountain'],
  ['valley', 'mountain'],
  ['sea', 'beach'],
  ['shore', 'beach'],
  ['clinic', 'hospital'],
  ['ward', 'hospital'],
  ['sand', 'desert'],
  ['dunes', 'desert'],
  ['kitchenette', 'kitchen'],
  ['lab', 'laboratory'],
  ['mandir', 'temple'],
  ['gali', 'alley'],
  ['metro', 'subway'],
  ['dock', 'harbor'],
  ['rainforest', 'jungle'],
  ['gaon', 'village'],
  ['fortress', 'castle'],
  ['prison', 'dungeon'],
  ['lunar_surface', 'moon_surface'],
  ['void', 'abyss'],
];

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
  }) as unknown as Parameters<typeof drawProceduralWorld>[0];

  return { ctx, opCount: () => ops };
}

function buildScript(setting: SceneSetting | string) {
  return {
    ...SAMPLE_3_SCENE_SCRIPT,
    scenes: [{ ...SAMPLE_3_SCENE_SCRIPT.scenes[0], setting }],
  };
}

function buildSyncedScene(setting: SceneSetting): SyncedScene {
  return {
    ...SAMPLE_3_SCENE_SCRIPT.scenes[0],
    setting,
    startSec: 0,
    endSec: 4,
    words: [],
  };
}

describe('expanded scene setting schema & aliases', () => {
  it('accepts every canonical scene setting', () => {
    for (const setting of SCENE_SETTINGS) {
      const res = MasterScriptSchema.safeParse(buildScript(setting));
      expect(res.success, `canonical setting ${setting} rejected`).toBe(true);
      if (res.success) {
        expect(res.data.scenes[0].setting).toBe(setting);
      }
    }
  });

  it('normalizes tolerant LLM aliases onto canonical settings', () => {
    for (const [alias, expected] of ALIAS_CASES) {
      const res = MasterScriptSchema.safeParse(buildScript(alias));
      expect(res.success, `alias ${alias} rejected`).toBe(true);
      if (res.success) {
        expect(res.data.scenes[0].setting, `alias ${alias}`).toBe(expected);
      }
    }
  });

  it('normalizes casing, spaces, and hyphens without breaking canonical ocean', () => {
    const spaced = MasterScriptSchema.safeParse(buildScript('  Street Market '));
    expect(spaced.success).toBe(true);
    if (spaced.success) expect(spaced.data.scenes[0].setting).toBe('market');

    const hyphenated = MasterScriptSchema.safeParse(buildScript('lecture-hall'));
    expect(hyphenated.success).toBe(true);
    if (hyphenated.success) expect(hyphenated.data.scenes[0].setting).toBe('classroom');

    const ocean = MasterScriptSchema.safeParse(buildScript('ocean'));
    expect(ocean.success).toBe(true);
    if (ocean.success) expect(ocean.data.scenes[0].setting).toBe('ocean');

    const parsed = parseMasterScript(JSON.stringify(buildScript('rooftop')));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.script.scenes[0].setting).toBe('night_rooftop');
  });

  it('rejects unknown settings with a helpful message', () => {
    const res = MasterScriptSchema.safeParse(buildScript('volcano_base'));
    expect(res.success).toBe(false);
    if (!res.success) {
      const message = res.error.issues.map((issue) => issue.message).join(' ');
      expect(message).toContain('setting must be one of');
      expect(message).toContain('night_rooftop');
    }
  });

  it('marks only the newly added locations as expanded backdrops', () => {
    for (const setting of EXPANDED_SETTINGS) {
      if (setting === 'desert') continue;
      expect(isExpandedSceneSetting(setting)).toBe(true);
    }
    expect(isExpandedSceneSetting('desert')).toBe(false);
    expect(isExpandedSceneSetting('city')).toBe(false);
  });
});

describe('expanded procedural environment rendering', () => {
  it('infers the new locations from prompt keywords', () => {
    expect(inferSceneSetting('Warm tropical beach with palm trees at sunset', '')).toBe('beach');
    expect(inferSceneSetting('Snow-capped peaks above a misty valley', '')).toBe('mountain');
    expect(inferSceneSetting('Packed stadium under bright floodlights', '')).toBe('stadium');
    expect(inferSceneSetting('Bustling bazaar full of vendor stalls', '')).toBe('market');
    expect(inferSceneSetting('Quiet school classroom with a chalkboard', '')).toBe('classroom');
    expect(inferSceneSetting('Rooftop terrace above the glowing skyline', '')).toBe('night_rooftop');
    expect(inferSceneSetting('Hospital corridor with doctors rushing', '')).toBe('hospital');
    expect(inferSceneSetting('Golden dunes in the desert', '')).toBe('desert');
    // Environment-kit locations
    expect(inferSceneSetting('Bubbling test tubes and a microscope', '')).toBe('laboratory');
    expect(inferSceneSetting('Dusty library with tall bookshelves', '')).toBe('library');
    expect(inferSceneSetting('Judge and jury in a packed courtroom', '')).toBe('courtroom');
    expect(inferSceneSetting('Ancient temple with priests at the altar', '')).toBe('temple');
    expect(inferSceneSetting('Glowing lava pouring from the volcano crater', '')).toBe('volcano');
    expect(inferSceneSetting('Soldiers in a muddy trench on the battlefield', '')).toBe('battlefield');
    expect(inferSceneSetting('Container ship docked at the harbor', '')).toBe('harbor');
    expect(inferSceneSetting('Cyberpunk megacity with holograms', '')).toBe('cyber_city');
    expect(inferSceneSetting('Astronaut walking on the lunar surface', '')).toBe('moon_surface');
    // Backwards-compatible inferences stay intact
    expect(inferSceneSetting('Pine trees and misty mountain trail', '')).toBe('forest');
    expect(inferSceneSetting('Submarine sonar in deep ocean abyss', '')).toBe('ocean');
    expect(inferSceneSetting('Minimalist purple gradient backdrop', 'Hello')).toBe('abstract');
  });

  it('renders every new environment across styles and aspect ratios without throwing', () => {
    for (const setting of EXPANDED_SETTINGS) {
      const scene = buildSyncedScene(setting);
      for (const style of ENVIRONMENT_STYLES) {
        for (const dims of ASPECT_DIMENSIONS) {
          const { ctx, opCount } = createMockContext();
          const opts = {
            width: dims.width,
            height: dims.height,
            scale: Math.min(dims.width, dims.height) / 1080,
            scene,
            style,
            theme: 'dark_gold' as const,
            timeSec: 2.35,
            localTimeSec: 2.35,
            sceneProgress: 0.5,
            cameraOffsetXFrac: 0.12,
            cameraZoom: 1.08,
          };

          expect(
            () => drawProceduralWorld(ctx, opts),
            `${setting}/${style}/${dims.aspectRatio}`,
          ).not.toThrow();
          expect(opCount(), `${setting}/${style}/${dims.aspectRatio} drew nothing`).toBeGreaterThan(0);

          expect(
            () => drawForegroundParallax(ctx, opts),
            `foreground ${setting}/${style}/${dims.aspectRatio}`,
          ).not.toThrow();
        }
      }
    }
  });

  it('is deterministic for repeated frames of the same scene', () => {
    const scene = buildSyncedScene('night_rooftop');
    const opts = {
      width: 1080,
      height: 1920,
      scale: 1,
      scene,
      style: 'flat_vector' as const,
      theme: 'neon' as const,
      timeSec: 1.5,
      localTimeSec: 1.5,
      sceneProgress: 0.4,
      cameraOffsetXFrac: 0.2,
      cameraZoom: 1,
    };

    const first = createMockContext();
    drawProceduralWorld(first.ctx, opts);
    const second = createMockContext();
    drawProceduralWorld(second.ctx, opts);

    expect(second.opCount()).toBe(first.opCount());
  });

  it('keeps proceduralWorld free of DOM globals', () => {
    const stripComments = (src: string) =>
      src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(stripComments(proceduralWorldRaw)).not.toMatch(
      /\b(window|document|HTMLElement|SVGElement)\b/,
    );
  });
});

describe('master prompt exposes expanded locations', () => {
  it('lists every new setting in both master prompts', () => {
    const prompts = [
      buildViralMasterPrompt({ ...DEFAULT_PROMPT_CONFIG, style: 'flat_vector' }),
      buildInteractiveDirectorPrompt({ ...DEFAULT_PROMPT_CONFIG, style: 'flat_vector' }),
    ];

    for (const prompt of prompts) {
      for (const setting of EXPANDED_SETTINGS) {
        expect(prompt).toContain(`"${setting}"`);
      }
      expect(prompt).toContain('MATCH STORY LOCATIONS EXACTLY');
    }
  });
});
