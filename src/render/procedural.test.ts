import { describe, expect, it } from 'vitest';
import {
  buildInteractiveDirectorPrompt,
  buildLyricalTowerPrompt,
  buildPuzzleMasterPrompt,
  buildViralMasterPrompt,
  DEFAULT_PROMPT_CONFIG,
  SAMPLE_3_SCENE_SCRIPT,
  SAMPLE_4_SCENE_ACTING_JSON,
} from '../prompts/masterPrompt';
import { CORE_VISUAL_STYLES } from '../types/script';
import type { SyncedScene } from '../types/timeline';
import { parseMasterScript } from '../utils/scriptParser';
import {
  computeTotalExportDurationSec,
  END_SCREEN_DURATION_SEC,
  getShotCameraTransform,
} from './director';
import { createSilentPlanarChunks } from './exportUtils';
import {
  getStyleCaptionFont,
  getStyleHeadingFont,
  getStyleSpeechBubbleFont,
  STUDIO_FONT_FAMILIES,
} from './fonts';
import {
  buildCharacterTraits,
  inferCharacterActing,
  resolveSceneCharacters,
} from './proceduralCharacters';
import directorRaw from './director.ts?raw';
import beatTimingRaw from './beatTiming.ts?raw';
import lipSyncRaw from './lipSync.ts?raw';
import motionPhysicsRaw from './motionPhysics.ts?raw';
import proceduralCharactersRaw from './proceduralCharacters.ts?raw';
import proceduralWorldRaw from './proceduralWorld.ts?raw';
import puzzleRendererRaw from './puzzleRenderer.ts?raw';
import roughCanvasRaw from './roughCanvas.ts?raw';
import themePalettesRaw from './themePalettes.ts?raw';
import environmentKitRaw from './environmentKit.ts?raw';
import easingRaw from './easing.ts?raw';
import ikRaw from './ik.ts?raw';
import stageContractRaw from './stageContract.ts?raw';
import skeletonRaw from './skeleton.ts?raw';
import gaitRaw from './gait.ts?raw';
import poseLibraryRaw from './poseLibrary.ts?raw';
import motionPlanRaw from './motionPlan.ts?raw';
import motionMetricsRaw from './motionMetrics.ts?raw';
import characterPartsRaw from './characterParts.ts?raw';
import characterSkinInkRaw from './characterSkinInk.ts?raw';
import characterSkinFlatRaw from './characterSkinFlat.ts?raw';
import characterSkinRoughRaw from './characterSkinRough.ts?raw';
import faceSolverRaw from './faceSolver.ts?raw';
import secondaryMotionRaw from './secondaryMotion.ts?raw';
import { inferSceneSetting, inferSceneWeather } from './proceduralWorld';
import { createRoughGenerator } from './roughCanvas';

const BASE_SYNCED_SCENE: SyncedScene = {
  ...SAMPLE_3_SCENE_SCRIPT.scenes[0],
  startSec: 0,
  endSec: 4,
  words: [],
};

describe('inferSceneSetting & inferSceneWeather', () => {
  it('infers settings accurately from visualPrompt and narration keywords', () => {
    expect(inferSceneSetting('Rainy neon street with tall skyscrapers', '')).toBe(
      'city',
    );
    expect(inferSceneSetting('Pine trees and misty mountain trail', '')).toBe(
      'forest',
    );
    expect(inferSceneSetting('Submarine sonar in deep ocean abyss', '')).toBe(
      'ocean',
    );
    expect(inferSceneSetting('Laptop and monitor on a corporate desk', '')).toBe(
      'office',
    );
    expect(inferSceneSetting('Golden sand dunes in the Sahara desert', '')).toBe(
      'desert',
    );
    expect(inferSceneSetting('Theater spotlight shining on an empty stage', '')).toBe(
      'stage',
    );
    expect(inferSceneSetting('Midnight galaxy stars over dark hills', '')).toBe(
      'night_sky',
    );
    expect(inferSceneSetting('Minimalist purple gradient backdrop', 'Hello')).toBe(
      'abstract',
    );
  });

  it('infers weather from prompt text, style, and setting', () => {
    expect(
      inferSceneWeather('Heavy thunderstorm downpour', '', 'flat_vector', 'city'),
    ).toBe('rain');
    expect(
      inferSceneWeather('Blizzard snow falling over cabin', '', 'flat_vector', 'forest'),
    ).toBe('snow');
    expect(
      inferSceneWeather('Glowing fire embers and ash', '', 'comic', 'abstract'),
    ).toBe('embers');
    expect(
      inferSceneWeather('Quiet hallway', '', 'horror', 'room'),
    ).toBe('fog');
    expect(
      inferSceneWeather('Clear midnight horizon', '', 'paper_cutout', 'night_sky'),
    ).toBe('stars');
  });
});

