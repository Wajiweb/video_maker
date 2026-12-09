import type { BgmMood } from '../types/script';
import { createNoiseData, hashString } from './noise';

type ToneType = 'sine' | 'triangle' | 'square' | 'sawtooth';
type FilterKind = 'lowpass' | 'bandpass' | 'highpass';

interface PadSpec {
  types: ReadonlyArray<ToneType>;
  gain: number;
  spread: number;
  attackSec: number;
  sustain: boolean;
}

interface BassSpec {
  type: ToneType;
  gain: number;
  beats: ReadonlyArray<number>;
}

interface KickSpec {
  beats: ReadonlyArray<number>;
  gain: number;
  fromHz: number;
  toHz: number;
  durSec: number;
}

interface HitSpec {
  beats: ReadonlyArray<number>;
  gain: number;
}

interface ArpSpec {
  stepsPerBeat: number;
  order: ReadonlyArray<number>;
  type: ToneType;
  gain: number;
  noteSec: number;
}

interface BgmPattern {
  bpm: number;
  beatsPerBar: number;
  chords: ReadonlyArray<ReadonlyArray<number>>;
  pad: PadSpec | null;
  bass: BassSpec | null;
  kick: KickSpec | null;
  hat: HitSpec | null;
  snare: HitSpec | null;
  arp: ArpSpec | null;
  filterHz: readonly [number, number];
  swing: number;
}

const BGM_PATTERNS: Record<Exclude<BgmMood, 'none'>, BgmPattern> = {
  suspense: {
    bpm: 60,
    beatsPerBar: 4,
    chords: [[55, 82.41]],
    pad: {
      types: ['sawtooth', 'triangle'],
      gain: 0.22,
      spread: 0,
      attackSec: 0.05,
      sustain: true,
    },
    bass: null,
    kick: { beats: [0, 1, 2, 3], gain: 0.24, fromHz: 65, toHz: 42, durSec: 0.35 },
    hat: null,
    snare: null,
    arp: null,
    filterHz: [340, 340],
    swing: 0,
  },
  upbeat: {
    bpm: 120,
    beatsPerBar: 4,
    chords: [
      [130.81, 196.0, 261.63],
      [146.83, 220.0, 293.66],
      [174.61, 261.63, 349.23],
      [196.0, 246.94, 293.66],
    ],
    pad: null,
    bass: null,
    kick: null,
    hat: { beats: [0, 1, 2, 3], gain: 0.05 },
    snare: null,
    arp: {
      stepsPerBeat: 1,
      order: [0, 1, 2, 0],
      type: 'triangle',
      gain: 0.2,
      noteSec: 0.45,
    },
    filterHz: [1200, 1200],
    swing: 0,
  },
  calm: {
    bpm: 60,
    beatsPerBar: 4,
    chords: [[130.81, 196.0, 246.94, 329.63]],
    pad: {
      types: ['sine'],
      gain: 0.09,
      spread: 0.35,
      attackSec: 0.05,
      sustain: true,
    },
    bass: null,
    kick: null,
    hat: null,
    snare: null,
    arp: null,
    filterHz: [650, 650],
    swing: 0,
  },
  lofi: {
    bpm: 84,
    beatsPerBar: 4,
    chords: [
      [220.0, 261.63, 329.63, 392.0],
      [174.61, 220.0, 261.63, 329.63],
      [261.63, 329.63, 392.0, 493.88],
      [196.0, 246.94, 293.66, 329.63],
    ],
    pad: {
      types: ['triangle'],
      gain: 0.05,
      spread: 0.2,
      attackSec: 0.12,
      sustain: true,
    },
    bass: { type: 'sine', gain: 0.16, beats: [0, 2] },
    kick: { beats: [0, 2.5], gain: 0.2, fromHz: 110, toHz: 45, durSec: 0.28 },
    hat: { beats: [0.5, 1.5, 2.5, 3.5], gain: 0.045 },
    snare: { beats: [1, 3], gain: 0.09 },
    arp: {
      stepsPerBeat: 2,
      order: [0, 2, 1, 3, 2, 1, 0, 2],
      type: 'triangle',
      gain: 0.07,
      noteSec: 0.3,
    },
    filterHz: [900, 1500],
    swing: 0.18,
  },
  cinematic: {
    bpm: 70,
    beatsPerBar: 4,
    chords: [
      [110.0, 164.81, 220.0],
      [87.31, 130.81, 174.61],
      [130.81, 196.0, 261.63],
      [98.0, 146.83, 196.0],
    ],
    pad: {
      types: ['sawtooth'],
      gain: 0.07,
      spread: 0.3,
      attackSec: 0.6,
      sustain: true,
    },
    bass: { type: 'sine', gain: 0.18, beats: [0] },
    kick: { beats: [0], gain: 0.3, fromHz: 100, toHz: 38, durSec: 0.5 },
    hat: null,
    snare: null,
    arp: {
      stepsPerBeat: 1,
      order: [0, 1, 2, 1],
      type: 'triangle',
      gain: 0.05,
      noteSec: 0.6,
    },
    filterHz: [420, 1700],
    swing: 0,
  },
  comic: {
    bpm: 132,
    beatsPerBar: 4,
    chords: [
      [261.63, 329.63, 392.0],
      [349.23, 440.0, 523.25],
      [392.0, 493.88, 587.33],
      [261.63, 329.63, 392.0],
    ],
    pad: null,
    bass: { type: 'square', gain: 0.07, beats: [0, 1, 2, 3] },
    kick: { beats: [0, 2], gain: 0.22, fromHz: 130, toHz: 50, durSec: 0.22 },
    hat: { beats: [0.5, 1.5, 2.5, 3.5], gain: 0.05 },
    snare: { beats: [1, 3], gain: 0.1 },
    arp: {
      stepsPerBeat: 2,
      order: [0, 1, 2, 1, 0, 2, 1, 2],
      type: 'square',
      gain: 0.05,
      noteSec: 0.16,
    },
    filterHz: [1800, 2600],
    swing: 0,
  },
  documentary: {
    bpm: 90,
    beatsPerBar: 4,
    chords: [
      [220.0, 261.63, 329.63],
      [164.81, 196.0, 246.94],
      [174.61, 220.0, 261.63],
      [196.0, 246.94, 293.66],
    ],
    pad: {
      types: ['sine'],
      gain: 0.04,
      spread: 0.3,
      attackSec: 0.3,
      sustain: true,
    },
    bass: { type: 'sine', gain: 0.12, beats: [0, 2] },
    kick: null,
    hat: null,
    snare: null,
    arp: {
      stepsPerBeat: 2,
      order: [0, 1, 2, 1, 0, 1, 2, 1],
      type: 'triangle',
      gain: 0.08,
      noteSec: 0.4,
    },
    filterHz: [700, 1200],
    swing: 0,
  },
};

