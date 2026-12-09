import { describe, expect, it } from 'vitest';
import { alignOfflineWordRatio } from '../audio/aligner';
import {
  SAMPLE_4_SCENE_ACTING_SCRIPT,
  SAMPLE_STICKMAN_SCRIPT,
} from '../prompts/masterPrompt';
import type { MasterScript, Theme } from '../types/script';
import type { SyncedScene } from '../types/timeline';
import { renderFrame, type RenderFrameOptions } from './director';

const THEMES: Theme[] = ['dark_gold', 'neon', 'clean_light'];
const EXPORT_FPS = 30;
const EXPORT_FRAME_COUNT = 12;

const KNOWN_METHODS = [
  'arc',
  'arcTo',
  'beginPath',
  'bezierCurveTo',
  'clearRect',
  'clip',
  'closePath',
  'drawImage',
  'ellipse',
  'fill',
  'fillRect',
  'fillText',
  'lineTo',
  'measureText',
  'moveTo',
  'quadraticCurveTo',
  'rect',
  'restore',
  'rotate',
  'roundRect',
  'save',
  'scale',
  'stroke',
  'strokeRect',
  'strokeText',
  'translate',
] as const;

const GRADIENT_FACTORIES = ['createLinearGradient', 'createRadialGradient'] as const;

const unknownProps = new Set<string>();

function serialize(value: unknown): string {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value.toFixed(4) : String(value);
  }
  if (typeof value === 'string' || typeof value === 'boolean') {
    return String(value);
  }
  if (value === null || value === undefined) {
    return String(value);
  }
  return '[object]';
}

interface Recorder {
  ctx: Parameters<typeof renderFrame>[0];
  take: () => string[];
}

const INITIAL_PROP_STATE: Record<string, unknown> = {
  direction: 'ltr',
  fillStyle: '#000000',
  font: '10px sans-serif',
  globalAlpha: 1,
  lineCap: 'butt',
  lineJoin: 'miter',
  lineWidth: 1,
  shadowBlur: 0,
  shadowColor: 'rgba(0, 0, 0, 0)',
  shadowOffsetX: 0,
  shadowOffsetY: 0,
  strokeStyle: '#000000',
  textAlign: 'start',
  textBaseline: 'alphabetic',
};

function createRecorder(): Recorder {
  const ops: string[] = [];
  const methods: Record<string, unknown> = {};
  let state: Record<string, unknown> = { ...INITIAL_PROP_STATE };
  const stack: Array<Record<string, unknown>> = [];

  const makeGradient = (name: string) => (...args: unknown[]) => {
    ops.push(`${name}(${args.map(serialize).join(',')})`);
    return {
      addColorStop: (offset: number, color: string) => {
        ops.push(`addColorStop(${serialize(offset)},${serialize(color)})`);
      },
    };
  };

  for (const name of KNOWN_METHODS) {
    methods[name] = (...args: unknown[]) => {
      ops.push(`${name}(${args.map(serialize).join(',')})`);
      if (name === 'measureText') {
        return { width: String(args[0] ?? '').length * 18 };
      }
      if (name === 'save') {
        stack.push({ ...state });
      }
      if (name === 'restore') {
        const previous = stack.pop();
        if (previous) state = previous;
      }
      return undefined;
    };
  }

  for (const name of GRADIENT_FACTORIES) {
    methods[name] = makeGradient(name);
  }

  const ctx = new Proxy(methods, {
    get(obj, prop: string | symbol) {
      const key = String(prop);
      if (key in obj) {
        return obj[key];
      }
      if (key in state) {
        return state[key];
      }
      unknownProps.add(key);
      obj[key] = (...args: unknown[]) => {
        ops.push(`${key}(${args.map(serialize).join(',')})`);
        return undefined;
      };
      return obj[key];
    },
    set(_obj, prop: string | symbol, value: unknown) {
      const key = String(prop);
      ops.push(`${key}=${serialize(value)}`);
      state[key] = value;
      return true;
    },
  }) as unknown as Parameters<typeof renderFrame>[0];

  return {
    ctx,
    take: () => {
      const out = ops.slice();
      ops.length = 0;
      return out;
    },
  };
}

function buildScenes(script: MasterScript): SyncedScene[] {
  return alignOfflineWordRatio(script.scenes, script.scenes.length * 4);
}

const ENVELOPE_RATE_HZ = 60;

function buildEnvelope(totalSec: number): Float32Array {
  const length = Math.max(2, Math.ceil(totalSec * ENVELOPE_RATE_HZ));
  const data = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    data[i] = 0.5 + 0.5 * Math.sin((i / ENVELOPE_RATE_HZ) * 7.3);
  }
  return data;
}

