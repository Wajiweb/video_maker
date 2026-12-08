import { describe, expect, it } from 'vitest';
import {
  computeVocalProbabilityCurve,
  findVocalSegments,
} from '../audio/lyricAudio';
import {
  alignLyricsWithViterbi,
  applySyncOffset,
  formatLyricsToLrc,
  parseLyricText,
  type VocalSegmentRange,
} from './lyricParser';


describe('parseLyricText', () => {
  it('parses hundredths, milliseconds, and whole-second timestamps', () => {
    const lines = parseLyricText(
      '[00:10.50]First\n[00:12.345]Second\n[01:05]Third',
      70,
    );

    expect(lines.map((line) => line.text)).toEqual([
      'First',
      'Second',
      'Third',
    ]);
    expect(lines[0].startSec).toBeCloseTo(10.5);
    expect(lines[1].startSec).toBeCloseTo(12.345);
    expect(lines[2].startSec).toBeCloseTo(65);
    expect(lines[0].endSec).toBeCloseTo(12.345);
    expect(lines[2].endSec).toBe(70);
  });

  it('strips section headers, metadata tags, and repeat markers', () => {
    const lines = parseLyricText(
      [
        '[ar:Test Artist]',
        '[Verse 1]',
        '[00:01.00]Hello (x2)',
        '[Chorus]',
        '[00:03.00][Bridge] World',
        '[00:05.00]',
      ].join('\n'),
      10,
    );

    expect(lines.map((line) => line.text)).toEqual(['Hello', 'World']);
  });

  it('preserves Hindi, Urdu, and Roman scripts', () => {
    const lines = parseLyricText(
      '[00:01.00]तेरे बिना\n[00:03.00]دل کی بات\n[00:05.00]Roman line',
      8,
    );

    expect(lines.map((line) => line.text)).toEqual([
      'तेरे बिना',
      'دل کی بات',
      'Roman line',
    ]);
  });

  it('sorts out-of-order LRC timestamps chronologically', () => {
    const lines = parseLyricText(
      '[00:05.00]Third\n[00:01.00]First\n[00:03.00]Second',
      10,
    );

    expect(lines.map((line) => line.text)).toEqual([
      'First',
      'Second',
      'Third',
    ]);
    expect(lines.map((line) => line.id)).toEqual([1, 2, 3]);
  });

  it('distributes untimed plain lyrics evenly across the song', () => {
    const lines = parseLyricText('One\nTwo\nThree', 10);

    expect(lines).toHaveLength(3);
    expect(lines[0].startSec).toBeCloseTo(0.5);
    expect(lines[1].startSec).toBeCloseTo(3.5);
    expect(lines[2].startSec).toBeCloseTo(6.5);
    expect(lines[0].endSec).toBeCloseTo(3.5);
    expect(lines[2].endSec).toBe(10);
  });

  it('ignores empty lines and returns no lines for header-only input', () => {
    expect(parseLyricText('\n[Chorus]\n\n(x2)\n', 10)).toEqual([]);
  });
});

describe('formatLyricsToLrc', () => {
  it('serializes lines as copyable [mm:ss.xx] timestamps', () => {
    const lines = parseLyricText('[00:01.5]Hi\n[01:02.25]Bye', 70);

    expect(formatLyricsToLrc(lines)).toBe('[00:01.50] Hi\n[01:02.25] Bye');
  });
});

describe('parseLyricText instrumental handling', () => {
  it('clamps a timestamped line instead of stretching it across an instrumental solo', () => {
    const lines = parseLyricText(
      '[00:01.00]Hello world\n[00:14.00]After the solo',
      20,
    );

    // 2 words -> 1.56s natural length, +1.0s slack, starting at 1.0s.
    expect(lines[0].endSec).toBeCloseTo(3.56, 5);
    expect(lines[1].startSec - lines[0].endSec).toBeGreaterThanOrEqual(2.5);
  });

  it('stops the final line at the end of the vocal regions when segments are known', () => {
    const segments: VocalSegmentRange[] = [{ startSec: 0.5, endSec: 6 }];
    const lines = parseLyricText(
      '[00:01.00]Hello\n[00:05.00]Bye',
      30,
      segments,
    );

    expect(lines).toHaveLength(2);
    expect(lines[1].endSec).toBeCloseTo(7.4, 5);
    expect(lines[1].endSec).toBeLessThan(30);
  });

  it('anchors untimed lyrics to vocal regions and skips instrumental breaks', () => {
    const segments: VocalSegmentRange[] = [
      { startSec: 2, endSec: 4 },
      { startSec: 20, endSec: 22 },
    ];
    const lines = parseLyricText('One\nTwo\nThree\nFour', 30, segments);

    expect(lines).toHaveLength(4);
    expect(lines[0].startSec).toBeCloseTo(2, 5);
    expect(lines[1].endSec).toBeLessThanOrEqual(4.001);
    expect(lines[2].startSec).toBeGreaterThanOrEqual(20);
    expect(lines[3].endSec).toBeLessThanOrEqual(22.001);

    for (let index = 1; index < lines.length; index += 1) {
      expect(lines[index].startSec).toBeGreaterThanOrEqual(
        lines[index - 1].endSec - 1e-6,
      );
    }
  });
});

