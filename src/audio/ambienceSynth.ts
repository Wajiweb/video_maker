import type { AmbienceKind, AmbienceSegment } from './ambience';
import { toContextTime, type ScheduleWindow } from './bedRenderer';
import { createNoise, createNoiseData, hashString, type NoiseColor } from './noise';

type FilterKind = 'lowpass' | 'bandpass' | 'highpass';

interface ChirpSpec {
  rateHz: number;
  freq: number;
  gain: number;
  durSec: number;
}

interface AmbienceRecipe {
  color: NoiseColor;
  filter: FilterKind;
  freq: number;
  q: number;
  gain: number;
  wobbleHz: number;
  wobbleDepth: number;
  chirp: ChirpSpec | null;
  hum: { freq: number; gain: number } | null;
}

const RECIPES: Record<AmbienceKind, AmbienceRecipe> = {
  rain: {
    color: 'white',
    filter: 'bandpass',
    freq: 2600,
    q: 0.5,
    gain: 0.34,
    wobbleHz: 0.3,
    wobbleDepth: 0.15,
    chirp: null,
    hum: null,
  },
  wind: {
    color: 'brown',
    filter: 'bandpass',
    freq: 420,
    q: 1.2,
    gain: 0.5,
    wobbleHz: 0.2,
    wobbleDepth: 0.5,
    chirp: null,
    hum: null,
  },
  city: {
    color: 'pink',
    filter: 'lowpass',
    freq: 1800,
    q: 0.7,
    gain: 0.34,
    wobbleHz: 0.1,
    wobbleDepth: 0.2,
    chirp: null,
    hum: null,
  },
  forest_birds: {
    color: 'pink',
    filter: 'lowpass',
    freq: 3000,
    q: 0.7,
    gain: 0.2,
    wobbleHz: 0.25,
    wobbleDepth: 0.2,
    chirp: { rateHz: 1.2, freq: 2600, gain: 0.05, durSec: 0.09 },
    hum: null,
  },
  room_tone: {
    color: 'brown',
    filter: 'lowpass',
    freq: 300,
    q: 0.7,
    gain: 0.28,
    wobbleHz: 0.05,
    wobbleDepth: 0.1,
    chirp: null,
    hum: null,
  },
  ocean: {
    color: 'pink',
    filter: 'lowpass',
    freq: 900,
    q: 0.7,
    gain: 0.4,
    wobbleHz: 0.12,
    wobbleDepth: 0.6,
    chirp: null,
    hum: null,
  },
  fire: {
    color: 'brown',
    filter: 'bandpass',
    freq: 900,
    q: 0.8,
    gain: 0.32,
    wobbleHz: 0.4,
    wobbleDepth: 0.25,
    chirp: { rateHz: 6, freq: 1800, gain: 0.04, durSec: 0.03 },
    hum: null,
  },
  crowd: {
    color: 'pink',
    filter: 'bandpass',
    freq: 700,
    q: 0.7,
    gain: 0.36,
    wobbleHz: 0.4,
    wobbleDepth: 0.3,
    chirp: null,
    hum: null,
  },
  night_crickets: {
    color: 'white',
    filter: 'highpass',
    freq: 4000,
    q: 0.7,
    gain: 0.1,
    wobbleHz: 0.15,
    wobbleDepth: 0.2,
    chirp: { rateHz: 8, freq: 4200, gain: 0.04, durSec: 0.04 },
    hum: null,
  },
  market: {
    color: 'pink',
    filter: 'bandpass',
    freq: 1000,
    q: 0.6,
    gain: 0.34,
    wobbleHz: 0.5,
    wobbleDepth: 0.35,
    chirp: null,
    hum: null,
  },
  office_hum: {
    color: 'brown',
    filter: 'lowpass',
    freq: 500,
    q: 0.7,
    gain: 0.26,
    wobbleHz: 0.08,
    wobbleDepth: 0.1,
    chirp: null,
    hum: { freq: 60, gain: 0.04 },
  },
  hospital: {
    color: 'brown',
    filter: 'lowpass',
    freq: 600,
    q: 0.7,
    gain: 0.22,
    wobbleHz: 0.1,
    wobbleDepth: 0.1,
    chirp: { rateHz: 0.8, freq: 1000, gain: 0.035, durSec: 0.12 },
    hum: { freq: 50, gain: 0.03 },
  },
  classroom: {
    color: 'pink',
    filter: 'bandpass',
    freq: 1200,
    q: 0.5,
    gain: 0.26,
    wobbleHz: 0.6,
    wobbleDepth: 0.3,
    chirp: null,
    hum: null,
  },
  stadium: {
    color: 'pink',
    filter: 'bandpass',
    freq: 500,
    q: 0.5,
    gain: 0.42,
    wobbleHz: 0.25,
    wobbleDepth: 0.4,
    chirp: null,
    hum: null,
  },
  traffic: {
    color: 'brown',
    filter: 'lowpass',
    freq: 700,
    q: 0.7,
    gain: 0.4,
    wobbleHz: 0.15,
    wobbleDepth: 0.35,
    chirp: null,
    hum: null,
  },
  machine: {
    color: 'brown',
    filter: 'lowpass',
    freq: 250,
    q: 0.7,
    gain: 0.34,
    wobbleHz: 0.5,
    wobbleDepth: 0.15,
    chirp: null,
    hum: { freq: 120, gain: 0.05 },
  },
  // Steady flowing water over a shallow bed.
  river: {
    color: 'pink',
    filter: 'bandpass',
    freq: 1200,
    q: 0.6,
    gain: 0.26,
    wobbleHz: 0.35,
    wobbleDepth: 0.25,
    chirp: null,
    hum: null,
  },
  // Broadband roar of a falling mass of water.
  waterfall: {
    color: 'pink',
    filter: 'bandpass',
    freq: 1600,
    q: 0.4,
    gain: 0.42,
    wobbleHz: 0.25,
    wobbleDepth: 0.12,
    chirp: null,
    hum: null,
  },
  // Near-silent stone interior punctuated by falling drops.
  drip: {
    color: 'brown',
    filter: 'lowpass',
    freq: 400,
    q: 0.7,
    gain: 0.2,
    wobbleHz: 0.05,
    wobbleDepth: 0.1,
    chirp: { rateHz: 1.5, freq: 900, gain: 0.05, durSec: 0.06 },
    hum: null,
  },
  // Slow molten rumble with thick bubbling.
  lava: {
    color: 'brown',
    filter: 'lowpass',
    freq: 220,
    q: 0.9,
    gain: 0.36,
    wobbleHz: 0.6,
    wobbleDepth: 0.3,
    chirp: { rateHz: 3, freq: 260, gain: 0.06, durSec: 0.14 },
    hum: { freq: 48, gain: 0.04 },
  },
  // Narrow, whistling cold wind over open ice.
  arctic_wind: {
    color: 'pink',
    filter: 'bandpass',
    freq: 700,
    q: 2.2,
    gain: 0.34,
    wobbleHz: 0.15,
    wobbleDepth: 0.5,
    chirp: null,
    hum: null,
  },
  // Engine/reactor drone with an occasional console blip.
  sci_fi: {
    color: 'brown',
    filter: 'lowpass',
    freq: 350,
    q: 0.7,
    gain: 0.24,
    wobbleHz: 0.2,
    wobbleDepth: 0.2,
    chirp: { rateHz: 0.5, freq: 1400, gain: 0.03, durSec: 0.2 },
    hum: { freq: 90, gain: 0.05 },
  },
  // Airless deep drone for vacuum and bottomless voids.
  void_drone: {
    color: 'brown',
    filter: 'lowpass',
    freq: 160,
    q: 0.7,
    gain: 0.3,
    wobbleHz: 0.07,
    wobbleDepth: 0.35,
    chirp: null,
    hum: { freq: 55, gain: 0.05 },
  },
  // Low murmur inside a large reverberant hall.
  hall: {
    color: 'pink',
    filter: 'bandpass',
    freq: 600,
    q: 0.8,
    gain: 0.22,
    wobbleHz: 0.2,
    wobbleDepth: 0.2,
    chirp: null,
    hum: null,
  },
  // Hushed sanctum air with a rare, long-decaying bell.
  temple: {
    color: 'pink',
    filter: 'lowpass',
    freq: 1400,
    q: 0.7,
    gain: 0.16,
    wobbleHz: 0.08,
    wobbleDepth: 0.15,
    chirp: { rateHz: 0.35, freq: 880, gain: 0.05, durSec: 0.5 },
    hum: { freq: 110, gain: 0.03 },
  },
  // Urban bed carrying an electrical mains hum.
  neon_city: {
    color: 'pink',
    filter: 'lowpass',
    freq: 1600,
    q: 0.7,
    gain: 0.3,
    wobbleHz: 0.12,
    wobbleDepth: 0.2,
    chirp: null,
    hum: { freq: 100, gain: 0.04 },
  },
  // Distant low rumble with the odd far-off thump.
  battlefield: {
    color: 'brown',
    filter: 'lowpass',
    freq: 320,
    q: 0.7,
    gain: 0.34,
    wobbleHz: 0.3,
    wobbleDepth: 0.3,
    chirp: { rateHz: 0.8, freq: 140, gain: 0.06, durSec: 0.25 },
    hum: null,
  },
  // Dense canopy: bright air with fast, busy calls.
  jungle: {
    color: 'pink',
    filter: 'bandpass',
    freq: 2000,
    q: 0.6,
    gain: 0.22,
    wobbleHz: 0.3,
    wobbleDepth: 0.25,
    chirp: { rateHz: 3, freq: 1900, gain: 0.045, durSec: 0.07 },
    hum: null,
  },
};

