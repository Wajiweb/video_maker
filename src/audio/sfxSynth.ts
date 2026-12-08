import type { BgmMood, SfxType } from '../types/script';

export type ExtendedSfxType = SfxType | 'tick';

type Waveform = 'sine' | 'triangle' | 'square' | 'saw';

const DEFAULT_SAMPLE_RATE = 48000;
const SFX_CACHE = new Map<string, Float32Array>();

function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function createNoise(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state / 0xffffffff) * 2 - 1;
  };
}

function createBuffer(sampleRate: number, durationSec: number): Float32Array {
  return new Float32Array(Math.max(1, Math.ceil(sampleRate * durationSec)));
}

function waveSample(waveform: Waveform, phase: number): number {
  switch (waveform) {
    case 'triangle':
      return (2 / Math.PI) * Math.asin(Math.sin(phase));
    case 'square':
      return Math.sin(phase) >= 0 ? 1 : -1;
    case 'saw':
      return 2 * ((phase / (Math.PI * 2)) % 1) - 1;
    default:
      return Math.sin(phase);
  }
}

interface ToneOptions {
  startSec?: number;
  durationSec: number;
  freqStart: number;
  freqEnd?: number;
  amp: number;
  waveform?: Waveform;
  attackSec?: number;
  decaySec?: number;
  phase?: number;
}

function addTone(
  buffer: Float32Array,
  sampleRate: number,
  options: ToneOptions,
): void {
  const {
    startSec = 0,
    durationSec,
    freqStart,
    freqEnd,
    amp,
    waveform = 'sine',
    attackSec = 0.005,
    decaySec = Math.max(0.01, durationSec / 3),
    phase = 0,
  } = options;

  const start = Math.max(0, Math.floor(startSec * sampleRate));
  const count = Math.min(
    buffer.length - start,
    Math.max(1, Math.ceil(durationSec * sampleRate)),
  );
  if (count <= 0) return;

  let currentPhase = phase;
  for (let i = 0; i < count; i += 1) {
    const t = i / sampleRate;
    const progress = count > 1 ? i / (count - 1) : 0;
    const frequency =
      freqEnd && freqEnd > 0 && freqStart > 0
        ? freqStart * Math.pow(freqEnd / freqStart, progress)
        : freqStart;
    currentPhase += (Math.PI * 2 * frequency) / sampleRate;
    const attack = attackSec > 0 ? Math.min(1, t / attackSec) : 1;
    const decay = decaySec > 0 ? Math.exp(-t / decaySec) : 1;
    buffer[start + i] +=
      waveSample(waveform, currentPhase) * amp * attack * decay;
  }
}

interface FmToneOptions {
  startSec?: number;
  durationSec: number;
  carrierHz: number;
  modHz: number;
  modDepth: number;
  amp: number;
  attackSec?: number;
  decaySec?: number;
  waveform?: Waveform;
}

function addFmTone(
  buffer: Float32Array,
  sampleRate: number,
  options: FmToneOptions,
): void {
  const {
    startSec = 0,
    durationSec,
    carrierHz,
    modHz,
    modDepth,
    amp,
    attackSec = 0.005,
    decaySec = Math.max(0.01, durationSec / 3),
    waveform = 'sine',
  } = options;

  const start = Math.max(0, Math.floor(startSec * sampleRate));
  const count = Math.min(
    buffer.length - start,
    Math.max(1, Math.ceil(durationSec * sampleRate)),
  );
  if (count <= 0) return;

  let carrierPhase = 0;
  let modPhase = 0;
  for (let i = 0; i < count; i += 1) {
    const t = i / sampleRate;
    carrierPhase += (Math.PI * 2 * carrierHz) / sampleRate;
    modPhase += (Math.PI * 2 * modHz) / sampleRate;
    const modulation = Math.sin(modPhase) * modDepth;
    const attack = attackSec > 0 ? Math.min(1, t / attackSec) : 1;
    const decay = decaySec > 0 ? Math.exp(-t / decaySec) : 1;
    buffer[start + i] +=
      waveSample(waveform, carrierPhase + modulation) * amp * attack * decay;
  }
}

interface NoiseSweepOptions {
  startSec?: number;
  durationSec: number;
  amp: number;
  startFreq: number;
  endFreq: number;
  q?: number;
  attackSec?: number;
  decaySec?: number;
  seed?: number;
}

