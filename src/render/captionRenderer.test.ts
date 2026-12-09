import { describe, expect, it } from 'vitest';
import { SAMPLE_3_SCENE_JSON } from '../prompts/masterPrompt';
import {
  CAPTION_STYLES,
  DEFAULT_CAPTION_SETTINGS,
  MasterScriptSchema,
  resolveCaptionSettings,
  type AspectRatio,
} from '../types/script';
import type { TimedWord } from '../types/timeline';
import {
  drawStyledCaptions,
  type CaptionCanvasContext,
  type CaptionColors,
} from './captionRenderer';

interface MockCanvas {
  ctx: CaptionCanvasContext;
  fillTextCalls: number;
  strokeTextCalls: number;
}

function createMockContext(): MockCanvas {
  const state = { fillTextCalls: 0, strokeTextCalls: 0 };
  const gradient = { addColorStop: () => {} };

  const ctx = {
    save: () => {},
    restore: () => {},
    beginPath: () => {},
    closePath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    arcTo: () => {},
    fill: () => {},
    stroke: () => {},
    fillRect: () => {},
    translate: () => {},
    rotate: () => {},
    scale: () => {},
    fillText: () => {
      state.fillTextCalls += 1;
    },
    strokeText: () => {
      state.strokeTextCalls += 1;
    },
    measureText: (text: string) => ({ width: text.length * 18 }),
    createRadialGradient: () => gradient,
  } as unknown as CaptionCanvasContext;

  return {
    ctx,
    get fillTextCalls() {
      return state.fillTextCalls;
    },
    get strokeTextCalls() {
      return state.strokeTextCalls;
    },
  };
}

const WORDS: TimedWord[] = [
  { word: 'This', startSec: 0, endSec: 0.3 },
  { word: 'is', startSec: 0.3, endSec: 0.6 },
  { word: 'viral', startSec: 0.6, endSec: 0.9 },
];

const COLORS: CaptionColors = {
  text: '#ffffff',
  active: '#fbbf24',
  stroke: '#000000',
  accent: '#f59e0b',
};

const ASPECT_DIMS: Record<AspectRatio, { width: number; height: number }> = {
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
  '4:5': { width: 1080, height: 1350 },
  '1:1': { width: 1080, height: 1080 },
};

describe('drawStyledCaptions', () => {
  it('renders all 7 caption styles across all aspect ratios and positions without throwing', () => {
    for (const captionStyle of CAPTION_STYLES) {
      for (const aspectRatio of Object.keys(ASPECT_DIMS) as AspectRatio[]) {
        for (const captionPosition of ['bottom', 'center', 'top'] as const) {
          const mock = createMockContext();
          const { width, height } = ASPECT_DIMS[aspectRatio];

          expect(() =>
            drawStyledCaptions({
              ctx: mock.ctx,
              words: WORDS,
              activeWordIndex: 1,
              timeSec: 0.45,
              width,
              height,
              aspectRatio,
              visualStyle: 'story_ai',
              captionStyle,
              captionPosition,
              captionScale: 1,
              canvasScale: 0.56,
              theme: 'dark_gold',
              colors: COLORS,
            }),
          ).not.toThrow();

          expect(mock.fillTextCalls).toBeGreaterThan(0);
        }
      }
    }
  });

  it('honors caption scale multipliers without throwing', () => {
    for (const captionScale of [0.5, 1, 1.25, 2]) {
      const mock = createMockContext();
      expect(() =>
        drawStyledCaptions({
          ctx: mock.ctx,
          words: WORDS,
          activeWordIndex: 0,
          timeSec: 0.1,
          width: 1080,
          height: 1920,
          aspectRatio: '9:16',
          visualStyle: 'horror',
          captionStyle: 'comic_burst',
          captionPosition: 'bottom',
          captionScale,
          canvasScale: 0.56,
          theme: 'neon',
          colors: COLORS,
        }),
      ).not.toThrow();
      expect(mock.fillTextCalls).toBeGreaterThan(0);
    }
  });
});

describe('caption schema settings', () => {
  const baseScript = JSON.parse(SAMPLE_3_SCENE_JSON) as Record<string, unknown>;

  it('validates every one of the 7 caption styles', () => {
    for (const captionStyle of CAPTION_STYLES) {
      const parsed = MasterScriptSchema.safeParse({ ...baseScript, captionStyle });
      expect(parsed.success).toBe(true);
    }
  });

  it('defaults to hormozi_pop when caption fields are omitted', () => {
    const parsed = MasterScriptSchema.safeParse(baseScript);
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;

    const resolved = resolveCaptionSettings(parsed.data);
    expect(resolved).toEqual(DEFAULT_CAPTION_SETTINGS);
    expect(resolved.style).toBe('hormozi_pop');
    expect(resolved.position).toBe('bottom');
    expect(resolved.scale).toBe(1);
  });

  it('rejects an invalid caption style or position', () => {
    expect(
      MasterScriptSchema.safeParse({ ...baseScript, captionStyle: 'not_a_style' })
        .success,
    ).toBe(false);
    expect(
      MasterScriptSchema.safeParse({
        ...baseScript,
        captionPosition: 'sideways',
      }).success,
    ).toBe(false);
  });
});