const BED_SECONDS = 2;

function createBedBuffer(
  ctx: BaseAudioContext,
  kind: AmbienceKind,
  color: NoiseColor,
): AudioBuffer {
  const sampleRate =
    Number.isFinite(ctx.sampleRate) && ctx.sampleRate > 0 ? ctx.sampleRate : 48000;
  const data = createNoiseData(
    hashString(`ambience:${kind}`),
    Math.max(1, Math.floor(sampleRate * BED_SECONDS)),
    color,
  );
  const buffer = ctx.createBuffer(1, data.length, sampleRate);
  buffer.getChannelData(0).set(data);
  return buffer;
}

export interface AmbienceScheduleOptions {
  /**
   * Restricts node creation to one slice of the timeline, for windowed
   * rendering. Only meaningful with `layers: 'chirps'` — the bed layer keeps
   * its noise phase from a full-length render.
   */
  window?: ScheduleWindow;
  /**
   * `bed` schedules the looping noise bed, wobble and hum; `chirps` schedules
   * only the sparse one-shots. Default `all`.
   */
  layers?: 'all' | 'bed' | 'chirps';
}

/** True when any segment would create one-shot chirp nodes. */
export function hasChirpLayer(segments: readonly AmbienceSegment[]): boolean {
  return segments.some((segment) => Boolean(RECIPES[segment.kind]?.chirp));
}