describe('inferCharacterActing & resolveSceneCharacters', () => {
  it('detects expressive actions and emotions from narration keywords', () => {
    expect(inferCharacterActing('She began to cry with heavy tears.')).toEqual({
      emotion: 'sad',
      action: 'cry',
    });
    expect(inferCharacterActing('They started to run away from the chase!')).toEqual({
      emotion: 'scared',
      action: 'run',
    });
    expect(inferCharacterActing('A warm hug brought them back together.')).toEqual({
      emotion: 'happy',
      action: 'hug',
    });
    expect(inferCharacterActing('He felt furious and angry at the betrayal.')).toEqual({
      emotion: 'angry',
      action: 'point',
    });
    expect(inferCharacterActing('Shocked by the secret reveal!')).toEqual({
      emotion: 'surprised',
      action: 'point',
    });
    expect(inferCharacterActing('How did they win a million in prize money?')).toEqual({
      emotion: 'happy',
      action: 'celebrate',
    });
  });

  it('respects auto, script_only, and off acting modes', () => {
    const hugScene: SyncedScene = {
      ...BASE_SYNCED_SCENE,
      narration: 'They shared a heartfelt hug after years apart.',
    };

    const autoChars = resolveSceneCharacters(hugScene, 'auto');
    expect(autoChars).toHaveLength(2);
    expect(autoChars[0].action).toBe('hug');

    expect(resolveSceneCharacters(hugScene, 'script_only')).toEqual([]);
    expect(resolveSceneCharacters(hugScene, 'off')).toEqual([]);

    const scriptedScene: SyncedScene = {
      ...BASE_SYNCED_SCENE,
      characters: [{ id: 'detective', emotion: 'neutral', action: 'think' }],
    };
    const scripted = resolveSceneCharacters(scriptedScene, 'script_only');
    expect(scripted).toEqual([
      {
        id: 'detective',
        role: undefined,
        emotion: 'neutral',
        action: 'think',
        speechBubble: null,
      },
    ]);
  });
});

describe('buildCharacterTraits determinism', () => {
  it('generates identical traits for the same seed and id, and varies on reroll', () => {
    const a1 = buildCharacterTraits(1, 'hero');
    const a2 = buildCharacterTraits(1, 'hero');
    const b1 = buildCharacterTraits(2, 'hero');
    const c1 = buildCharacterTraits(1, 'villain');

    expect(a1).toEqual(a2);
    expect(a1).not.toEqual(b1);
    expect(a1).not.toEqual(c1);
  });
});

describe('Extended schema & prompt compatibility', () => {
  it('parses paper_cutout scripts with setting, weather, and character slots', () => {
    const payload = JSON.stringify({
      ...SAMPLE_3_SCENE_SCRIPT,
      style: 'paper_cutout',
      scenes: [
        {
          ...SAMPLE_3_SCENE_SCRIPT.scenes[0],
          setting: 'city',
          weather: 'rain',
          characters: [
            { id: 'maya', role: 'host', emotion: 'surprised', action: 'point' },
          ],
        },
      ],
    });

    const res = parseMasterScript(payload);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.script.style).toBe('paper_cutout');
      expect(res.script.scenes[0].setting).toBe('city');
      expect(res.script.scenes[0].weather).toBe('rain');
      expect(res.script.scenes[0].characters?.[0].id).toBe('maya');
    }
  });

  it('includes procedural setting/weather/characters instructions for non-story_ai prompts', () => {
    const prompt = buildViralMasterPrompt({
      ...DEFAULT_PROMPT_CONFIG,
      style: 'paper_cutout',
    });
    expect(prompt).toContain('"setting"');
    expect(prompt).toContain('"weather"');
    expect(prompt).toContain('"characters"');
    expect(prompt).toContain('"shot"');
    expect(prompt).toContain('"speechBubble"');
    expect(prompt).toContain('"endScreen"');
  });

  it('validates whiteboard_sketch, stick_figure, neon_cyber, shot, speechBubble, and 4-scene preset', () => {
    for (const style of ['whiteboard_sketch', 'stick_figure', 'neon_cyber'] as const) {
      const payload = JSON.stringify({
        ...SAMPLE_3_SCENE_SCRIPT,
        style,
        endScreen: { enabled: true, ctaText: 'Subscribe!' },
        scenes: [
          {
            ...SAMPLE_3_SCENE_SCRIPT.scenes[0],
            shot: 'closeup',
            characters: [{ id: 'host', speechBubble: 'LOOK!' }],
          },
        ],
      });
      const res = parseMasterScript(payload);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.script.style).toBe(style);
        expect(res.script.scenes[0].shot).toBe('closeup');
        expect(res.script.scenes[0].characters?.[0].speechBubble).toBe('LOOK!');
        expect(res.script.endScreen?.enabled).toBe(true);
      }
    }

    const actingSample = parseMasterScript(SAMPLE_4_SCENE_ACTING_JSON);
    expect(actingSample.ok).toBe(true);
    if (actingSample.ok) {
      expect(actingSample.script.scenes).toHaveLength(4);
      expect(actingSample.script.endScreen?.ctaText).toBe('Follow for Part 2!');
    }
  });
});