function buildOptions(script: MasterScript, scenes: SyncedScene[], theme: Theme): RenderFrameOptions {
  const totalSec = scenes.length > 0 ? scenes[scenes.length - 1].endSec : 1;
  return {
    width: 1080,
    height: 1920,
    title: script.title,
    aspectRatio: script.aspectRatio,
    style: script.style,
    theme,
    scenes,
    imagesBySceneId: {},
    visualMode: 'procedural',
    actingMode: 'script_only',
    characterSeed: 7,
    cameraMode: 'director_cuts',
    captionStyle: 'hormozi_pop',
    captionPosition: 'bottom',
    captionScale: 1,
    showProgressBar: true,
    voiceEnvelope: buildEnvelope(totalSec),
    voiceEnvelopeRateHz: ENVELOPE_RATE_HZ,
  };
}

const FIXTURES = [SAMPLE_STICKMAN_SCRIPT, SAMPLE_4_SCENE_ACTING_SCRIPT].map(
  (script) => {
    const scenes = buildScenes(script);
    const totalSec = scenes.length > 0 ? scenes[scenes.length - 1].endSec : 1;
    return { name: script.title, script, scenes, totalSec };
  },
);

function sampleTimes(totalSec: number): number[] {
  const safeTotal = Math.max(0.5, totalSec);
  return [0, safeTotal * 0.15, safeTotal * 0.4, safeTotal * 0.75, safeTotal - 0.1];
}

function renderAt(
  recorder: Recorder,
  timeSec: number,
  options: RenderFrameOptions,
): string[] {
  renderFrame(recorder.ctx, timeSec, options);
  return recorder.take();
}

describe('renderFrame determinism contract', () => {
  it('produces identical op logs for identical inputs', () => {
    for (const fixture of FIXTURES) {
      for (const theme of THEMES) {
        const options = buildOptions(fixture.script, fixture.scenes, theme);
        for (const timeSec of sampleTimes(fixture.totalSec)) {
          const first = renderAt(createRecorder(), timeSec, options);
          const second = renderAt(createRecorder(), timeSec, options);
          expect(second, `${fixture.name}/${theme}@${timeSec}`).toEqual(first);
          expect(first.length).toBeGreaterThan(10);
        }
      }
    }
  });

  it('is seek invariant: a frame rendered after another frame matches a cold render', () => {
    for (const fixture of FIXTURES) {
      for (const theme of THEMES) {
        const options = buildOptions(fixture.script, fixture.scenes, theme);
        const target = Math.min(3.2, fixture.totalSec - 0.1);
        const other = Math.min(9.9, fixture.totalSec - 0.05);

        const cold = renderAt(createRecorder(), target, options);

        const warmRecorder = createRecorder();
        renderAt(warmRecorder, other, options);
        const warm = renderAt(warmRecorder, target, options);

        expect(warm, `${fixture.name}/${theme} seek`).toEqual(cold);
      }
    }
  });

  it('is export-order invariant: forward and reverse frame sequences match', () => {
    for (const fixture of FIXTURES) {
      for (const theme of THEMES) {
        const options = buildOptions(fixture.script, fixture.scenes, theme);
        const frameCount = Math.min(
          EXPORT_FRAME_COUNT,
          Math.max(2, Math.floor(fixture.totalSec * EXPORT_FPS)),
        );

        const forwardRecorder = createRecorder();
        const forward: string[][] = [];
        for (let i = 0; i < frameCount; i += 1) {
          forward.push(renderAt(forwardRecorder, i / EXPORT_FPS, options));
        }

        const reverseRecorder = createRecorder();
        const reverse: string[][] = [];
        for (let i = frameCount - 1; i >= 0; i -= 1) {
          reverse.push(renderAt(reverseRecorder, i / EXPORT_FPS, options));
        }

        expect(reverse.reverse(), `${fixture.name}/${theme} order`).toEqual(forward);
      }
    }
  });

  it('closes the mouth when the voice envelope is silent inside a word window', () => {
    const fixture = FIXTURES[0];
    const base = buildOptions(fixture.script, fixture.scenes, 'dark_gold');
    const word = fixture.scenes[0].words[0];
    const timeSec = (word.startSec + word.endSec) / 2;
    const length = Math.ceil(fixture.totalSec * ENVELOPE_RATE_HZ) + 2;

    const loud = renderAt(createRecorder(), timeSec, {
      ...base,
      voiceEnvelope: new Float32Array(length).fill(1),
      voiceEnvelopeRateHz: ENVELOPE_RATE_HZ,
    });
    const silent = renderAt(createRecorder(), timeSec, {
      ...base,
      voiceEnvelope: new Float32Array(length),
      voiceEnvelopeRateHz: ENVELOPE_RATE_HZ,
    });

    expect(loud).not.toEqual(silent);
  });

  it('touches no canvas API outside the known stub surface', () => {
    expect([...unknownProps].sort()).toEqual([]);
  });
});