describe('findVocalSegments', () => {
  const FPS = 30;
  const BANDS = 24;

  function buildBandTrack(
    vocalRanges: Array<{ fromSec: number; toSec: number }>,
    durationSec: number,
  ): Float32Array {
    const frames = Math.round(durationSec * FPS);
    const packed = new Float32Array(frames * BANDS);
    for (let frame = 0; frame < frames; frame += 1) {
      const timeSec = frame / FPS;
      const offset = frame * BANDS;
      // Percussion and sub-bass play through vocal and music-only sections.
      packed[offset] = 0.9;
      packed[offset + 1] = 0.75;
      packed[offset + 2] = 0.5;
      packed[offset + 3] = 0.3;
      const singing = vocalRanges.some(
        (range) => timeSec >= range.fromSec && timeSec < range.toSec,
      );
      if (!singing) {
        packed[offset + 10] = 0.05;
        continue;
      }
      for (let band = 6; band <= 16; band += 1) {
        packed[offset + band] = 0.85;
      }
    }
    return packed;
  }

  it('skips the instrumental intro and splits on a long instrumental break', () => {
    const packed = buildBandTrack(
      [
        { fromSec: 3, toSec: 6 },
        { fromSec: 9, toSec: 12 },
      ],
      14,
    );

    const segments = findVocalSegments(packed, FPS, BANDS);

    expect(segments).toHaveLength(2);
    expect(segments[0].startSec).toBeGreaterThan(2.4);
    expect(segments[0].startSec).toBeLessThan(3.6);
    expect(segments[0].endSec).toBeGreaterThan(5.4);
    expect(segments[1].startSec).toBeGreaterThan(8.4);
    expect(segments[1].startSec).toBeLessThan(9.6);
  });

  it('discards snare-length transient bursts', () => {
    const packed = buildBandTrack([{ fromSec: 4, toSec: 4.15 }], 8);
    expect(findVocalSegments(packed, FPS, BANDS)).toEqual([]);
  });

  it('returns no segments for a silent track', () => {
    const silent = new Float32Array(8 * FPS * BANDS);
    expect(findVocalSegments(silent, FPS, BANDS)).toEqual([]);
  });
});