function addNoiseSweep(
  buffer: Float32Array,
  sampleRate: number,
  options: NoiseSweepOptions,
): void {
  const {
    startSec = 0,
    durationSec,
    amp,
    startFreq,
    endFreq,
    q = 1.4,
    attackSec = 0.008,
    decaySec = Math.max(0.01, durationSec * 0.45),
    seed = 0x1337beef,
  } = options;

  const start = Math.max(0, Math.floor(startSec * sampleRate));
  const count = Math.min(
    buffer.length - start,
    Math.max(1, Math.ceil(durationSec * sampleRate)),
  );
  if (count <= 0) return;

  const noise = createNoise(seed);
  const damping = 1 / Math.max(0.5, q);
  let low = 0;
  let band = 0;

  for (let i = 0; i < count; i += 1) {
    const t = i / sampleRate;
    const progress = count > 1 ? i / (count - 1) : 0;
    const cutoff = Math.max(
      20,
      Math.min(
        sampleRate * 0.45,
        startFreq * Math.pow(Math.max(1, endFreq) / Math.max(1, startFreq), progress),
      ),
    );
    const f = Math.min(
      1.8,
      Math.max(0.001, 2 * Math.sin((Math.PI * cutoff) / sampleRate)),
    );
    low += f * band;
    const high = noise() - low - damping * band;
    band += f * high;
    const attack = attackSec > 0 ? Math.min(1, t / attackSec) : 1;
    const decay = decaySec > 0 ? Math.exp(-t / decaySec) : 1;
    buffer[start + i] += band * amp * attack * decay;
  }
}

interface RumbleOptions {
  startSec?: number;
  durationSec: number;
  amp: number;
  cutoffHz: number;
  decaySec?: number;
  seed?: number;
}

function addRumble(
  buffer: Float32Array,
  sampleRate: number,
  options: RumbleOptions,
): void {
  const {
    startSec = 0,
    durationSec,
    amp,
    cutoffHz,
    decaySec = Math.max(0.01, durationSec * 0.55),
    seed = 0x51ed270b,
  } = options;

  const start = Math.max(0, Math.floor(startSec * sampleRate));
  const count = Math.min(
    buffer.length - start,
    Math.max(1, Math.ceil(durationSec * sampleRate)),
  );
  if (count <= 0) return;

  const noise = createNoise(seed);
  const alpha = 1 - Math.exp((-Math.PI * 2 * cutoffHz) / sampleRate);
  let low = 0;
  for (let i = 0; i < count; i += 1) {
    const t = i / sampleRate;
    low += alpha * (noise() - low);
    const decay = decaySec > 0 ? Math.exp(-t / decaySec) : 1;
    buffer[start + i] += low * amp * decay;
  }
}

function addImpact(
  buffer: Float32Array,
  sampleRate: number,
  options: {
    startSec?: number;
    subStart: number;
    subEnd: number;
    durationSec: number;
    subAmp: number;
    noiseAmp: number;
    noiseStart: number;
    noiseEnd: number;
    seed: number;
  },
): void {
  const {
    startSec = 0,
    subStart,
    subEnd,
    durationSec,
    subAmp,
    noiseAmp,
    noiseStart,
    noiseEnd,
    seed,
  } = options;

  addTone(buffer, sampleRate, {
    startSec,
    durationSec,
    freqStart: subStart,
    freqEnd: subEnd,
    amp: subAmp,
    attackSec: 0.004,
    decaySec: durationSec * 0.38,
  });
  addTone(buffer, sampleRate, {
    startSec,
    durationSec: durationSec * 1.12,
    freqStart: subStart * 0.5,
    freqEnd: subEnd * 0.7,
    amp: subAmp * 0.34,
    attackSec: 0.008,
    decaySec: durationSec * 0.5,
  });
  addNoiseSweep(buffer, sampleRate, {
    startSec,
    durationSec: Math.min(0.34, durationSec),
    amp: noiseAmp,
    startFreq: noiseStart,
    endFreq: noiseEnd,
    q: 0.8,
    attackSec: 0.002,
    decaySec: 0.09,
    seed,
  });
}

function addBell(
  buffer: Float32Array,
  sampleRate: number,
  options: {
    startSec?: number;
    baseFreq: number;
    amp: number;
    durationSec: number;
    ratios?: readonly number[];
    decaySec?: number;
  },
): void {
  const {
    startSec = 0,
    baseFreq,
    amp,
    durationSec,
    ratios = [1, 2, 3, 4.2],
    decaySec = Math.max(0.05, durationSec * 0.5),
  } = options;

  ratios.forEach((ratio, index) => {
    addTone(buffer, sampleRate, {
      startSec,
      durationSec: Math.max(0.04, durationSec - index * durationSec * 0.08),
      freqStart: baseFreq * ratio,
      amp: amp / (1 + index * 1.35),
      attackSec: 0.005,
      decaySec: decaySec / (1 + index * 0.45),
    });
  });
}