function scheduleSegmentFade(
  param: AudioParam,
  startSec: number,
  fadeSec: number,
  endSec: number,
  peak: number,
  originSec: number,
): void {
  const points: Array<[number, number]> = [
    [startSec, 0.0001],
    [startSec + fadeSec, peak],
    [endSec - fadeSec, peak],
    [endSec, 0.0001],
  ];
  let started = false;
  for (let i = 0; i < points.length; i += 1) {
    const [time, value] = points[i];
    const at = time - originSec;
    if (at < 0) {
      const next = points[i + 1];
      if (!next || next[0] - originSec <= 0) {
        continue;
      }
      const span = next[0] - time;
      const covered = span > 0 ? (originSec - time) / span : 1;
      param.setValueAtTime(value + (next[1] - value) * covered, 0);
      started = true;
      continue;
    }
    if (!started) {
      param.setValueAtTime(value, at);
      started = true;
    } else if (i === 1 || i === 3) {
      param.linearRampToValueAtTime(value, at);
    } else {
      param.setValueAtTime(value, at);
    }
  }
}

/**
 * Schedules deterministic ambience beds for merged scene segments, with a
 * 0.4 s crossfade at every boundary.
 */
export function scheduleProceduralAmbience(
  ctx: BaseAudioContext,
  destination: AudioNode,
  segments: readonly AmbienceSegment[],
  totalDurationSec: number,
  options: AmbienceScheduleOptions = {},
): void {
  if (segments.length === 0 || totalDurationSec <= 0) {
    return;
  }
  const { window, layers = 'all' } = options;
  const originSec = window?.originSec ?? 0;
  const windowEndSec = window
    ? Math.min(totalDurationSec, window.endSec)
    : totalDurationSec;
  const includeBed = layers !== 'chirps';
  const includeChirps = layers !== 'bed';

  for (const segment of segments) {
    const startSec = Math.max(0, segment.startSec);
    const endSec = Math.min(totalDurationSec, segment.endSec);
    const lengthSec = endSec - startSec;
    if (lengthSec < 0.05) {
      continue;
    }
    if (endSec <= originSec || startSec >= windowEndSec) {
      continue;
    }
    const recipe = RECIPES[segment.kind];
    const fadeSec = Math.min(0.4, lengthSec / 2);

    const segGain = ctx.createGain();
    scheduleSegmentFade(segGain.gain, startSec, fadeSec, endSec, recipe.gain, originSec);
    segGain.connect(destination);

    if (includeBed) {
      const bedAt = Math.max(0, startSec - originSec);
      const bedEnd = Math.max(0, endSec - originSec);
      const bed = ctx.createBufferSource();
      bed.buffer = createBedBuffer(ctx, segment.kind, recipe.color);
      bed.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = recipe.filter;
      filter.frequency.setValueAtTime(recipe.freq, bedAt);
      filter.Q.setValueAtTime(recipe.q, bedAt);
      bed.connect(filter);
      filter.connect(segGain);
      bed.start(bedAt);
      bed.stop(bedEnd);

      if (recipe.wobbleDepth > 0) {
        const lfo = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        lfo.type = 'sine';
        lfo.frequency.setValueAtTime(recipe.wobbleHz, bedAt);
        lfoGain.gain.setValueAtTime(recipe.gain * recipe.wobbleDepth, bedAt);
        lfo.connect(lfoGain);
        lfoGain.connect(segGain.gain);
        lfo.start(bedAt);
        lfo.stop(bedEnd);
      }

      if (recipe.hum) {
        const hum = ctx.createOscillator();
        const humGain = ctx.createGain();
        hum.type = 'sine';
        hum.frequency.setValueAtTime(recipe.hum.freq, bedAt);
        humGain.gain.setValueAtTime(recipe.hum.gain, bedAt);
        hum.connect(humGain);
        humGain.connect(segGain);
        hum.start(bedAt);
        hum.stop(bedEnd);
      }
    }

    if (includeChirps && recipe.chirp) {
      const chirp = recipe.chirp;
      const jitter = createNoise(hashString(`chirp:${segment.kind}`));
      const stepSec = 1 / chirp.rateHz;
      for (let t = startSec + stepSec * 0.5; t < endSec - chirp.durSec; t += stepSec) {
        const jittered = t + (jitter() * 0.5 + 0.5) * stepSec * 0.6;
        if (jittered >= endSec - chirp.durSec) {
          break;
        }
        const at = toContextTime(window, jittered);
        if (at === null) {
          continue;
        }
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(chirp.freq, at);
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.linearRampToValueAtTime(chirp.gain, at + 0.006);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + chirp.durSec);
        osc.connect(gain);
        gain.connect(segGain);
        osc.start(at);
        osc.stop(at + chirp.durSec + 0.01);
      }
    }
  }
}