describe('computeVocalProbabilityCurve', () => {
  const FPS = 30;
  const SAMPLE_RATE = 16000;
  const HARMONICS = [300, 600, 900, 1200, 1500, 1800];
  const VOCAL_WINDOWS = [
    { start: 1, end: 2.5 },
    { start: 3.5, end: 5 },
  ];

  interface SynthOptions {
    wideAccompaniment?: boolean;
    percussion?: boolean;
    vocal?: boolean;
    stereo?: boolean;
  }

  function synth(seconds: number, options: SynthOptions): Float32Array[] {
    const length = Math.round(SAMPLE_RATE * seconds);
    const left = new Float32Array(length);
    const right = new Float32Array(length);

    for (let index = 0; index < length; index += 1) {
      const t = index / SAMPLE_RATE;
      const singing =
        options.vocal !== false &&
        VOCAL_WINDOWS.some((w) => t >= w.start && t < w.end);

      let vocal = 0;
      if (singing) {
        // Centred harmonic stack with 4 Hz syllabic amplitude modulation.
        const syllable = 0.15 + 0.85 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 4 * t));
        for (const frequency of HARMONICS) {
          vocal += 0.09 * syllable * Math.sin(2 * Math.PI * frequency * t);
        }
      }

      let accompaniment = 0;
      if (options.wideAccompaniment) {
        accompaniment =
          0.45 * Math.sin(2 * Math.PI * 950 * t) +
          0.35 * Math.sin(2 * Math.PI * 1650 * t);
      }

      let click = 0;
      if (options.percussion) {
        // 20 ms centred broadband-ish click every 0.5 s.
        const phase = t % 0.5;
        if (phase < 0.02) {
          const decay = Math.exp(-phase * 260);
          click =
            0.7 * decay *
            (Math.sin(2 * Math.PI * 2400 * t) +
              (Math.sin(2 * Math.PI * 700 * t) >= 0 ? 0.5 : -0.5));
        }
      }

      if (options.stereo === false) {
        left[index] = vocal + accompaniment + click;
        right[index] = left[index];
      } else {
        // Wide-panned instruments live in the side channel: L = +x, R = -x.
        left[index] = vocal + accompaniment + click;
        right[index] = vocal - accompaniment + click;
      }
    }

    return [left, right];
  }

  function meanBetween(curve: Float32Array, from: number, to: number): number {
    const start = Math.max(0, Math.round(from * FPS));
    const end = Math.min(curve.length, Math.round(to * FPS));
    let sum = 0;
    for (let frame = start; frame < end; frame += 1) {
      sum += curve[frame] ?? 0;
    }
    return sum / Math.max(1, end - start);
  }

  it('detects centred harmonic vocals while cancelling wide-panned accompaniment and percussive spikes', () => {
    const signal = synth(6, {
      wideAccompaniment: true,
      percussion: true,
    });
    const curve = computeVocalProbabilityCurve(signal, SAMPLE_RATE, FPS);
    expect(curve.length).toBe(Math.ceil(6 * FPS));
    expect(Math.max(...curve)).toBeCloseTo(1, 5);
    for (const value of curve) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }

    const vocalMean = meanBetween(curve, 1.3, 2.2);
    const gapMean = meanBetween(curve, 2.7, 3.4);
    const introMean = meanBetween(curve, 0.3, 0.9);

    expect(vocalMean).toBeGreaterThan(0.6);
    expect(gapMean).toBeLessThan(0.2);
    expect(introMean).toBeLessThan(0.2);
    expect(vocalMean).toBeGreaterThan(gapMean * 4);
  });

  it('suppresses centred percussive spikes that survive mid-side isolation', () => {
    const curve = computeVocalProbabilityCurve(
      synth(6, { percussion: true }),
      SAMPLE_RATE,
      FPS,
    );

    // Only drums and wide instruments in the gap: HPSS must kill the spikes.
    expect(meanBetween(curve, 2.7, 3.4)).toBeLessThan(0.2);
    expect(meanBetween(curve, 1.3, 2.2)).toBeGreaterThan(0.6);
  });

  it('does not mistake a wide-panned, vocal-free accompaniment for singing', () => {
    const curve = computeVocalProbabilityCurve(
      synth(6, { vocal: false, wideAccompaniment: true, percussion: true }),
      SAMPLE_RATE,
      FPS,
    );

    expect(Math.max(...curve)).toBeLessThan(0.35);
  });

  it('falls back to the mono channel when no stereo pair is available', () => {
    const [left] = synth(6, { stereo: false, percussion: true });
    const curve = computeVocalProbabilityCurve([left], SAMPLE_RATE, FPS);

    expect(curve.length).toBe(Math.ceil(6 * FPS));
    expect(meanBetween(curve, 1.3, 2.2)).toBeGreaterThan(0.5);
    expect(meanBetween(curve, 2.7, 3.4)).toBeLessThan(0.3);
  });

  it('returns an empty curve for empty input', () => {
    expect(computeVocalProbabilityCurve([], 44100)).toEqual(new Float32Array(0));
  });
});