function addArpeggio(
  buffer: Float32Array,
  sampleRate: number,
  options: {
    startSec?: number;
    notes: readonly number[];
    stepSec: number;
    noteDurationSec: number;
    amp: number;
  },
): void {
  const { startSec = 0, notes, stepSec, noteDurationSec, amp } = options;
  notes.forEach((frequency, index) => {
    addTone(buffer, sampleRate, {
      startSec: startSec + index * stepSec,
      durationSec: noteDurationSec,
      freqStart: frequency,
      amp: amp / (1 + index * 0.18),
      attackSec: 0.005,
      decaySec: noteDurationSec * 0.42,
    });
  });
}

function finalizeSfx(
  buffer: Float32Array,
  drive = 1.35,
  targetPeak = 0.86,
): Float32Array {
  let peak = 0;
  for (let i = 0; i < buffer.length; i += 1) {
    const value = Math.tanh(buffer[i] * drive);
    buffer[i] = value;
    const abs = Math.abs(value);
    if (abs > peak) peak = abs;
  }
  if (peak > 1e-6) {
    const scale = targetPeak / peak;
    for (let i = 0; i < buffer.length; i += 1) {
      buffer[i] *= scale;
    }
  }
  return buffer;
}

/**
 * Renders a deterministic, multi-layered procedural foley sample.
 * The returned Float32Array is soft-clipped with Math.tanh and peak-normalized
 * so it can be played through Web Audio or inspected offline without DOM APIs.
 */
