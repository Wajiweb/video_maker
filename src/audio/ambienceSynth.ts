import type { AmbienceKind, AmbienceSegment } from './ambience';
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

/**
 * Schedules deterministic ambience beds for merged scene segments, with a
 * 0.4 s crossfade at every boundary.
 */
export function scheduleProceduralAmbience(
  ctx: BaseAudioContext,
  destination: AudioNode,
  segments: readonly AmbienceSegment[],
  totalDurationSec: number,
): void {
  if (segments.length === 0 || totalDurationSec <= 0) {
    return;
  }

  for (const segment of segments) {
    const startSec = Math.max(0, segment.startSec);
    const endSec = Math.min(totalDurationSec, segment.endSec);
    const lengthSec = endSec - startSec;
    if (lengthSec < 0.05) {
      continue;
    }
    const recipe = RECIPES[segment.kind];
    const fadeSec = Math.min(0.4, lengthSec / 2);

    const segGain = ctx.createGain();
    segGain.gain.setValueAtTime(0.0001, startSec);
    segGain.gain.linearRampToValueAtTime(recipe.gain, startSec + fadeSec);
    segGain.gain.setValueAtTime(recipe.gain, endSec - fadeSec);
    segGain.gain.linearRampToValueAtTime(0.0001, endSec);
    segGain.connect(destination);

    const bed = ctx.createBufferSource();
    bed.buffer = createBedBuffer(ctx, segment.kind, recipe.color);
    bed.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = recipe.filter;
    filter.frequency.setValueAtTime(recipe.freq, startSec);
    filter.Q.setValueAtTime(recipe.q, startSec);
    bed.connect(filter);
    filter.connect(segGain);
    bed.start(startSec);
    bed.stop(endSec);

    if (recipe.wobbleDepth > 0) {
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(recipe.wobbleHz, startSec);
      lfoGain.gain.setValueAtTime(recipe.gain * recipe.wobbleDepth, startSec);
      lfo.connect(lfoGain);
      lfoGain.connect(segGain.gain);
      lfo.start(startSec);
      lfo.stop(endSec);
    }

    if (recipe.hum) {
      const hum = ctx.createOscillator();
      const humGain = ctx.createGain();
      hum.type = 'sine';
      hum.frequency.setValueAtTime(recipe.hum.freq, startSec);
      humGain.gain.setValueAtTime(recipe.hum.gain, startSec);
      hum.connect(humGain);
      humGain.connect(segGain);
      hum.start(startSec);
      hum.stop(endSec);
    }

    if (recipe.chirp) {
      const chirp = recipe.chirp;
      const jitter = createNoise(hashString(`chirp:${segment.kind}`));
      const stepSec = 1 / chirp.rateHz;
      for (let t = startSec + stepSec * 0.5; t < endSec - chirp.durSec; t += stepSec) {
        const at = t + (jitter() * 0.5 + 0.5) * stepSec * 0.6;
        if (at >= endSec - chirp.durSec) {
          break;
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