describe('Shot framing, RoughJS determinism, Fonts, and End Screen duration math', () => {
  it('computes distinct shot framing in director_cuts vs continuous drift in slow_zoom', () => {
    const wide = getShotCameraTransform('wide', 'slow_zoom_in', 0.5, 'director_cuts');
    const med = getShotCameraTransform('medium', 'slow_zoom_in', 0.5, 'director_cuts');
    const close = getShotCameraTransform('closeup', 'slow_zoom_in', 0.5, 'director_cuts');
    const split = getShotCameraTransform('split', 'pan_left', 0.2, 'director_cuts');
    const slowZoom = getShotCameraTransform('closeup', 'punch_zoom_in', 0.5, 'slow_zoom');

    expect(wide.scale).toBeLessThan(med.scale);
    expect(close.scale).toBeGreaterThan(med.scale);
    expect(close.offsetYFrac).toBeGreaterThan(0);
    expect(split.scale).toBeGreaterThan(1);
    expect(slowZoom.offsetYFrac).toBe(0);
    expect(slowZoom.scale).toBeCloseTo(1.06, 3);
  });

  it('produces identical RoughJS drawable paths for the same seed', () => {
    const g1 = createRoughGenerator(4242);
    const g2 = createRoughGenerator(4242);
    const g3 = createRoughGenerator(9999);

    const rect1 = g1.rectangle(10, 20, 120, 80, { fill: '#fff', roughness: 1.5 });
    const rect2 = g2.rectangle(10, 20, 120, 80, { fill: '#fff', roughness: 1.5 });
    const rect3 = g3.rectangle(10, 20, 120, 80, { fill: '#fff', roughness: 1.5 });

    expect(rect1.sets).toEqual(rect2.sets);
    expect(rect1.sets).not.toEqual(rect3.sets);
  });

  it('maps styles to bundled Fontsource font stacks', () => {
    expect(getStyleHeadingFont('comic', 48)).toContain(STUDIO_FONT_FAMILIES.bangers);
    expect(getStyleHeadingFont('horror', 48)).toContain(STUDIO_FONT_FAMILIES.creepster);
    expect(getStyleHeadingFont('whiteboard_sketch', 48)).toContain(
      STUDIO_FONT_FAMILIES.patrickHand,
    );
    expect(getStyleHeadingFont('stick_figure', 48)).toContain(
      STUDIO_FONT_FAMILIES.patrickHand,
    );
    expect(getStyleCaptionFont('neon_cyber', 54)).toContain(
      STUDIO_FONT_FAMILIES.montserrat,
    );
    expect(getStyleSpeechBubbleFont('comic', 28)).toContain(
      STUDIO_FONT_FAMILIES.bangers,
    );
  });

  it('adds 2.5s End Screen duration and generates matching silent PCM padding', () => {
    const scenes: SyncedScene[] = [
      { ...BASE_SYNCED_SCENE, startSec: 0, endSec: 5 },
    ];

    expect(computeTotalExportDurationSec(scenes, 4.8, { enabled: false, ctaText: '' })).toBe(5);
    const withEnd = computeTotalExportDurationSec(scenes, 4.8, {
      enabled: true,
      ctaText: 'Follow for Part 2!',
    });
    expect(withEnd).toBe(5 + END_SCREEN_DURATION_SEC);

    const silentChunks = createSilentPlanarChunks(END_SCREEN_DURATION_SEC, 48000, 2, 5);
    const totalSilentFrames = silentChunks.reduce((sum, c) => sum + c.frameCount, 0);
    expect(totalSilentFrames).toBe(Math.round(END_SCREEN_DURATION_SEC * 48000));
    expect(silentChunks[0].timestampSec).toBe(5);
  });
});