export function synthesizeSfx(
  sfx: ExtendedSfxType,
  sampleRate = DEFAULT_SAMPLE_RATE,
): Float32Array {
  if (sfx === 'none') {
    return new Float32Array(0);
  }

  const rate =
    Number.isFinite(sampleRate) && sampleRate > 0
      ? sampleRate
      : DEFAULT_SAMPLE_RATE;
  const cacheKey = `${sfx}:${rate}`;
  const cached = SFX_CACHE.get(cacheKey);
  if (cached) return cached;

  const seed = hashString(sfx);
  let buffer = createBuffer(rate, 0.2);

  switch (sfx) {
    case 'whoosh':
    case 'swoosh':
    case 'whip':
    case 'wingflap':
    case 'arrow': {
      const isWhip = sfx === 'whip';
      const isArrow = sfx === 'arrow';
      const isFlap = sfx === 'wingflap';
      const duration = isWhip
        ? 0.24
        : isArrow
          ? 0.32
          : isFlap
            ? 0.34
            : sfx === 'swoosh'
              ? 0.55
              : 0.42;
      buffer = createBuffer(rate, duration);

      addNoiseSweep(buffer, rate, {
        durationSec: duration,
        amp: isWhip ? 0.8 : 0.62,
        startFreq: isWhip ? 700 : isArrow ? 1400 : 190,
        endFreq: isWhip ? 2400 : isArrow ? 260 : 2200,
        q: isWhip ? 2.4 : 1.6,
        attackSec: 0.006,
        decaySec: duration * 0.44,
        seed,
      });
      addTone(buffer, rate, {
        durationSec: duration * 0.8,
        freqStart: isWhip ? 900 : isArrow ? 760 : 120,
        freqEnd: isWhip ? 320 : isArrow ? 220 : 60,
        amp: 0.09,
        attackSec: 0.01,
        decaySec: duration * 0.42,
      });
      if (isArrow) {
        addTone(buffer, rate, {
          durationSec: 0.18,
          freqStart: 1800,
          freqEnd: 320,
          amp: 0.12,
          attackSec: 0.004,
          decaySec: 0.06,
        });
      }
      if (isFlap) {
        for (let flap = 0; flap < 3; flap += 1) {
          addNoiseSweep(buffer, rate, {
            startSec: flap * 0.095,
            durationSec: 0.075,
            amp: 0.52,
            startFreq: 640,
            endFreq: 180,
            q: 1.5,
            attackSec: 0.004,
            decaySec: 0.035,
            seed: seed + flap * 17,
          });
        }
      }
      break;
    }

    case 'deep_boom':
      buffer = createBuffer(rate, 0.8);
      addImpact(buffer, rate, {
        subStart: 118,
        subEnd: 34,
        durationSec: 0.78,
        subAmp: 0.95,
        noiseAmp: 0.28,
        noiseStart: 2600,
        noiseEnd: 180,
        seed,
      });
      break;

    case 'impact':
      buffer = createBuffer(rate, 0.82);
      addImpact(buffer, rate, {
        subStart: 150,
        subEnd: 30,
        durationSec: 0.8,
        subAmp: 1,
        noiseAmp: 0.62,
        noiseStart: 3200,
        noiseEnd: 220,
        seed,
      });
      break;

    case 'boom':
      buffer = createBuffer(rate, 0.95);
      addImpact(buffer, rate, {
        subStart: 170,
        subEnd: 32,
        durationSec: 0.92,
        subAmp: 1,
        noiseAmp: 0.7,
        noiseStart: 3600,
        noiseEnd: 200,
        seed,
      });
      break;

    case 'explosion':
      buffer = createBuffer(rate, 1.35);
      addImpact(buffer, rate, {
        subStart: 190,
        subEnd: 26,
        durationSec: 1.25,
        subAmp: 1,
        noiseAmp: 0.85,
        noiseStart: 4200,
        noiseEnd: 140,
        seed,
      });
      addRumble(buffer, rate, {
        durationSec: 1.2,
        amp: 0.45,
        cutoffHz: 260,
        seed: seed + 3,
      });
      break;

    case 'punch':
      buffer = createBuffer(rate, 0.3);
      addImpact(buffer, rate, {
        subStart: 185,
        subEnd: 55,
        durationSec: 0.28,
        subAmp: 0.92,
        noiseAmp: 0.72,
        noiseStart: 4600,
        noiseEnd: 620,
        seed,
      });
      addTone(buffer, rate, {
        durationSec: 0.14,
        freqStart: 250,
        freqEnd: 75,
        amp: 0.28,
        attackSec: 0.003,
        decaySec: 0.04,
      });
      break;

    case 'thud':
      buffer = createBuffer(rate, 0.38);
      addImpact(buffer, rate, {
        subStart: 110,
        subEnd: 38,
        durationSec: 0.34,
        subAmp: 0.9,
        noiseAmp: 0.24,
        noiseStart: 900,
        noiseEnd: 160,
        seed,
      });
      break;

    case 'slam':
      buffer = createBuffer(rate, 0.5);
      addImpact(buffer, rate, {
        subStart: 135,
        subEnd: 34,
        durationSec: 0.46,
        subAmp: 0.95,
        noiseAmp: 0.7,
        noiseStart: 3000,
        noiseEnd: 240,
        seed,
      });
      break;

    case 'stab':
      buffer = createBuffer(rate, 0.3);
      addImpact(buffer, rate, {
        subStart: 230,
        subEnd: 60,
        durationSec: 0.26,
        subAmp: 0.7,
        noiseAmp: 0.6,
        noiseStart: 5200,
        noiseEnd: 900,
        seed,
      });
      addBell(buffer, rate, {
        baseFreq: 1320,
        amp: 0.2,
        durationSec: 0.22,
        ratios: [1, 2.7],
      });
      break;

    case 'pop':
      buffer = createBuffer(rate, 0.11);
      addTone(buffer, rate, {
        durationSec: 0.095,
        freqStart: 440,
        freqEnd: 130,
        amp: 0.72,
        attackSec: 0.003,
        decaySec: 0.028,
      });
      addNoiseSweep(buffer, rate, {
        durationSec: 0.025,
        amp: 0.35,
        startFreq: 2800,
        endFreq: 1200,
        q: 2,
        attackSec: 0.001,
        decaySec: 0.008,
        seed,
      });
      break;

    case 'click':
      buffer = createBuffer(rate, 0.04);
      addTone(buffer, rate, {
        durationSec: 0.028,
        freqStart: 1900,
        freqEnd: 900,
        amp: 0.45,
        attackSec: 0.001,
        decaySec: 0.006,
      });
      addNoiseSweep(buffer, rate, {
        durationSec: 0.016,
        amp: 0.45,
        startFreq: 4200,
        endFreq: 1800,
        q: 2.5,
        attackSec: 0.001,
        decaySec: 0.005,
        seed,
      });
      break;

    case 'tick':
      buffer = createBuffer(rate, 0.06);
      addTone(buffer, rate, {
        durationSec: 0.04,
        freqStart: 1380,
        freqEnd: 480,
        amp: 0.4,
        waveform: 'triangle',
        attackSec: 0.001,
        decaySec: 0.009,
      });
      addNoiseSweep(buffer, rate, {
        durationSec: 0.024,
        amp: 0.34,
        startFreq: 3200,
        endFreq: 1600,
        q: 3.2,
        attackSec: 0.001,
        decaySec: 0.006,
        seed,
      });
      break;

    case 'ding':
      buffer = createBuffer(rate, 0.7);
      addBell(buffer, rate, {
        baseFreq: 880,
        amp: 0.55,
        durationSec: 0.62,
        ratios: [1, 1.5, 2],
      });
      break;

    case 'chime':
      buffer = createBuffer(rate, 1.2);
      addBell(buffer, rate, {
        baseFreq: 1046.5,
        amp: 0.46,
        durationSec: 1.15,
        ratios: [1, 2, 3, 4.2],
      });
      break;

    case 'coin':
      buffer = createBuffer(rate, 0.32);
      addBell(buffer, rate, {
        baseFreq: 1760,
        amp: 0.42,
        durationSec: 0.24,
        ratios: [1, 1.33, 2],
      });
      addTone(buffer, rate, {
        durationSec: 0.12,
        freqStart: 2600,
        freqEnd: 1800,
        amp: 0.12,
        attackSec: 0.002,
        decaySec: 0.035,
      });
      break;

    case 'cash':
      buffer = createBuffer(rate, 0.38);
      addNoiseSweep(buffer, rate, {
        durationSec: 0.12,
        amp: 0.42,
        startFreq: 4200,
        endFreq: 1800,
        q: 1.8,
        attackSec: 0.002,
        decaySec: 0.035,
        seed,
      });
      addBell(buffer, rate, {
        baseFreq: 2350,
        amp: 0.36,
        durationSec: 0.28,
        ratios: [1, 1.9, 2.8],
      });
      break;

    case 'bell':
      buffer = createBuffer(rate, 1.5);
      addBell(buffer, rate, {
        baseFreq: 660,
        amp: 0.44,
        durationSec: 1.4,
        ratios: [1, 2, 3, 4.2],
        decaySec: 0.7,
      });
      break;

    case 'temple_bell':
      buffer = createBuffer(rate, 2.1);
      addBell(buffer, rate, {
        baseFreq: 330,
        amp: 0.4,
        durationSec: 2,
        ratios: [1, 2.1, 3.4, 5.1],
        decaySec: 0.9,
      });
      addRumble(buffer, rate, {
        durationSec: 0.8,
        amp: 0.12,
        cutoffHz: 380,
        seed: seed + 5,
      });
      break;

    case 'gong':
      buffer = createBuffer(rate, 2.5);
      addBell(buffer, rate, {
        baseFreq: 110,
        amp: 0.52,
        durationSec: 2.4,
        ratios: [1, 1.7, 2.8, 4.3],
        decaySec: 1.1,
      });
      addRumble(buffer, rate, {
        durationSec: 1.4,
        amp: 0.22,
        cutoffHz: 220,
        seed: seed + 7,
      });
      break;

    case 'success':
      buffer = createBuffer(rate, 0.95);
      addArpeggio(buffer, rate, {
        notes: [523.25, 659.25, 783.99, 1046.5],
        stepSec: 0.1,
        noteDurationSec: 0.5,
        amp: 0.4,
      });
      break;

    case 'levelup':
      buffer = createBuffer(rate, 1.1);
      addArpeggio(buffer, rate, {
        notes: [440, 554.37, 659.25, 880],
        stepSec: 0.1,
        noteDurationSec: 0.6,
        amp: 0.42,
      });
      addBell(buffer, rate, {
        startSec: 0.36,
        baseFreq: 1760,
        amp: 0.2,
        durationSec: 0.5,
        ratios: [1, 1.5],
      });
      break;

    case 'reveal':
      buffer = createBuffer(rate, 1.05);
      addNoiseSweep(buffer, rate, {
        durationSec: 0.6,
        amp: 0.4,
        startFreq: 200,
        endFreq: 3200,
        q: 2.2,
        attackSec: 0.02,
        decaySec: 0.28,
        seed,
      });
      addArpeggio(buffer, rate, {
        startSec: 0.3,
        notes: [523.25, 659.25, 783.99],
        stepSec: 0.02,
        noteDurationSec: 0.65,
        amp: 0.34,
      });
      break;

    case 'shutter':
      buffer = createBuffer(rate, 0.14);
      addNoiseSweep(buffer, rate, {
        durationSec: 0.08,
        amp: 0.55,
        startFreq: 4200,
        endFreq: 900,
        q: 1.4,
        attackSec: 0.001,
        decaySec: 0.025,
        seed,
      });
      addTone(buffer, rate, {
        durationSec: 0.04,
        freqStart: 820,
        freqEnd: 240,
        amp: 0.22,
        attackSec: 0.001,
        decaySec: 0.012,
      });
      break;

    case 'jump':
      buffer = createBuffer(rate, 0.28);
      addTone(buffer, rate, {
        durationSec: 0.22,
        freqStart: 220,
        freqEnd: 660,
        amp: 0.48,
        attackSec: 0.006,
        decaySec: 0.07,
      });
      addNoiseSweep(buffer, rate, {
        durationSec: 0.09,
        amp: 0.22,
        startFreq: 900,
        endFreq: 2600,
        q: 1.6,
        attackSec: 0.002,
        decaySec: 0.03,
        seed,
      });
      break;

    case 'ring':
      buffer = createBuffer(rate, 0.75);
      for (let burst = 0; burst < 2; burst += 1) {
        addTone(buffer, rate, {
          startSec: burst * 0.32,
          durationSec: 0.2,
          freqStart: burst % 2 === 0 ? 440 : 480,
          amp: 0.32,
          waveform: 'triangle',
          attackSec: 0.008,
          decaySec: 0.08,
        });
      }
      break;

    case 'applause':
      buffer = createBuffer(rate, 0.8);
      for (let clap = 0; clap < 12; clap += 1) {
        addNoiseSweep(buffer, rate, {
          startSec: clap * 0.055 + ((clap * 37) % 11) * 0.003,
          durationSec: 0.045,
          amp: 0.18 + ((clap * 13) % 7) * 0.018,
          startFreq: 1400 + ((clap * 29) % 900),
          endFreq: 500,
          q: 1.1,
          attackSec: 0.001,
          decaySec: 0.018,
          seed: seed + clap * 31,
        });
      }
      break;

    case 'riser':
      buffer = createBuffer(rate, 1.22);
      addNoiseSweep(buffer, rate, {
        durationSec: 1.18,
        amp: 0.55,
        startFreq: 160,
        endFreq: 3200,
        q: 3,
        attackSec: 0.05,
        decaySec: 0.65,
        seed,
      });
      addTone(buffer, rate, {
        durationSec: 1.15,
        freqStart: 55,
        freqEnd: 110,
        amp: 0.2,
        attackSec: 0.1,
        decaySec: 0.7,
      });
      break;

    case 'suspense':
      buffer = createBuffer(rate, 1.8);
      addTone(buffer, rate, {
        durationSec: 1.75,
        freqStart: 55,
        amp: 0.24,
        waveform: 'saw',
        attackSec: 0.18,
        decaySec: 1.5,
      });
      addTone(buffer, rate, {
        durationSec: 1.7,
        freqStart: 82.41,
        amp: 0.15,
        waveform: 'triangle',
        attackSec: 0.2,
        decaySec: 1.3,
      });
      addRumble(buffer, rate, {
        durationSec: 1.6,
        amp: 0.12,
        cutoffHz: 180,
        seed: seed + 11,
      });
      break;

    case 'heartbeat':
      buffer = createBuffer(rate, 0.65);
      [0, 0.32].forEach((startSec, index) => {
        addTone(buffer, rate, {
          startSec,
          durationSec: 0.17,
          freqStart: 72,
          freqEnd: 40,
          amp: index === 0 ? 0.75 : 0.55,
          attackSec: 0.006,
          decaySec: 0.055,
        });
        addRumble(buffer, rate, {
          startSec,
          durationSec: 0.14,
          amp: 0.12,
          cutoffHz: 120,
          seed: seed + index * 13,
        });
      });
      break;

    case 'sting':
      buffer = createBuffer(rate, 0.85);
      addFmTone(buffer, rate, {
        durationSec: 0.8,
        carrierHz: 880,
        modHz: 74,
        modDepth: 1.8,
        amp: 0.32,
        attackSec: 0.006,
        decaySec: 0.22,
        waveform: 'saw',
      });
      addTone(buffer, rate, {
        durationSec: 0.7,
        freqStart: 932,
        amp: 0.22,
        attackSec: 0.005,
        decaySec: 0.18,
      });
      addNoiseSweep(buffer, rate, {
        durationSec: 0.35,
        amp: 0.3,
        startFreq: 2600,
        endFreq: 900,
        q: 1.2,
        attackSec: 0.003,
        decaySec: 0.12,
        seed,
      });
      break;

    case 'scream':
      buffer = createBuffer(rate, 0.9);
      addFmTone(buffer, rate, {
        durationSec: 0.85,
        carrierHz: 980,
        modHz: 6.2,
        modDepth: 0.35,
        amp: 0.42,
        attackSec: 0.02,
        decaySec: 0.4,
      });
      addNoiseSweep(buffer, rate, {
        durationSec: 0.6,
        amp: 0.2,
        startFreq: 1800,
        endFreq: 3400,
        q: 2,
        attackSec: 0.02,
        decaySec: 0.3,
        seed,
      });
      break;

    case 'glitch':
      buffer = createBuffer(rate, 0.55);
      for (let burst = 0; burst < 5; burst += 1) {
        addFmTone(buffer, rate, {
          startSec: burst * 0.09,
          durationSec: 0.055,
          carrierHz: 600 + ((burst * 271) % 1400),
          modHz: 90 + ((burst * 47) % 180),
          modDepth: 2.2,
          amp: 0.35,
          attackSec: 0.001,
          decaySec: 0.02,
          waveform: 'square',
        });
      }
      addNoiseSweep(buffer, rate, {
        durationSec: 0.4,
        amp: 0.2,
        startFreq: 1200,
        endFreq: 4000,
        q: 0.9,
        attackSec: 0.002,
        decaySec: 0.15,
        seed,
      });
      break;

    case 'laser':
      buffer = createBuffer(rate, 0.38);
      addTone(buffer, rate, {
        durationSec: 0.32,
        freqStart: 1900,
        freqEnd: 120,
        amp: 0.55,
        attackSec: 0.003,
        decaySec: 0.11,
      });
      addNoiseSweep(buffer, rate, {
        durationSec: 0.16,
        amp: 0.2,
        startFreq: 3600,
        endFreq: 600,
        q: 2.2,
        attackSec: 0.001,
        decaySec: 0.05,
        seed,
      });
      break;

    case 'zap':
      buffer = createBuffer(rate, 0.3);
      addTone(buffer, rate, {
        durationSec: 0.26,
        freqStart: 3100,
        freqEnd: 180,
        amp: 0.5,
        waveform: 'square',
        attackSec: 0.002,
        decaySec: 0.07,
      });
      addNoiseSweep(buffer, rate, {
        durationSec: 0.12,
        amp: 0.3,
        startFreq: 4200,
        endFreq: 900,
        q: 2.4,
        attackSec: 0.001,
        decaySec: 0.035,
        seed,
      });
      break;

    case 'thunder':
      buffer = createBuffer(rate, 1.5);
      addRumble(buffer, rate, {
        durationSec: 1.45,
        amp: 0.75,
        cutoffHz: 180,
        decaySec: 0.65,
        seed,
      });
      addTone(buffer, rate, {
        durationSec: 1.2,
        freqStart: 62,
        freqEnd: 28,
        amp: 0.4,
        attackSec: 0.02,
        decaySec: 0.55,
      });
      addNoiseSweep(buffer, rate, {
        durationSec: 0.5,
        amp: 0.28,
        startFreq: 900,
        endFreq: 220,
        q: 0.7,
        attackSec: 0.005,
        decaySec: 0.2,
        seed: seed + 19,
      });
      break;

    case 'roar':
      buffer = createBuffer(rate, 1.05);
      addTone(buffer, rate, {
        durationSec: 1,
        freqStart: 130,
        freqEnd: 62,
        amp: 0.42,
        waveform: 'saw',
        attackSec: 0.04,
        decaySec: 0.45,
      });
      addFmTone(buffer, rate, {
        durationSec: 0.95,
        carrierHz: 92,
        modHz: 18,
        modDepth: 0.6,
        amp: 0.22,
        attackSec: 0.05,
        decaySec: 0.4,
        waveform: 'triangle',
      });
      addRumble(buffer, rate, {
        durationSec: 0.9,
        amp: 0.32,
        cutoffHz: 320,
        seed: seed + 23,
      });
      break;

    case 'conch':
      buffer = createBuffer(rate, 1.05);
      addBell(buffer, rate, {
        baseFreq: 220,
        amp: 0.34,
        durationSec: 1,
        ratios: [1, 2, 3, 4.5],
        decaySec: 0.5,
      });
      addNoiseSweep(buffer, rate, {
        durationSec: 0.8,
        amp: 0.1,
        startFreq: 500,
        endFreq: 1400,
        q: 1.1,
        attackSec: 0.08,
        decaySec: 0.4,
        seed,
      });
      break;

    case 'damru':
      buffer = createBuffer(rate, 0.38);
      [0, 0.18].forEach((startSec, index) => {
        addImpact(buffer, rate, {
          startSec,
          subStart: 260,
          subEnd: 90,
          durationSec: 0.16,
          subAmp: index === 0 ? 0.7 : 0.5,
          noiseAmp: 0.35,
          noiseStart: 2400,
          noiseEnd: 500,
          seed: seed + index * 9,
        });
      });
      break;

    case 'om':
      buffer = createBuffer(rate, 2);
      addTone(buffer, rate, {
        durationSec: 1.95,
        freqStart: 110,
        amp: 0.3,
        attackSec: 0.15,
        decaySec: 1.6,
      });
      addTone(buffer, rate, {
        durationSec: 1.9,
        freqStart: 220,
        amp: 0.14,
        attackSec: 0.2,
        decaySec: 1.4,
      });
      addTone(buffer, rate, {
        durationSec: 1.8,
        freqStart: 330,
        amp: 0.08,
        attackSec: 0.25,
        decaySec: 1.1,
      });
      break;

    case 'flute':
      buffer = createBuffer(rate, 1.05);
      addFmTone(buffer, rate, {
        durationSec: 1,
        carrierHz: 660,
        modHz: 5.5,
        modDepth: 0.045,
        amp: 0.38,
        attackSec: 0.07,
        decaySec: 0.55,
      });
      addNoiseSweep(buffer, rate, {
        durationSec: 0.7,
        amp: 0.08,
        startFreq: 1800,
        endFreq: 2600,
        q: 2.6,
        attackSec: 0.06,
        decaySec: 0.3,
        seed,
      });
      break;

    default:
      buffer = createBuffer(rate, 0.11);
      addTone(buffer, rate, {
        durationSec: 0.09,
        freqStart: 440,
        freqEnd: 140,
        amp: 0.6,
        attackSec: 0.003,
        decaySec: 0.025,
      });
      break;
  }

  const finalized = finalizeSfx(buffer);
  SFX_CACHE.set(cacheKey, finalized);
  return finalized;
}