const NOISE_CACHE = new Map<number, Float32Array>();

function getNoiseData(sampleRate: number): Float32Array {
  const cached = NOISE_CACHE.get(sampleRate);
  if (cached) {
    return cached;
  }
  const data = createNoiseData(
    hashString('bgm-percussion'),
    Math.max(1, Math.floor(sampleRate)),
  );
  NOISE_CACHE.set(sampleRate, data);
  return data;
}

function scheduleTone(
  ctx: BaseAudioContext,
  destination: AudioNode,
  type: ToneType,
  freq: number,
  startSec: number,
  durSec: number,
  peakGain: number,
  attackSec: number,
  sustain: boolean,
): void {
  if (durSec <= 0.01) {
    return;
  }
  const stopSec = startSec + durSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, startSec);

  const attack = Math.min(attackSec, durSec * 0.5);
  gain.gain.setValueAtTime(0.0001, startSec);
  gain.gain.linearRampToValueAtTime(peakGain, startSec + attack);
  if (sustain) {
    const releaseStart = Math.max(startSec + attack, stopSec - 0.06);
    gain.gain.setValueAtTime(peakGain, releaseStart);
    gain.gain.linearRampToValueAtTime(0.0001, stopSec);
  } else {
    gain.gain.exponentialRampToValueAtTime(0.0001, stopSec);
  }

  osc.connect(gain);
  gain.connect(destination);
  osc.start(startSec);
  osc.stop(stopSec + 0.02);
}

function scheduleKick(
  ctx: BaseAudioContext,
  destination: AudioNode,
  startSec: number,
  spec: KickSpec,
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(spec.fromHz, startSec);
  osc.frequency.exponentialRampToValueAtTime(
    spec.toHz,
    startSec + spec.durSec * 0.6,
  );
  gain.gain.setValueAtTime(0.0001, startSec);
  gain.gain.linearRampToValueAtTime(spec.gain, startSec + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, startSec + spec.durSec);
  osc.connect(gain);
  gain.connect(destination);
  osc.start(startSec);
  osc.stop(startSec + spec.durSec + 0.02);
}

function scheduleNoiseHit(
  ctx: BaseAudioContext,
  destination: AudioNode,
  buffer: AudioBuffer,
  startSec: number,
  durSec: number,
  peakGain: number,
  filterKind: FilterKind,
  freq: number,
  hitIndex: number,
): void {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = filterKind;
  filter.frequency.setValueAtTime(freq, startSec);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, startSec);
  gain.gain.linearRampToValueAtTime(peakGain, startSec + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, startSec + durSec);
  source.connect(filter);
  filter.connect(gain);
  gain.connect(destination);
  const offset = (hitIndex * 0.013) % Math.max(0.1, buffer.duration - durSec - 0.05);
  source.start(startSec, offset);
  source.stop(startSec + durSec + 0.01);
}