describe('10-Mode Prompt Library & Mythology/Cast Extensions', () => {
  it('generates distinct tailored prompts for all 8 core styles plus Interactive Director, Puzzle, and Lyrical prompts', () => {
    const prompts = CORE_VISUAL_STYLES.map((style) =>
      buildViralMasterPrompt({ ...DEFAULT_PROMPT_CONFIG, style }),
    );
    expect(new Set(prompts).size).toBe(8);
    expect(prompts[3].toLowerCase()).toContain('zero-gore');
    expect(prompts[3]).toContain('"lights"');
    expect(prompts[4]).toContain('yellow-chalk highlight circles');
    expect(prompts[6]).toContain('worldBiome');
    expect(prompts[7]).toContain('जानिए अगले भाग में');
    expect(prompts[7]).toContain('agni-baan');

    const chatPrompt = buildInteractiveDirectorPrompt({
      ...DEFAULT_PROMPT_CONFIG,
      style: 'paper_cutout',
    });
    expect(chatPrompt).toContain('IDEAS');
    expect(chatPrompt).toContain('STEP 1');
    expect(chatPrompt).toContain('STEP 3');

    const puzzlePrompt = buildPuzzleMasterPrompt({ revealMode: 'show' });
    expect(puzzlePrompt).toContain('BODMAS');
    expect(puzzlePrompt).toContain('"odd-one-out"');
    expect(puzzlePrompt).toContain('"riddle"');
    expect(puzzlePrompt).toContain('40% Easy');

    const lyricPrompt = buildLyricalTowerPrompt();
    expect(lyricPrompt).toContain('2 to 5 words per row');
    expect(lyricPrompt).toContain('+1.5s');
  });

  it('merges top-level cast deity/species traits into resolveSceneCharacters', () => {
    const mythScene: SyncedScene = {
      ...BASE_SYNCED_SCENE,
      characters: [{ id: 'krishna', emotion: 'happy', action: 'point' }],
    };
    const resolved = resolveSceneCharacters(mythScene, 'script_only', {
      krishna: {
        role: 'charioteer',
        species: 'human',
        arms: 4,
        halo: true,
        aura: '#fbbf24',
        tilak: true,
        crown: true,
      },
    });

    expect(resolved[0].arms).toBe(4);
    expect(resolved[0].halo).toBe(true);
    expect(resolved[0].tilak).toBe(true);
    expect(resolved[0].crown).toBe(true);
    expect(resolved[0].role).toBe('charioteer');
  });

  it('guarantees zero DOM references across all pure OffscreenCanvas render modules', () => {
    const stripComments = (src: string) =>
      src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    const domRegex = /\b(window|document|HTMLElement|SVGElement)\b/;

    const modules: Array<[string, string]> = [
      ['beatTiming.ts', beatTimingRaw],
      ['lipSync.ts', lipSyncRaw],
      ['director.ts', directorRaw],
      ['motionPhysics.ts', motionPhysicsRaw],
      ['proceduralCharacters.ts', proceduralCharactersRaw],
      ['proceduralWorld.ts', proceduralWorldRaw],
      ['puzzleRenderer.ts', puzzleRendererRaw],
      ['roughCanvas.ts', roughCanvasRaw],
      ['themePalettes.ts', themePalettesRaw],
      ['environmentKit.ts', environmentKitRaw],
      ['easing.ts', easingRaw],
      ['ik.ts', ikRaw],
      ['stageContract.ts', stageContractRaw],
      ['skeleton.ts', skeletonRaw],
      ['gait.ts', gaitRaw],
      ['poseLibrary.ts', poseLibraryRaw],
      ['motionPlan.ts', motionPlanRaw],
      ['motionMetrics.ts', motionMetricsRaw],
      ['characterParts.ts', characterPartsRaw],
      ['characterSkinInk.ts', characterSkinInkRaw],
      ['characterSkinFlat.ts', characterSkinFlatRaw],
      ['characterSkinRough.ts', characterSkinRoughRaw],
      ['faceSolver.ts', faceSolverRaw],
      ['secondaryMotion.ts', secondaryMotionRaw],
    ];

    for (const [name, source] of modules) {
      const codeOnly = stripComments(source);
      expect(codeOnly, `DOM token found in ${name}`).not.toMatch(domRegex);
    }
  });
});
