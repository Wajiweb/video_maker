import { describe, expect, it } from 'vitest';
import { extractAudioBandsPerFrame, getFrameBands } from '../audio/lyricAudio';
import type { LyricProject } from '../types/lyric';
import lyricRendererSource from './lyricRenderer.ts?raw';
import { renderLyricFrame } from './lyricRenderer';

const SAMPLE_RATE = 24000;
const FRAME_COUNT = 30;
const BAND_COUNT = 24;

function createSinePcm(frequencyHz: number, durationSec: number): Float32Array {
  const length = Math.floor(SAMPLE_RATE * durationSec);
  const pcm = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    pcm[i] = Math.sin((2 * Math.PI * frequencyHz * i) / SAMPLE_RATE);
  }
  return pcm;
}

interface RecordingContext {
  ctx: Parameters<typeof renderLyricFrame>[0];
  texts: string[];
}

function createRecordingContext(): RecordingContext {
  const texts: string[] = [];
  const gradient = { addColorStop: () => undefined };
  const target: Record<string, unknown> = {
    fillText: (text: string) => {
      texts.push(String(text));
    },
    measureText: (text: string) => ({ width: String(text).length * 10 }),
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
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
  }) as unknown as Parameters<typeof renderLyricFrame>[0];

  return { ctx, texts };
}

describe('extractAudioBandsPerFrame', () => {
  it('packs deterministic normalized 30 FPS bands', () => {
    const pcm = createSinePcm(80, 1);
    const bands = extractAudioBandsPerFrame(
      pcm,
      SAMPLE_RATE,
      FRAME_COUNT,
      BAND_COUNT,
    );

    expect(bands).toHaveLength(FRAME_COUNT * BAND_COUNT);
    expect(Array.from(bands).every((value) => value >= 0 && value <= 1)).toBe(
      true,
    );
    expect(Math.max(...Array.from(bands))).toBeGreaterThan(0.2);

    const repeat = extractAudioBandsPerFrame(
      pcm,
      SAMPLE_RATE,
      FRAME_COUNT,
      BAND_COUNT,
    );
    expect(repeat).toEqual(bands);
  });

  it('reacts more strongly to bass than treble for a low-frequency tone', () => {
    const pcm = createSinePcm(80, 1);
    const bands = extractAudioBandsPerFrame(
      pcm,
      SAMPLE_RATE,
      FRAME_COUNT,
      BAND_COUNT,
    );
    const frame = getFrameBands(bands, 10, BAND_COUNT);
    const bassEnergy = Math.max(...Array.from(frame.slice(0, 8)));
    const trebleEnergy = Math.max(...Array.from(frame.slice(16)));

    expect(bassEnergy).toBeGreaterThan(trebleEnergy);
  });

  it('returns zeros for silent PCM', () => {
    const bands = extractAudioBandsPerFrame(
      new Float32Array(SAMPLE_RATE),
      SAMPLE_RATE,
      FRAME_COUNT,
      BAND_COUNT,
    );
    expect(Array.from(bands).every((value) => value === 0)).toBe(true);
  });
});

describe('getFrameBands', () => {
  it('returns zero-filled slices for out-of-bounds frames', () => {
    const bands = new Float32Array(FRAME_COUNT * BAND_COUNT).fill(0.5);
    expect(Array.from(getFrameBands(bands, -1, BAND_COUNT))).toEqual(
      new Array(BAND_COUNT).fill(0),
    );
    expect(Array.from(getFrameBands(bands, 9999, BAND_COUNT))).toEqual(
      new Array(BAND_COUNT).fill(0),
    );
  });

  it('zero-fills a partially available trailing frame', () => {
    const bands = new Float32Array(BAND_COUNT + 3).fill(1);
    const frame = getFrameBands(bands, 1, BAND_COUNT);
    expect(frame).toHaveLength(BAND_COUNT);
    expect(frame[0]).toBe(1);
    expect(frame[2]).toBe(1);
    expect(frame[3]).toBe(0);
  });
});

describe('renderLyricFrame', () => {
  const project: LyricProject = {
    title: 'Test Tower',
    artist: 'Unit Artist',
    aspectRatio: '9:16',
    theme: 'neon_night',
    songDurationSec: 6,
    fps: 30,
    lines: [
      { id: 1, text: 'First line', startSec: 0.5, endSec: 2 },
      { id: 2, text: 'दूसरी पंक्ति', startSec: 2.5, endSec: 4 },
      { id: 3, text: 'آخری سطر', startSec: 4.5, endSec: 6 },
    ],
  };

  it('renders without any DOM globals', () => {
    const { ctx } = createRecordingContext();
    const bands = new Float32Array(BAND_COUNT).fill(0.4);

    expect(() =>
      renderLyricFrame(ctx, project, 3, bands, 1080, 1920),
    ).not.toThrow();
  });

  it('contains no browser-global or DOM-element references in source', () => {
    expect(lyricRendererSource).not.toMatch(/\bwindow\b/);
    expect(lyricRendererSource).not.toMatch(/\bdocument\b/);
    expect(lyricRendererSource).not.toMatch(/\bHTMLElement\b/);
    expect(lyricRendererSource).not.toMatch(/\bSVGElement\b/);
  });
});

describe('renderLyricFrame playback states', () => {
  const introProject: LyricProject = {
    title: 'Intro Park',
    aspectRatio: '9:16',
    theme: 'neon_night',
    songDurationSec: 12,
    fps: 30,
    lines: [
      { id: 1, text: 'First sung line', startSec: 4, endSec: 6 },
      { id: 2, text: 'Second sung line', startSec: 9, endSec: 11 },
    ],
  };

  const bands = () => new Float32Array(BAND_COUNT).fill(0.5);

  it('parks the tower with a musical cue before the first vocal line', () => {
    const { ctx, texts } = createRecordingContext();
    renderLyricFrame(ctx, introProject, 2, bands(), 1080, 1920);

    expect(texts).toContain('♪');
  });

  it('sings the active line and hides the intro cue', () => {
    const { ctx, texts } = createRecordingContext();
    renderLyricFrame(ctx, introProject, 5, bands(), 1080, 1920);

    expect(texts).toContain('First sung line');
    expect(texts).not.toContain('♪');
  });

  it('settles between lines during an instrumental interlude without the intro cue', () => {
    const { ctx, texts } = createRecordingContext();
    renderLyricFrame(ctx, introProject, 7.5, bands(), 1080, 1920);

    expect(texts).not.toContain('♪');
  });

  it('applies syncOffsetSec before choosing the playback state', () => {
    const shifted: LyricProject = { ...introProject, syncOffsetSec: 4 };
    const { ctx, texts } = createRecordingContext();
    // Wall-clock 5s minus a +4s offset is still inside the instrumental intro.
    renderLyricFrame(ctx, shifted, 5, bands(), 1080, 1920);

    expect(texts).toContain('♪');
  });
});