/**
 * Schedules deterministic procedural background music across [0, durationSec].
 * Every mood is a bar/beat pattern: chords per bar, pad, bass, kick, hat,
 * snare and arp, with a per-bar lowpass sweep.
 */
export function scheduleProceduralBgm(
  ctx: BaseAudioContext,
  destination: AudioNode,
  mood: BgmMood,
  durationSec: number,
): void {
  if (mood === 'none' || durationSec <= 0) {
    return;
  }
  const pattern = BGM_PATTERNS[mood];
  const beatSec = 60 / pattern.bpm;
  const barSec = beatSec * pattern.beatsPerBar;

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.connect(destination);

  let noiseBuffer: AudioBuffer | null = null;
  const getNoiseBuffer = (): AudioBuffer => {
    if (!noiseBuffer) {
      const sampleRate =
        Number.isFinite(ctx.sampleRate) && ctx.sampleRate > 0
          ? ctx.sampleRate
          : 48000;
      const data = getNoiseData(sampleRate);
      noiseBuffer = ctx.createBuffer(1, data.length, sampleRate);
      noiseBuffer.getChannelData(0).set(data);
    }
    return noiseBuffer;
  };

  let hitIndex = 0;
  const barCount = Math.ceil(durationSec / barSec);

  for (let bar = 0; bar < barCount; bar += 1) {
    const barStart = bar * barSec;
    if (barStart >= durationSec) {
      break;
    }
    const barEnd = Math.min(durationSec, barStart + barSec);
    const chord = pattern.chords[bar % pattern.chords.length];
    const timeAt = (beat: number): number => barStart + beat * beatSec;

    filter.frequency.setValueAtTime(pattern.filterHz[0], barStart);
    filter.frequency.linearRampToValueAtTime(pattern.filterHz[1], barEnd);

    if (pattern.pad) {
      const pad = pattern.pad;
      chord.forEach((freq, idx) => {
        scheduleTone(
          ctx,
          filter,
          pad.types[idx % pad.types.length],
          freq,
          barStart,
          barEnd - barStart,
          pad.gain / (idx * pad.spread + 1),
          pad.attackSec,
          pad.sustain,
        );
      });
    }

    if (pattern.bass) {
      const bass = pattern.bass;
      for (const beat of bass.beats) {
        const t = timeAt(beat);
        if (t >= durationSec) continue;
        scheduleTone(
          ctx,
          filter,
          bass.type,
          chord[0] / 2,
          t,
          Math.min(beatSec * 0.9, durationSec - t),
          bass.gain,
          0.01,
          false,
        );
      }
    }

    if (pattern.arp) {
      const arp = pattern.arp;
      const steps = arp.stepsPerBeat * pattern.beatsPerBar;
      const stepSec = beatSec / arp.stepsPerBeat;
      for (let step = 0; step < steps; step += 1) {
        const swing = step % 2 === 1 ? pattern.swing * stepSec : 0;
        const t = barStart + step * stepSec + swing;
        if (t >= durationSec) break;
        const noteIndex = arp.order[step % arp.order.length] % chord.length;
        scheduleTone(
          ctx,
          filter,
          arp.type,
          chord[noteIndex],
          t,
          Math.min(arp.noteSec, durationSec - t),
          arp.gain,
          0.012,
          false,
        );
      }
    }

    if (pattern.kick) {
      const kick = pattern.kick;
      for (const beat of kick.beats) {
        const t = timeAt(beat);
        if (t >= durationSec) continue;
        scheduleKick(ctx, destination, t, kick);
      }
    }

    if (pattern.hat) {
      const hat = pattern.hat;
      for (const beat of hat.beats) {
        const t = timeAt(beat);
        if (t >= durationSec) continue;
        hitIndex += 1;
        scheduleNoiseHit(
          ctx,
          destination,
          getNoiseBuffer(),
          t,
          0.06,
          hat.gain,
          'highpass',
          7000,
          hitIndex,
        );
      }
    }

    if (pattern.snare) {
      const snare = pattern.snare;
      for (const beat of snare.beats) {
        const t = timeAt(beat);
        if (t >= durationSec) continue;
        hitIndex += 1;
        scheduleNoiseHit(
          ctx,
          destination,
          getNoiseBuffer(),
          t,
          0.16,
          snare.gain,
          'bandpass',
          1800,
          hitIndex,
        );
      }
    }
  }
}