/**
 * Schedules a procedural SFX buffer at `startSec` on any Web Audio graph.
 */
export function triggerSceneSfx(
  ctx: BaseAudioContext,
  destination: AudioNode,
  sfx: ExtendedSfxType,
  startSec: number,
): void {
  if (sfx === 'none') {
    return;
  }

  const sampleRate =
    Number.isFinite(ctx.sampleRate) && ctx.sampleRate > 0
      ? ctx.sampleRate
      : DEFAULT_SAMPLE_RATE;
  const data = synthesizeSfx(sfx, sampleRate);
  if (data.length === 0) {
    return;
  }

  const buffer = ctx.createBuffer(1, data.length, sampleRate);
  buffer.getChannelData(0).set(data);

  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(destination);

  const t0 = Math.max(0, startSec);
  source.start(t0);
  source.stop(t0 + data.length / sampleRate);
}

/**
 * Schedules procedural ambient background music across [0, durationSec].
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

  if (mood === 'suspense') {
    // Deep minor drone + subtle pulsing sub tick
    const droneA = ctx.createOscillator();
    const droneB = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 340;

    const droneGain = ctx.createGain();
    droneGain.gain.setValueAtTime(0.22, 0);

    droneA.type = 'sawtooth';
    droneA.frequency.setValueAtTime(55, 0); // A1
    droneB.type = 'triangle';
    droneB.frequency.setValueAtTime(82.41, 0); // E2

    droneA.connect(filter);
    droneB.connect(filter);
    filter.connect(droneGain);
    droneGain.connect(destination);

    droneA.start(0);
    droneB.start(0);
    droneA.stop(durationSec);
    droneB.stop(durationSec);

    // Subtle 1-second heartbeat pulse
    for (let t = 0; t < durationSec; t += 1.0) {
      const stopT = Math.min(durationSec, t + 0.35);
      if (stopT - t < 0.05) break;
      const attackT = Math.min(stopT - 0.01, t + 0.03);
      const pulseOsc = ctx.createOscillator();
      const pulseGain = ctx.createGain();
      pulseOsc.type = 'sine';
      pulseOsc.frequency.setValueAtTime(65, t);
      pulseOsc.frequency.exponentialRampToValueAtTime(
        42,
        Math.min(stopT, t + 0.25),
      );
      pulseGain.gain.setValueAtTime(0.001, t);
      pulseGain.gain.linearRampToValueAtTime(0.24, attackT);
      pulseGain.gain.exponentialRampToValueAtTime(0.001, stopT);
      pulseOsc.connect(pulseGain);
      pulseGain.connect(destination);
      pulseOsc.start(t);
      pulseOsc.stop(Math.min(durationSec, stopT + 0.02));
    }
    return;
  }

  if (mood === 'upbeat') {
    // Rhythmic major-pentatonic chord progression + light hi-hat pulse
    const chords = [
      [130.81, 196.0, 261.63], // C
      [146.83, 220.0, 293.66], // Dm / F
      [174.61, 261.63, 349.23], // F
      [196.0, 246.94, 293.66], // G
    ];
    const barSec = 2.0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1200;
    filter.connect(destination);

    let barIndex = 0;
    for (let t = 0; t < durationSec; t += 0.5) {
      const stopT = Math.min(durationSec, t + 0.45);
      if (stopT - t < 0.04) break;
      const attackT = Math.min(stopT - 0.01, t + 0.02);
      const chord = chords[Math.floor(barIndex / 4) % chords.length];
      const noteFreq = chord[barIndex % chord.length];
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(noteFreq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.2, attackT);
      gain.gain.exponentialRampToValueAtTime(0.001, stopT);
      osc.connect(gain);
      gain.connect(filter);
      osc.start(t);
      osc.stop(Math.min(durationSec, stopT + 0.02));
      barIndex += 1;
      if (t > durationSec - 0.05 && barSec > 0) break;
    }
    return;
  }

  // calm
  const padFreqs = [130.81, 196.0, 246.94, 329.63]; // Cmaj9 pad
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 650;
  filter.connect(destination);

  padFreqs.forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, 0);
    gain.gain.setValueAtTime(0.09 / (idx * 0.35 + 1), 0);
    osc.connect(gain);
    gain.connect(filter);
    osc.start(0);
    osc.stop(durationSec);
  });
}