describe('alignLyricsWithViterbi', () => {
  const FPS = 30;
  const LINES = ['ba da fa', 'ga ha ja', 'ka la ma', 'na pa ra', 'sa ta va'];

  function buildCurve(
    blocks: Array<{ start: number; end: number }>,
    durationSec: number,
  ): Float32Array {
    const frames = Math.round(durationSec * FPS);
    const curve = new Float32Array(frames);
    for (let frame = 0; frame < frames; frame += 1) {
      const timeSec = frame / FPS;
      const singing = blocks.some(
        (block) => timeSec >= block.start && timeSec < block.end,
      );
      curve[frame] = singing
        ? 0.9 + 0.05 * Math.sin(2 * Math.PI * 4 * timeSec)
        : 0;
    }
    return curve;
  }

  it('stretches every line for a slow singer (~0.9 s per syllable) and skips the intro', () => {
    const blocks = LINES.map((_, index) => ({
      start: 3 + index * 3.1,
      end: 3 + index * 3.1 + 2.7,
    }));
    const lines = alignLyricsWithViterbi(LINES, buildCurve(blocks, 20), FPS, 20);

    expect(lines).toHaveLength(LINES.length);
    lines.forEach((line, index) => {
      const duration = line.endSec - line.startSec;
      expect(duration).toBeGreaterThan(2.4);
      expect(duration).toBeLessThan(3);
      expect(Math.abs(line.startSec - blocks[index].start)).toBeLessThan(0.25);
    });
    expect(lines[0].startSec).toBeGreaterThan(2.8);
    for (let index = 1; index < lines.length; index += 1) {
      expect(lines[index].startSec).toBeGreaterThanOrEqual(
        lines[index - 1].endSec - 1e-6,
      );
    }
  });

  it('compresses every line for a fast singer (~0.22 s per syllable)', () => {
    const blocks = LINES.map((_, index) => ({
      start: 2 + index * 0.96,
      end: 2 + index * 0.96 + 0.66,
    }));
    const lines = alignLyricsWithViterbi(LINES, buildCurve(blocks, 12), FPS, 12);

    expect(lines).toHaveLength(LINES.length);
    const durations = lines.map((line) => line.endSec - line.startSec);
    const average = durations.reduce((sum, value) => sum + value, 0) / durations.length;

    expect(average).toBeGreaterThan(0.5);
    expect(average).toBeLessThan(0.8);
    durations.forEach((duration) => {
      expect(duration).toBeGreaterThan(0.45);
      expect(duration).toBeLessThan(0.85);
    });
    expect(lines[0].startSec).toBeGreaterThan(1.8);
  });

  it('skips a mid-song instrumental solo between sung lines', () => {
    const blocks = [
      ...LINES.slice(0, 3).map((_, index) => ({
        start: 2 + index * 2,
        end: 2 + index * 2 + 1.6,
      })),
      ...LINES.slice(3).map((_, index) => ({
        start: 12.5 + index * 2,
        end: 12.5 + index * 2 + 1.6,
      })),
    ];
    const lines = alignLyricsWithViterbi(LINES, buildCurve(blocks, 20), FPS, 20);

    expect(lines).toHaveLength(LINES.length);
    expect(lines[3].startSec).toBeGreaterThan(12.2);
    expect(lines[2].endSec).toBeLessThan(8.2);

    // No lyric line may sit inside the solo.
    let soloCovered = 0;
    for (const line of lines) {
      const from = Math.max(8.4, line.startSec);
      const to = Math.min(12.2, line.endSec);
      if (to > from) soloCovered += to - from;
    }
    expect(soloCovered).toBeLessThan(0.5);
  });

  it('returns no lines when there is no vocal evidence at all', () => {
    const silent = new Float32Array(10 * FPS);
    const lines = alignLyricsWithViterbi(LINES, silent, FPS, 10);
    expect(lines).toHaveLength(LINES.length);
    // Falls back to even distribution instead of collapsing to zero length.
    expect(lines[0].endSec).toBeGreaterThan(lines[0].startSec);
  });

  it('auto-runs the aligner for untimed lyrics when a vocal curve is supplied', () => {
    const blocks = LINES.map((_, index) => ({
      start: 3 + index * 3.1,
      end: 3 + index * 3.1 + 2.7,
    }));
    const parsed = parseLyricText(
      LINES.join('\n'),
      20,
      undefined,
      buildCurve(blocks, 20),
      FPS,
    );

    expect(parsed).toHaveLength(LINES.length);
    expect(parsed[0].startSec).toBeGreaterThan(2.8);
    expect(parsed[4].endSec).toBeGreaterThan(15.5);
  });
});

describe('applySyncOffset', () => {
  it('shifts timings without mutating the source lines', () => {
    const lines = parseLyricText('[00:02.00]Hi\n[00:04.00]There', 10);
    const shifted = applySyncOffset(lines, -0.5, 10);

    expect(shifted[0].startSec).toBeCloseTo(1.5, 5);
    expect(shifted[1].startSec).toBeCloseTo(3.5, 5);
    expect(lines[0].startSec).toBeCloseTo(2, 5);
    expect(lines[1].startSec).toBeCloseTo(4, 5);
  });

  it('clamps shifted timings to the song bounds', () => {
    const lines = parseLyricText('[00:02.00]Hi\n[00:04.00]There', 10);

    const early = applySyncOffset(lines, -9, 10);
    expect(early[0].startSec).toBe(0);
    expect(early[1].startSec).toBe(0);

    const late = applySyncOffset(lines, 9, 10);
    expect(late[1].endSec).toBeLessThanOrEqual(10);
    expect(late[1].startSec).toBeLessThanOrEqual(10);
  });
});
