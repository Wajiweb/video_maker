import type { SfxType } from '../types/script';

export type ExtendedSfxType = SfxType | 'tick';

/**
 * Procedural sound design for editorial sound effects.
 *
 * Every sound is built the way a sound designer layers a library sample:
 * a transient, a body, air or noise on top, and a room tail. Nothing is a bare
 * oscillator beep — bare tones are what make procedural effects sound like toys.
 * Everything renders offline into a Float32Array, seeded and deterministic, so
 * preview and export stay identical.
 */

type Waveform = 'sine' | 'triangle' | 'square' | 'saw';
type NoiseColor = 'white' | 'pink' | 'brown';
type FilterMode = 'lowpass' | 'highpass' | 'bandpass';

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
  let state = (seed >>> 0) || 0x9e3779b9;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state / 0xffffffff) * 2 - 1;
  };
}

function createNoiseData(
  seed: number,
  length: number,
  color: NoiseColor,
): Float32Array {
  const noise = createNoise(seed);
  const data = new Float32Array(length);
  if (color === 'white') {
    for (let i = 0; i < length; i += 1) data[i] = noise();
    return data;
  }
  if (color === 'pink') {
    // Paul Kellet's economy pink filter: -3 dB/octave, the natural colour for air.
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i += 1) {
      const white = noise();
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.22;
    }
    return data;
  }
  let last = 0;
  for (let i = 0; i < length; i += 1) {
    last = (last + 0.02 * noise()) / 1.02;
    data[i] = last * 3.5;
  }
  return data;
}

function waveSample(waveform: Waveform, phase: number): number {
  switch (waveform) {
    case 'triangle':
      return (2 / Math.PI) * Math.asin(Math.sin(phase));
    case 'square':
      return Math.sin(phase) >= 0 ? 1 : -1;
    case 'saw': {
      const cycle = phase / (Math.PI * 2);
      return 2 * (cycle - Math.floor(cycle)) - 1;
    }
    default:
      return Math.sin(phase);
  }
}

interface Span {
  start: number;
  count: number;
}

function resolveSpan(
  buffer: Float32Array,
  sampleRate: number,
  startSec: number,
  durationSec: number,
): Span {
  const start = Math.max(0, Math.floor(startSec * sampleRate));
  const count = Math.min(
    buffer.length - start,
    Math.max(1, Math.ceil(durationSec * sampleRate)),
  );
  return { start, count };
}

/**
 * Zavalishin TPT state-variable filter. Unlike the classic Chamberlin form it
 * stays stable at high cutoffs, which matters for bright whoosh sweeps.
 * Band-pass output is scaled to unity peak gain.
 */
function applySvf(
  buffer: Float32Array,
  sampleRate: number,
  mode: FilterMode,
  cutoff: number | ((progress: number) => number),
  q: number,
): void {
  const k = 1 / Math.max(0.3, q);
  const isFn = typeof cutoff === 'function';
  let g = 0;
  let a1 = 0;
  let a2 = 0;
  let a3 = 0;
  let ic1 = 0;
  let ic2 = 0;
  const n = buffer.length;
  for (let i = 0; i < n; i += 1) {
    if (i % 16 === 0) {
      const progress = n > 1 ? i / (n - 1) : 0;
      const hz = Math.min(
        sampleRate * 0.45,
        Math.max(20, isFn ? cutoff(progress) : cutoff),
      );
      g = Math.tan((Math.PI * hz) / sampleRate);
      a1 = 1 / (1 + g * (g + k));
      a2 = g * a1;
      a3 = g * a2;
    }
    const v0 = buffer[i];
    const v3 = v0 - ic2;
    const v1 = a1 * ic1 + a2 * v3;
    const v2 = ic2 + a2 * ic1 + a3 * v3;
    ic1 = 2 * v1 - ic1;
    ic2 = 2 * v2 - ic2;
    buffer[i] =
      mode === 'lowpass' ? v2 : mode === 'bandpass' ? k * v1 : v0 - k * v1 - v2;
  }
}

type EnvelopeShape = 'decay' | 'swell' | 'flat';

function envelopeAt(
  shape: EnvelopeShape,
  tSec: number,
  durationSec: number,
  attackSec: number,
  decaySec: number,
  peakAt: number,
): number {
  if (shape === 'flat') {
    const edge = Math.min(0.004, durationSec * 0.2);
    const fadeIn = edge > 0 ? Math.min(1, tSec / edge) : 1;
    const fadeOut =
      edge > 0 ? Math.min(1, (durationSec - tSec) / edge) : 1;
    return Math.max(0, Math.min(fadeIn, fadeOut));
  }
  if (shape === 'swell') {
    const progress = durationSec > 0 ? tSec / durationSec : 1;
    if (progress <= peakAt) {
      const rise = peakAt > 0 ? progress / peakAt : 1;
      return rise * rise;
    }
    const fall = peakAt < 1 ? (progress - peakAt) / (1 - peakAt) : 1;
    return Math.max(0, 1 - fall) ** 1.6;
  }
  const attack = attackSec > 0 ? Math.min(1, tSec / attackSec) : 1;
  const decay = decaySec > 0 ? Math.exp(-tSec / decaySec) : 1;
  return attack * decay;
}

interface ToneLayer {
  startSec?: number;
  durationSec: number;
  freqStart: number;
  freqEnd?: number;
  amp: number;
  waveform?: Waveform;
  attackSec?: number;
  decaySec?: number;
  shape?: EnvelopeShape;
  peakAt?: number;
  vibratoHz?: number;
  vibratoDepth?: number;
  /** Extra partials at integer multiples, for body a phone speaker can reproduce. */
  harmonics?: ReadonlyArray<{ ratio: number; amp: number }>;
}

function addTone(
  buffer: Float32Array,
  sampleRate: number,
  layer: ToneLayer,
): void {
  const {
    startSec = 0,
    durationSec,
    freqStart,
    freqEnd,
    amp,
    waveform = 'sine',
    attackSec = 0.004,
    decaySec = Math.max(0.01, durationSec / 3),
    shape = 'decay',
    peakAt = 0.6,
    vibratoHz = 0,
    vibratoDepth = 0,
    harmonics,
  } = layer;

  const { start, count } = resolveSpan(buffer, sampleRate, startSec, durationSec);
  if (count <= 0) return;

  let phase = 0;
  for (let i = 0; i < count; i += 1) {
    const t = i / sampleRate;
    const progress = count > 1 ? i / (count - 1) : 0;
    let frequency =
      freqEnd && freqEnd > 0 && freqStart > 0
        ? freqStart * Math.pow(freqEnd / freqStart, progress)
        : freqStart;
    if (vibratoHz > 0 && vibratoDepth > 0) {
      frequency *= 1 + vibratoDepth * Math.sin(2 * Math.PI * vibratoHz * t);
    }
    phase += (Math.PI * 2 * frequency) / sampleRate;
    const gain = envelopeAt(shape, t, durationSec, attackSec, decaySec, peakAt);
    let value = waveSample(waveform, phase);
    if (harmonics) {
      for (const harmonic of harmonics) {
        value += harmonic.amp * Math.sin(phase * harmonic.ratio);
      }
    }
    buffer[start + i] += value * amp * gain;
  }
}

interface NoiseLayer {
  startSec?: number;
  durationSec: number;
  amp: number;
  color?: NoiseColor;
  mode?: FilterMode;
  startFreq: number;
  endFreq?: number;
  /** Optional peak cutoff for sweeps that rise then fall. */
  midFreq?: number;
  peakAt?: number;
  q?: number;
  shape?: EnvelopeShape;
  attackSec?: number;
  decaySec?: number;
  seed: number;
}

function addNoise(
  buffer: Float32Array,
  sampleRate: number,
  layer: NoiseLayer,
): void {
  const {
    startSec = 0,
    durationSec,
    amp,
    color = 'pink',
    mode = 'bandpass',
    startFreq,
    endFreq = startFreq,
    midFreq,
    peakAt = 0.55,
    q = 1.1,
    shape = 'decay',
    attackSec = 0.004,
    decaySec = Math.max(0.01, durationSec * 0.4),
    seed,
  } = layer;

  const { start, count } = resolveSpan(buffer, sampleRate, startSec, durationSec);
  if (count <= 0) return;

  const noise = createNoiseData(seed, count, color);
  const lo = Math.max(20, startFreq);
  const hi = Math.max(20, endFreq);
  const mid = midFreq ? Math.max(20, midFreq) : 0;
  applySvf(
    noise,
    sampleRate,
    mode,
    (progress) => {
      if (mid > 0) {
        return progress <= peakAt
          ? lo * Math.pow(mid / lo, progress / Math.max(0.001, peakAt))
          : mid * Math.pow(hi / mid, (progress - peakAt) / Math.max(0.001, 1 - peakAt));
      }
      return lo * Math.pow(hi / lo, progress);
    },
    q,
  );

  for (let i = 0; i < count; i += 1) {
    const t = i / sampleRate;
    buffer[start + i] +=
      noise[i] * amp * envelopeAt(shape, t, durationSec, attackSec, decaySec, peakAt);
  }
}

interface ModalPartial {
  ratio: number;
  amp: number;
  decaySec: number;
}

interface ModalLayer {
  startSec?: number;
  baseFreq: number;
  amp: number;
  durationSec: number;
  partials: ReadonlyArray<ModalPartial>;
  attackSec?: number;
  /** Slight detune between two copies of each partial — the beating of real metal. */
  beatHz?: number;
}

function addModal(
  buffer: Float32Array,
  sampleRate: number,
  layer: ModalLayer,
): void {
  const {
    startSec = 0,
    baseFreq,
    amp,
    durationSec,
    partials,
    attackSec = 0.002,
    beatHz = 0,
  } = layer;

  const { start, count } = resolveSpan(buffer, sampleRate, startSec, durationSec);
  if (count <= 0) return;

  for (const partial of partials) {
    const freq = baseFreq * partial.ratio;
    if (freq >= sampleRate * 0.45) continue;
    const detune = beatHz > 0 ? beatHz * (0.5 + partial.ratio * 0.25) : 0;
    for (let i = 0; i < count; i += 1) {
      const t = i / sampleRate;
      const attack = attackSec > 0 ? Math.min(1, t / attackSec) : 1;
      const decay = Math.exp(-t / Math.max(0.005, partial.decaySec));
      let value = Math.sin((Math.PI * 2 * freq * t));
      if (detune > 0) value += Math.sin((Math.PI * 2 * (freq + detune) * t));
      buffer[start + i] += value * partial.amp * amp * attack * decay;
    }
  }
}

interface GrainLayer {
  startSec?: number;
  durationSec: number;
  count: number;
  grainSec: number;
  amp: number;
  color?: NoiseColor;
  mode?: FilterMode;
  freqLo: number;
  freqHi: number;
  q?: number;
  ampJitter?: number;
  /** `bell` builds and fades like a crowd; `even` spaces grains on a grid. */
  density?: 'even' | 'bell';
  seed: number;
}

function addGrains(
  buffer: Float32Array,
  sampleRate: number,
  layer: GrainLayer,
): void {
  const {
    startSec = 0,
    durationSec,
    count,
    grainSec,
    amp,
    color = 'white',
    mode = 'bandpass',
    freqLo,
    freqHi,
    q = 1.6,
    ampJitter = 0.4,
    density = 'even',
    seed,
  } = layer;

  const random = createNoise(seed);
  const { start, count: available } = resolveSpan(
    buffer,
    sampleRate,
    startSec,
    durationSec,
  );
  if (available <= 0) return;

  const grainFrames = Math.max(8, Math.ceil(grainSec * sampleRate));
  for (let index = 0; index < count; index += 1) {
    const progress = count > 1 ? index / (count - 1) : 0;
    const jitter = (random() * 0.5 + 0.5) * 0.9;
    const at =
      density === 'bell'
        ? progress * durationSec + jitter * (durationSec / Math.max(1, count))
        : progress * durationSec;
    const offset = start + Math.floor(at * sampleRate);
    if (offset >= buffer.length) continue;
    const length = Math.min(grainFrames, buffer.length - offset);
    const grain = createNoiseData(seed + index * 7919, length, color);
    const freq = freqLo * Math.pow(freqHi / freqLo, random() * 0.5 + 0.5);
    applySvf(grain, sampleRate, mode, freq, q);
    const shape = density === 'bell' ? Math.sin(Math.PI * progress) ** 0.7 : 1;
    const level = amp * (0.55 + ampJitter * (random() * 0.5 + 0.5)) * shape;
    for (let i = 0; i < length; i += 1) {
      const t = i / sampleRate;
      const envelope = Math.min(1, t / 0.0015) * Math.exp(-t / (grainSec * 0.35));
      buffer[offset + i] += grain[i] * level * envelope;
    }
  }
}

interface TransientLayer {
  startSec?: number;
  amp: number;
  freq: number;
  q?: number;
  decaySec?: number;
  seed: number;
}

/** The first few milliseconds of a hit: the part that makes it read as a real object. */
function addTransient(
  buffer: Float32Array,
  sampleRate: number,
  layer: TransientLayer,
): void {
  const { startSec = 0, amp, freq, q = 0.9, decaySec = 0.006, seed } = layer;
  const { start, count } = resolveSpan(
    buffer,
    sampleRate,
    startSec,
    Math.max(0.01, decaySec * 6),
  );
  if (count <= 0) return;
  const noise = createNoiseData(seed, count, 'white');
  applySvf(noise, sampleRate, 'bandpass', freq, q);
  for (let i = 0; i < count; i += 1) {
    const t = i / sampleRate;
    buffer[start + i] += noise[i] * amp * Math.exp(-t / decaySec);
  }
}

interface ReverbSpec {
  decaySec: number;
  wet: number;
  preDelaySec?: number;
  damping?: number;
}

const COMB_DELAYS = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
const ALLPASS_DELAYS = [556, 441, 341, 225];

/**
 * Schroeder/Freeverb-style room: parallel damped combs into series all-passes.
 * A short tail is the single biggest difference between a designed sound and a
 * raw synth beep, and it is what lets an effect sit behind the voice.
 */
function addReverb(
  buffer: Float32Array,
  sampleRate: number,
  spec: ReverbSpec,
): void {
  const { decaySec, wet, preDelaySec = 0.012, damping = 0.32 } = spec;
  if (wet <= 0 || decaySec <= 0) return;

  const scale = sampleRate / 44100;
  const preDelay = Math.max(0, Math.round(preDelaySec * sampleRate));
  const wetSignal = new Float32Array(buffer.length);

  for (const baseDelay of COMB_DELAYS) {
    const delay = Math.max(8, Math.round(baseDelay * scale));
    const line = new Float32Array(delay);
    const feedback = Math.pow(10, (-3 * delay) / (decaySec * sampleRate));
    let index = 0;
    let store = 0;
    for (let i = 0; i < buffer.length; i += 1) {
      const source = i >= preDelay ? buffer[i - preDelay] : 0;
      const output = line[index];
      store = output * (1 - damping) + store * damping;
      line[index] = source + store * feedback;
      index = (index + 1) % delay;
      wetSignal[i] += output;
    }
  }

  for (const baseDelay of ALLPASS_DELAYS) {
    const delay = Math.max(4, Math.round(baseDelay * scale));
    const line = new Float32Array(delay);
    let index = 0;
    for (let i = 0; i < buffer.length; i += 1) {
      const input = wetSignal[i];
      const delayed = line[index];
      const output = delayed - input;
      line[index] = input + delayed * 0.5;
      index = (index + 1) % delay;
      wetSignal[i] = output;
    }
  }

  const level = wet / COMB_DELAYS.length;
  for (let i = 0; i < buffer.length; i += 1) {
    buffer[i] += wetSignal[i] * level * 4;
  }
}

interface FinalizeSpec {
  drive?: number;
  /** Loudness of the loudest 50 ms window, in dBFS. */
  loudnessDb?: number;
  /** Hard ceiling applied after the loudness gain. */
  ceiling?: number;
  fadeInSec?: number;
  fadeOutSec?: number;
  highPassHz?: number;
  /** Low-pass that shaves the harsh top octave. */
  airCutHz?: number;
}

/**
 * Per-sound loudness targets. Peak-normalising everything made sustained sounds
 * (drones, noise beds, the tail of an explosion) as hot as a snare, which is
 * what makes procedural effects jump out and hurt. Levels are set by how long a
 * sound holds the ear, not by how tall its waveform is.
 */
const LOUDNESS_DB: Partial<Record<ExtendedSfxType, number>> = {
  deep_boom: -13,
  boom: -13,
  impact: -13,
  explosion: -13,
  thunder: -14,
  punch: -15,
  thud: -16,
  slam: -14,
  stab: -16,
  sting: -15,
  heartbeat: -18,
  whoosh: -19,
  swoosh: -20,
  whip: -19,
  arrow: -19,
  wingflap: -19,
  jump: -19,
  riser: -17,
  reveal: -19,
  suspense: -21,
  om: -21,
  flute: -20,
  conch: -20,
  roar: -17,
  scream: -17,
  applause: -19,
  bell: -17,
  temple_bell: -17,
  gong: -17,
  ring: -19,
  chime: -20,
  success: -20,
  levelup: -20,
  coin: -20,
  cash: -20,
  ding: -20,
  pop: -21,
  shutter: -21,
  glitch: -19,
  laser: -19,
  zap: -19,
  damru: -19,
  tick: -24,
  click: -24,
  wind: -22,
  rain: -22,
  fire_crackle: -22,
  engine: -19,
  footsteps: -22,
  door_creak: -22,
  siren: -21,
  typing: -24,
  sword: -19,
  glass_break: -18,
  crowd_gasp: -19,
  notification: -21,
  sub_drop: -14,
  braam: -15,
};

const DEFAULT_LOUDNESS_DB = -18;

/**
 * Where the top octave gets shaved. Noise-based effects are the ones that read
 * as hiss and stab the ear, so they get a lower cut than tonal or percussive
 * sounds.
 */
const AIR_CUT_HZ: Partial<Record<ExtendedSfxType, number>> = {
  whoosh: 6000,
  swoosh: 6000,
  whip: 6000,
  arrow: 6500,
  wingflap: 6500,
  riser: 6500,
  applause: 6500,
  roar: 6000,
  scream: 6500,
  thunder: 6000,
  explosion: 6500,
  cash: 7000,
  coin: 7500,
  chime: 8000,
  glitch: 7000,
  shutter: 7500,
  stab: 7500,
  jump: 7000,
  zap: 7000,
  laser: 7500,
  wind: 5500,
  rain: 6000,
  fire_crackle: 6500,
  typing: 7500,
  glass_break: 7500,
  crowd_gasp: 6500,
  sword: 7500,
  siren: 7000,
};

const DEFAULT_AIR_CUT_HZ = 9000;

/**
 * Normalises by loudness instead of peak: the loudest 50 ms window is brought to
 * the sound's target, then a soft ceiling catches whatever peak that produces.
 */
function finalize(
  buffer: Float32Array,
  sampleRate: number,
  sfx: ExtendedSfxType,
  spec: FinalizeSpec = {},
): Float32Array {
  const {
    drive = 1.4,
    loudnessDb = LOUDNESS_DB[sfx] ?? DEFAULT_LOUDNESS_DB,
    ceiling = 0.62,
    fadeInSec = 0.002,
    fadeOutSec = 0.03,
    highPassHz = 28,
    airCutHz = AIR_CUT_HZ[sfx] ?? DEFAULT_AIR_CUT_HZ,
  } = spec;

  if (highPassHz > 0) {
    applySvf(buffer, sampleRate, 'highpass', highPassHz, 0.707);
  }
  if (airCutHz > 0 && airCutHz < sampleRate * 0.45) {
    applySvf(buffer, sampleRate, 'lowpass', airCutHz, 0.707);
  }

  const fadeIn = Math.max(1, Math.round(fadeInSec * sampleRate));
  const fadeOut = Math.max(1, Math.round(fadeOutSec * sampleRate));

  // Saturation only shapes the loudest part of a hit, so the level going into it
  // has to be known. Recipes sum layers to wildly different peaks; normalising
  // first keeps `drive` meaningful and leaves every decay intact.
  let rawPeak = 0;
  for (let i = 0; i < buffer.length; i += 1) {
    const abs = Math.abs(buffer[i]);
    if (abs > rawPeak) rawPeak = abs;
  }
  const preGain = rawPeak > 1e-6 ? 1 / rawPeak : 1;

  for (let i = 0; i < buffer.length; i += 1) {
    let value = Math.tanh(buffer[i] * preGain * drive);
    if (i < fadeIn) value *= i / fadeIn;
    const remaining = buffer.length - 1 - i;
    if (remaining < fadeOut) value *= remaining / fadeOut;
    buffer[i] = value;
  }

  const window = Math.min(buffer.length, Math.max(1, Math.round(sampleRate * 0.05)));
  const hop = Math.max(1, Math.floor(window / 4));
  let loudest = 0;
  for (let start = 0; start + window <= buffer.length; start += hop) {
    let sum = 0;
    for (let i = start; i < start + window; i += 1) sum += buffer[i] * buffer[i];
    const rms = Math.sqrt(sum / window);
    if (rms > loudest) loudest = rms;
  }
  if (loudest < 1e-6) {
    return buffer;
  }

  const gain = Math.pow(10, loudnessDb / 20) / loudest;
  for (let i = 0; i < buffer.length; i += 1) {
    // Soft ceiling: linear for anything under ~60% of the limit, so the body of
    // the sound keeps its level and only stray peaks are rounded off.
    buffer[i] = ceiling * Math.tanh((buffer[i] * gain) / ceiling);
  }
  return buffer;
}

interface RecipeContext {
  sr: number;
  seed: number;
  mk: (durationSec: number) => Float32Array;
  /** Deterministic per-sound noise seed for an extra layer. */
  salt: (index: number) => number;
}

interface Rendered {
  buffer: Float32Array;
  reverb?: ReverbSpec;
  finalize?: FinalizeSpec;
}

type Recipe = (ctx: RecipeContext) => Rendered;

/** Inharmonic partial set for struck metal; higher partials decay faster. */
function metalPartials(
  base: readonly number[],
  decaySec: number,
): ModalPartial[] {
  return base.map((ratio, index) => ({
    ratio,
    amp: 1 / (1 + index * 0.55),
    decaySec: decaySec / (1 + index * 0.32),
  }));
}

const BELL_PARTIALS = [0.5, 1, 1.19, 1.5, 2, 2.51, 3.01, 4.1];
const GLASS_PARTIALS = [1, 2.76, 5.4, 8.93];
const CHIME_PARTIALS = [1, 2, 3.01, 4.2, 5.4];

const RECIPES: Record<ExtendedSfxType, Recipe> = {
  none: (ctx) => ({ buffer: ctx.mk(0.01) }),

  // ---- motion & transitions -------------------------------------------------

  whoosh: (ctx) => {
    const buffer = ctx.mk(0.62);
    addNoise(buffer, ctx.sr, {
      durationSec: 0.5,
      amp: 0.9,
      color: 'pink',
      startFreq: 260,
      midFreq: 2400,
      endFreq: 520,
      peakAt: 0.52,
      q: 1.2,
      shape: 'swell',
      seed: ctx.seed,
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 0.5,
      amp: 0.22,
      color: 'white',
      mode: 'highpass',
      startFreq: 3200,
      endFreq: 5200,
      q: 0.8,
      shape: 'swell',
      peakAt: 0.52,
      seed: ctx.salt(1),
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 0.5,
      amp: 0.35,
      color: 'brown',
      mode: 'lowpass',
      startFreq: 160,
      endFreq: 120,
      q: 0.8,
      shape: 'swell',
      peakAt: 0.5,
      seed: ctx.salt(2),
    });
    return { buffer, reverb: { decaySec: 0.32, wet: 0.16 } };
  },

  swoosh: (ctx) => {
    const buffer = ctx.mk(0.85);
    addNoise(buffer, ctx.sr, {
      durationSec: 0.7,
      amp: 0.85,
      color: 'pink',
      startFreq: 180,
      midFreq: 1000,
      endFreq: 260,
      peakAt: 0.55,
      q: 1.0,
      shape: 'swell',
      seed: ctx.seed,
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 0.7,
      amp: 0.3,
      color: 'brown',
      mode: 'lowpass',
      startFreq: 140,
      endFreq: 90,
      shape: 'swell',
      peakAt: 0.55,
      seed: ctx.salt(1),
    });
    return { buffer, reverb: { decaySec: 0.5, wet: 0.24 } };
  },

  whip: (ctx) => {
    const buffer = ctx.mk(0.3);
    addNoise(buffer, ctx.sr, {
      durationSec: 0.16,
      amp: 0.95,
      color: 'white',
      startFreq: 500,
      endFreq: 6500,
      q: 1.3,
      shape: 'swell',
      peakAt: 0.78,
      seed: ctx.seed,
    });
    addTransient(buffer, ctx.sr, {
      startSec: 0.125,
      amp: 0.7,
      freq: 3800,
      q: 0.8,
      decaySec: 0.004,
      seed: ctx.salt(1),
    });
    return { buffer, reverb: { decaySec: 0.18, wet: 0.12 } };
  },

  wingflap: (ctx) => {
    const buffer = ctx.mk(0.62);
    [0, 0.16, 0.3, 0.42].forEach((at, index) => {
      addNoise(buffer, ctx.sr, {
        startSec: at,
        durationSec: 0.14,
        amp: 0.8 - index * 0.14,
        color: 'brown',
        mode: 'lowpass',
        startFreq: 520 - index * 60,
        endFreq: 220,
        q: 1.4,
        shape: 'swell',
        peakAt: 0.3,
        seed: ctx.salt(index),
      });
    });
    return { buffer, reverb: { decaySec: 0.3, wet: 0.18 } };
  },

  arrow: (ctx) => {
    const buffer = ctx.mk(0.5);
    addNoise(buffer, ctx.sr, {
      durationSec: 0.36,
      amp: 0.75,
      color: 'white',
      startFreq: 1400,
      midFreq: 5200,
      endFreq: 1800,
      peakAt: 0.42,
      q: 2.2,
      shape: 'swell',
      seed: ctx.seed,
    });
    addTone(buffer, ctx.sr, {
      durationSec: 0.32,
      freqStart: 2100,
      freqEnd: 900,
      amp: 0.1,
      shape: 'swell',
      peakAt: 0.4,
    });
    return { buffer, reverb: { decaySec: 0.25, wet: 0.15 } };
  },

  shutter: (ctx) => {
    const buffer = ctx.mk(0.24);
    for (const [at, amp, freq] of [
      [0, 0.8, 2600],
      [0.058, 0.65, 1900],
    ] as const) {
      addTransient(buffer, ctx.sr, {
        startSec: at,
        amp,
        freq,
        q: 1.4,
        decaySec: 0.007,
        seed: ctx.salt(at > 0 ? 1 : 0),
      });
      addTone(buffer, ctx.sr, {
        startSec: at,
        durationSec: 0.05,
        freqStart: 320,
        freqEnd: 180,
        amp: amp * 0.35,
        decaySec: 0.014,
      });
    }
    return { buffer, reverb: { decaySec: 0.12, wet: 0.1 } };
  },

  // ---- impacts ---------------------------------------------------------------

  deep_boom: (ctx) => {
    const buffer = ctx.mk(2.1);
    addTone(buffer, ctx.sr, {
      durationSec: 1.7,
      freqStart: 58,
      freqEnd: 31,
      amp: 0.7,
      attackSec: 0.006,
      decaySec: 0.55,
      harmonics: [
        { ratio: 2, amp: 0.42 },
        { ratio: 3, amp: 0.16 },
      ],
    });
    addTone(buffer, ctx.sr, {
      durationSec: 0.22,
      freqStart: 210,
      freqEnd: 90,
      amp: 0.9,
      decaySec: 0.06,
    });
    // Mid body: a phone speaker cannot reproduce the sub, so the hit has to
    // carry its weight here or it disappears.
    addNoise(buffer, ctx.sr, {
      durationSec: 0.5,
      amp: 1.5,
      color: 'pink',
      mode: 'bandpass',
      startFreq: 460,
      endFreq: 190,
      q: 1.1,
      decaySec: 0.14,
      seed: ctx.salt(3),
    });
    addTransient(buffer, ctx.sr, {
      amp: 0.55,
      freq: 1200,
      q: 0.7,
      decaySec: 0.012,
      seed: ctx.seed,
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 1.5,
      amp: 0.5,
      color: 'brown',
      mode: 'lowpass',
      startFreq: 420,
      endFreq: 70,
      q: 0.9,
      decaySec: 0.4,
      seed: ctx.salt(1),
    });
    return {
      buffer,
      reverb: { decaySec: 1.3, wet: 0.26 },
      finalize: { drive: 1.7 },
    };
  },

  boom: (ctx) => {
    const buffer = ctx.mk(1.7);
    addTone(buffer, ctx.sr, {
      durationSec: 1.3,
      freqStart: 78,
      freqEnd: 36,
      amp: 0.7,
      attackSec: 0.004,
      decaySec: 0.4,
      harmonics: [{ ratio: 2, amp: 0.35 }],
    });
    addTone(buffer, ctx.sr, {
      durationSec: 0.3,
      freqStart: 260,
      freqEnd: 110,
      amp: 0.9,
      decaySec: 0.08,
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 0.45,
      amp: 1.1,
      color: 'pink',
      mode: 'bandpass',
      startFreq: 520,
      endFreq: 210,
      q: 1.1,
      decaySec: 0.12,
      seed: ctx.salt(3),
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 0.9,
      amp: 0.6,
      color: 'pink',
      mode: 'lowpass',
      startFreq: 2600,
      endFreq: 180,
      q: 0.8,
      decaySec: 0.22,
      seed: ctx.seed,
    });
    addTransient(buffer, ctx.sr, {
      amp: 0.7,
      freq: 1800,
      q: 0.7,
      decaySec: 0.01,
      seed: ctx.salt(1),
    });
    return {
      buffer,
      reverb: { decaySec: 0.9, wet: 0.24 },
      finalize: { drive: 1.8 },
    };
  },

  impact: (ctx) => {
    const buffer = ctx.mk(1.5);
    addTransient(buffer, ctx.sr, {
      amp: 0.9,
      freq: 2400,
      q: 0.7,
      decaySec: 0.009,
      seed: ctx.seed,
    });
    addTone(buffer, ctx.sr, {
      durationSec: 0.45,
      freqStart: 190,
      freqEnd: 62,
      amp: 0.8,
      attackSec: 0.002,
      decaySec: 0.11,
    });
    addTone(buffer, ctx.sr, {
      durationSec: 1.1,
      freqStart: 68,
      freqEnd: 34,
      amp: 0.6,
      attackSec: 0.004,
      decaySec: 0.3,
      harmonics: [{ ratio: 2, amp: 0.3 }],
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 0.5,
      amp: 0.55,
      color: 'pink',
      mode: 'lowpass',
      startFreq: 4200,
      endFreq: 240,
      q: 0.8,
      decaySec: 0.14,
      seed: ctx.salt(1),
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 0.4,
      amp: 1.1,
      color: 'pink',
      mode: 'bandpass',
      startFreq: 620,
      endFreq: 240,
      q: 1.0,
      decaySec: 0.11,
      seed: ctx.salt(2),
    });
    return {
      buffer,
      reverb: { decaySec: 0.95, wet: 0.28 },
      finalize: { drive: 1.9 },
    };
  },

  explosion: (ctx) => {
    const buffer = ctx.mk(2.4);
    addTransient(buffer, ctx.sr, {
      amp: 1,
      freq: 1600,
      q: 0.6,
      decaySec: 0.02,
      seed: ctx.seed,
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 1.6,
      amp: 1,
      color: 'pink',
      mode: 'lowpass',
      startFreq: 5200,
      endFreq: 150,
      q: 0.7,
      decaySec: 0.38,
      seed: ctx.salt(1),
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 2.0,
      amp: 0.7,
      color: 'brown',
      mode: 'lowpass',
      startFreq: 300,
      endFreq: 60,
      q: 0.8,
      decaySec: 0.6,
      seed: ctx.salt(2),
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 0.7,
      amp: 1.0,
      color: 'pink',
      mode: 'bandpass',
      startFreq: 800,
      endFreq: 260,
      q: 0.9,
      decaySec: 0.2,
      seed: ctx.salt(3),
    });
    addTone(buffer, ctx.sr, {
      durationSec: 1.5,
      freqStart: 84,
      freqEnd: 27,
      amp: 0.9,
      decaySec: 0.45,
      harmonics: [{ ratio: 2, amp: 0.3 }],
    });
    return {
      buffer,
      reverb: { decaySec: 1.5, wet: 0.34 },
      finalize: { drive: 2.2 },
    };
  },

  punch: (ctx) => {
    const buffer = ctx.mk(0.36);
    addTransient(buffer, ctx.sr, {
      amp: 0.8,
      freq: 1700,
      q: 0.8,
      decaySec: 0.005,
      seed: ctx.seed,
    });
    addTone(buffer, ctx.sr, {
      durationSec: 0.24,
      freqStart: 170,
      freqEnd: 58,
      amp: 0.9,
      attackSec: 0.002,
      decaySec: 0.055,
      harmonics: [{ ratio: 2, amp: 0.25 }],
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 0.14,
      amp: 0.4,
      color: 'pink',
      mode: 'lowpass',
      startFreq: 900,
      endFreq: 260,
      decaySec: 0.04,
      seed: ctx.salt(1),
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 0.12,
      amp: 0.8,
      color: 'pink',
      mode: 'bandpass',
      startFreq: 780,
      endFreq: 320,
      q: 1.1,
      decaySec: 0.03,
      seed: ctx.salt(2),
    });
    return { buffer, reverb: { decaySec: 0.14, wet: 0.1 } };
  },

  thud: (ctx) => {
    const buffer = ctx.mk(0.5);
    addTone(buffer, ctx.sr, {
      durationSec: 0.34,
      freqStart: 118,
      freqEnd: 44,
      amp: 0.8,
      attackSec: 0.004,
      decaySec: 0.09,
      harmonics: [
        { ratio: 2, amp: 0.4 },
        { ratio: 3, amp: 0.2 },
      ],
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 0.2,
      amp: 0.35,
      color: 'brown',
      mode: 'lowpass',
      startFreq: 520,
      endFreq: 160,
      decaySec: 0.06,
      seed: ctx.seed,
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 0.18,
      amp: 0.9,
      color: 'pink',
      mode: 'bandpass',
      startFreq: 480,
      endFreq: 220,
      q: 1.2,
      decaySec: 0.045,
      seed: ctx.salt(1),
    });
    return { buffer, reverb: { decaySec: 0.28, wet: 0.16 } };
  },

  slam: (ctx) => {
    const buffer = ctx.mk(0.95);
    addTransient(buffer, ctx.sr, {
      amp: 0.9,
      freq: 2100,
      q: 0.7,
      decaySec: 0.008,
      seed: ctx.seed,
    });
    addTone(buffer, ctx.sr, {
      durationSec: 0.5,
      freqStart: 140,
      freqEnd: 40,
      amp: 0.9,
      attackSec: 0.002,
      decaySec: 0.12,
      harmonics: [{ ratio: 2, amp: 0.28 }],
    });
    addModal(buffer, ctx.sr, {
      baseFreq: 310,
      amp: 0.28,
      durationSec: 0.5,
      partials: metalPartials([1, 1.41, 1.97, 2.63], 0.16),
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 0.35,
      amp: 0.45,
      color: 'pink',
      mode: 'lowpass',
      startFreq: 3200,
      endFreq: 300,
      decaySec: 0.09,
      seed: ctx.salt(1),
    });
    return { buffer, reverb: { decaySec: 0.55, wet: 0.22 } };
  },

  stab: (ctx) => {
    const buffer = ctx.mk(0.5);
    addTransient(buffer, ctx.sr, {
      amp: 0.9,
      freq: 4200,
      q: 1.0,
      decaySec: 0.006,
      seed: ctx.seed,
    });
    addModal(buffer, ctx.sr, {
      baseFreq: 820,
      amp: 0.5,
      durationSec: 0.3,
      partials: metalPartials([1, 1.56, 2.57, 3.4], 0.08),
      beatHz: 6,
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 0.16,
      amp: 0.5,
      color: 'white',
      mode: 'highpass',
      startFreq: 2400,
      endFreq: 3600,
      decaySec: 0.045,
      seed: ctx.salt(1),
    });
    return { buffer, reverb: { decaySec: 0.3, wet: 0.16 } };
  },

  // ---- UI, coins & positive cues --------------------------------------------

  pop: (ctx) => {
    const buffer = ctx.mk(0.16);
    addTone(buffer, ctx.sr, {
      durationSec: 0.085,
      freqStart: 520,
      freqEnd: 150,
      amp: 0.8,
      attackSec: 0.0015,
      decaySec: 0.022,
    });
    addTransient(buffer, ctx.sr, {
      amp: 0.3,
      freq: 2900,
      q: 1.2,
      decaySec: 0.003,
      seed: ctx.seed,
    });
    return {
      buffer,
      reverb: { decaySec: 0.1, wet: 0.08 },
      finalize: { drive: 1.2 },
    };
  },

  click: (ctx) => {
    const buffer = ctx.mk(0.07);
    addTransient(buffer, ctx.sr, {
      amp: 0.9,
      freq: 3400,
      q: 1.6,
      decaySec: 0.0025,
      seed: ctx.seed,
    });
    addTone(buffer, ctx.sr, {
      durationSec: 0.03,
      freqStart: 1250,
      freqEnd: 900,
      amp: 0.35,
      attackSec: 0.0008,
      decaySec: 0.006,
    });
    return { buffer, finalize: { drive: 1.1, fadeOutSec: 0.01 } };
  },

  tick: (ctx) => {
    const buffer = ctx.mk(0.1);
    addTransient(buffer, ctx.sr, {
      amp: 0.7,
      freq: 2100,
      q: 1.8,
      decaySec: 0.003,
      seed: ctx.seed,
    });
    addModal(buffer, ctx.sr, {
      baseFreq: 1180,
      amp: 0.5,
      durationSec: 0.06,
      partials: metalPartials([1, 2.2, 3.6], 0.014),
    });
    return {
      buffer,
      reverb: { decaySec: 0.08, wet: 0.06 },
      finalize: { drive: 1.1, fadeOutSec: 0.01 },
    };
  },

  ding: (ctx) => {
    const buffer = ctx.mk(1.2);
    addModal(buffer, ctx.sr, {
      baseFreq: 1318,
      amp: 0.6,
      durationSec: 1.0,
      partials: metalPartials(CHIME_PARTIALS, 0.34),
      beatHz: 1.5,
    });
    addTransient(buffer, ctx.sr, {
      amp: 0.25,
      freq: 5200,
      q: 1.2,
      decaySec: 0.003,
      seed: ctx.seed,
    });
    return {
      buffer,
      reverb: { decaySec: 0.7, wet: 0.22 },
      finalize: { drive: 1.1 },
    };
  },

  chime: (ctx) => {
    const buffer = ctx.mk(1.9);
    [1318.5, 1661.2, 1975.5].forEach((freq, index) => {
      addModal(buffer, ctx.sr, {
        startSec: index * 0.11,
        baseFreq: freq,
        amp: 0.42,
        durationSec: 1.3,
        partials: metalPartials(GLASS_PARTIALS, 0.42),
        beatHz: 2,
      });
    });
    addTransient(buffer, ctx.sr, {
      amp: 0.18,
      freq: 6000,
      q: 1.4,
      decaySec: 0.003,
      seed: ctx.seed,
    });
    return {
      buffer,
      reverb: { decaySec: 1.1, wet: 0.26 },
      finalize: { drive: 1.05 },
    };
  },

  coin: (ctx) => {
    const buffer = ctx.mk(0.7);
    [1975, 2637].forEach((freq, index) => {
      addModal(buffer, ctx.sr, {
        startSec: index * 0.07,
        baseFreq: freq,
        amp: 0.5,
        durationSec: 0.45,
        partials: metalPartials([1, 2.01, 3.02, 4.4], 0.12),
        beatHz: 3,
      });
      addTransient(buffer, ctx.sr, {
        startSec: index * 0.07,
        amp: 0.3,
        freq: 5200,
        q: 1.2,
        decaySec: 0.003,
        seed: ctx.salt(index),
      });
    });
    return {
      buffer,
      reverb: { decaySec: 0.35, wet: 0.14 },
      finalize: { drive: 1.15 },
    };
  },

  cash: (ctx) => {
    const buffer = ctx.mk(0.75);
    addGrains(buffer, ctx.sr, {
      durationSec: 0.3,
      count: 26,
      grainSec: 0.022,
      amp: 0.4,
      color: 'white',
      mode: 'bandpass',
      freqLo: 2600,
      freqHi: 6400,
      q: 1.2,
      seed: ctx.seed,
    });
    [2093, 2794].forEach((freq, index) => {
      addModal(buffer, ctx.sr, {
        startSec: 0.16 + index * 0.075,
        baseFreq: freq,
        amp: 0.45,
        durationSec: 0.4,
        partials: metalPartials([1, 2.02, 3.1], 0.11),
      });
    });
    return {
      buffer,
      reverb: { decaySec: 0.3, wet: 0.13 },
      finalize: { drive: 1.15 },
    };
  },

  bell: (ctx) => {
    const buffer = ctx.mk(2.6);
    addModal(buffer, ctx.sr, {
      baseFreq: 523,
      amp: 0.6,
      durationSec: 2.3,
      partials: metalPartials(BELL_PARTIALS, 0.95),
      beatHz: 0.9,
    });
    addTransient(buffer, ctx.sr, {
      amp: 0.4,
      freq: 2800,
      q: 0.9,
      decaySec: 0.008,
      seed: ctx.seed,
    });
    return {
      buffer,
      reverb: { decaySec: 1.6, wet: 0.26 },
      finalize: { drive: 1.15 },
    };
  },

  temple_bell: (ctx) => {
    const buffer = ctx.mk(3.4);
    addModal(buffer, ctx.sr, {
      baseFreq: 220,
      amp: 0.62,
      durationSec: 3.1,
      partials: metalPartials(BELL_PARTIALS, 1.5),
      attackSec: 0.004,
      beatHz: 0.7,
    });
    addTransient(buffer, ctx.sr, {
      amp: 0.35,
      freq: 1500,
      q: 0.8,
      decaySec: 0.012,
      seed: ctx.seed,
    });
    addTone(buffer, ctx.sr, {
      durationSec: 1.2,
      freqStart: 110,
      freqEnd: 96,
      amp: 0.3,
      decaySec: 0.4,
    });
    return {
      buffer,
      reverb: { decaySec: 2.1, wet: 0.3 },
      finalize: { drive: 1.2 },
    };
  },

  gong: (ctx) => {
    const buffer = ctx.mk(3.6);
    addModal(buffer, ctx.sr, {
      baseFreq: 104,
      amp: 0.6,
      durationSec: 3.3,
      attackSec: 0.06,
      partials: metalPartials(
        [1, 1.48, 2.02, 2.71, 3.44, 4.3, 5.2, 6.4],
        1.9,
      ),
      beatHz: 1.1,
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 0.9,
      amp: 0.22,
      color: 'pink',
      mode: 'bandpass',
      startFreq: 900,
      endFreq: 2600,
      q: 0.8,
      shape: 'swell',
      peakAt: 0.25,
      seed: ctx.seed,
    });
    return {
      buffer,
      reverb: { decaySec: 2.2, wet: 0.3 },
      finalize: { drive: 1.25 },
    };
  },

  success: (ctx) => {
    const buffer = ctx.mk(1.5);
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, index) => {
      addModal(buffer, ctx.sr, {
        startSec: index * 0.085,
        baseFreq: freq,
        amp: 0.42,
        durationSec: 0.9,
        partials: metalPartials(CHIME_PARTIALS, 0.3),
        beatHz: 1.5,
      });
    });
    addNoise(buffer, ctx.sr, {
      startSec: 0.2,
      durationSec: 0.7,
      amp: 0.1,
      color: 'white',
      mode: 'highpass',
      startFreq: 5200,
      endFreq: 7400,
      shape: 'swell',
      peakAt: 0.3,
      seed: ctx.seed,
    });
    return {
      buffer,
      reverb: { decaySec: 0.9, wet: 0.24 },
      finalize: { drive: 1.1 },
    };
  },

  levelup: (ctx) => {
    const buffer = ctx.mk(1.6);
    [587.33, 739.99, 880, 1174.66, 1479.98].forEach((freq, index) => {
      addModal(buffer, ctx.sr, {
        startSec: index * 0.062,
        baseFreq: freq,
        amp: 0.4,
        durationSec: 0.8,
        partials: metalPartials(CHIME_PARTIALS, 0.26),
      });
    });
    addGrains(buffer, ctx.sr, {
      startSec: 0.3,
      durationSec: 0.5,
      count: 18,
      grainSec: 0.02,
      amp: 0.14,
      mode: 'highpass',
      freqLo: 6000,
      freqHi: 9000,
      seed: ctx.seed,
    });
    return {
      buffer,
      reverb: { decaySec: 0.9, wet: 0.24 },
      finalize: { drive: 1.1 },
    };
  },

  reveal: (ctx) => {
    const buffer = ctx.mk(1.4);
    addNoise(buffer, ctx.sr, {
      durationSec: 0.42,
      amp: 0.5,
      color: 'pink',
      mode: 'bandpass',
      startFreq: 600,
      endFreq: 3600,
      q: 1.2,
      shape: 'swell',
      peakAt: 0.85,
      seed: ctx.seed,
    });
    addModal(buffer, ctx.sr, {
      startSec: 0.4,
      baseFreq: 1046.5,
      amp: 0.5,
      durationSec: 0.85,
      partials: metalPartials(CHIME_PARTIALS, 0.3),
      beatHz: 2,
    });
    addNoise(buffer, ctx.sr, {
      startSec: 0.4,
      durationSec: 0.5,
      amp: 0.12,
      color: 'white',
      mode: 'highpass',
      startFreq: 6000,
      endFreq: 8200,
      decaySec: 0.18,
      seed: ctx.salt(1),
    });
    return {
      buffer,
      reverb: { decaySec: 0.9, wet: 0.24 },
      finalize: { drive: 1.1 },
    };
  },

  jump: (ctx) => {
    const buffer = ctx.mk(0.36);
    addNoise(buffer, ctx.sr, {
      durationSec: 0.22,
      amp: 0.5,
      color: 'pink',
      mode: 'bandpass',
      startFreq: 500,
      endFreq: 2400,
      q: 1.4,
      shape: 'swell',
      peakAt: 0.6,
      seed: ctx.seed,
    });
    addTone(buffer, ctx.sr, {
      durationSec: 0.2,
      freqStart: 240,
      freqEnd: 520,
      amp: 0.3,
      shape: 'swell',
      peakAt: 0.55,
    });
    return { buffer, reverb: { decaySec: 0.18, wet: 0.12 } };
  },

  ring: (ctx) => {
    const buffer = ctx.mk(1.3);
    [0, 0.52].forEach((at, index) => {
      for (const freq of [1244, 1568]) {
        addTone(buffer, ctx.sr, {
          startSec: at,
          durationSec: 0.36,
          freqStart: freq,
          amp: 0.3,
          shape: 'flat',
          vibratoHz: 22,
          vibratoDepth: 0.012,
        });
      }
      addTransient(buffer, ctx.sr, {
        startSec: at,
        amp: 0.3,
        freq: 3000,
        q: 1.1,
        decaySec: 0.004,
        seed: ctx.salt(index),
      });
    });
    return {
      buffer,
      reverb: { decaySec: 0.4, wet: 0.16 },
      finalize: { drive: 1.2 },
    };
  },

  applause: (ctx) => {
    const buffer = ctx.mk(2.3);
    addGrains(buffer, ctx.sr, {
      durationSec: 1.9,
      count: 220,
      grainSec: 0.03,
      amp: 0.5,
      color: 'white',
      mode: 'bandpass',
      freqLo: 900,
      freqHi: 3200,
      q: 1.4,
      ampJitter: 0.6,
      density: 'bell',
      seed: ctx.seed,
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 1.9,
      amp: 0.16,
      color: 'pink',
      mode: 'bandpass',
      startFreq: 1400,
      endFreq: 900,
      q: 0.7,
      shape: 'swell',
      peakAt: 0.4,
      seed: ctx.salt(1),
    });
    return {
      buffer,
      reverb: { decaySec: 0.9, wet: 0.28 },
      finalize: { drive: 1.3 },
    };
  },

  // ---- tension, horror & sci-fi ---------------------------------------------

  riser: (ctx) => {
    const buffer = ctx.mk(1.7);
    addNoise(buffer, ctx.sr, {
      durationSec: 1.25,
      amp: 0.75,
      color: 'pink',
      mode: 'bandpass',
      startFreq: 320,
      endFreq: 9000,
      q: 1.3,
      shape: 'swell',
      peakAt: 0.94,
      seed: ctx.seed,
    });
    addTone(buffer, ctx.sr, {
      durationSec: 1.25,
      freqStart: 196,
      freqEnd: 784,
      amp: 0.32,
      waveform: 'saw',
      shape: 'swell',
      peakAt: 0.94,
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 1.25,
      amp: 0.2,
      color: 'white',
      mode: 'highpass',
      startFreq: 5000,
      endFreq: 9000,
      shape: 'swell',
      peakAt: 0.96,
      seed: ctx.salt(1),
    });
    addTransient(buffer, ctx.sr, {
      startSec: 1.24,
      amp: 0.6,
      freq: 3200,
      q: 0.8,
      decaySec: 0.006,
      seed: ctx.salt(2),
    });
    return {
      buffer,
      reverb: { decaySec: 0.45, wet: 0.2 },
      finalize: { drive: 1.5 },
    };
  },

  suspense: (ctx) => {
    const buffer = ctx.mk(2.8);
    [55, 58.27, 82.41].forEach((freq, index) => {
      addTone(buffer, ctx.sr, {
        durationSec: 2.4,
        freqStart: freq,
        amp: 0.5 - index * 0.1,
        shape: 'swell',
        peakAt: 0.55,
        vibratoHz: 0.4 + index * 0.15,
        vibratoDepth: 0.004,
        harmonics: [
          { ratio: 2, amp: 0.45 },
          { ratio: 3, amp: 0.3 },
          { ratio: 5, amp: 0.12 },
        ],
      });
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 2.4,
      amp: 0.3,
      color: 'pink',
      mode: 'bandpass',
      startFreq: 2300,
      endFreq: 2900,
      q: 4,
      shape: 'swell',
      peakAt: 0.6,
      seed: ctx.seed,
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 2.4,
      amp: 0.6,
      color: 'pink',
      mode: 'bandpass',
      startFreq: 380,
      endFreq: 520,
      q: 1.6,
      shape: 'swell',
      peakAt: 0.6,
      seed: ctx.salt(1),
    });
    return {
      buffer,
      reverb: { decaySec: 1.6, wet: 0.3 },
      finalize: { drive: 1.4 },
    };
  },

  heartbeat: (ctx) => {
    const buffer = ctx.mk(1.1);
    for (const [at, freq, amp] of [
      [0, 62, 0.9],
      [0.29, 74, 0.7],
    ] as const) {
      addTone(buffer, ctx.sr, {
        startSec: at,
        durationSec: 0.22,
        freqStart: freq,
        freqEnd: freq * 0.6,
        amp,
        attackSec: 0.006,
        decaySec: 0.055,
        harmonics: [
          { ratio: 2, amp: 0.5 },
          { ratio: 3, amp: 0.25 },
        ],
      });
      addNoise(buffer, ctx.sr, {
        startSec: at,
        durationSec: 0.14,
        amp: 0.9,
        color: 'pink',
        mode: 'bandpass',
        startFreq: 380,
        endFreq: 180,
        q: 1.2,
        decaySec: 0.045,
        seed: ctx.salt(at > 0 ? 1 : 0),
      });
    }
    return { buffer, reverb: { decaySec: 0.35, wet: 0.14 } };
  },

  sting: (ctx) => {
    const buffer = ctx.mk(1.9);
    [196, 207.65, 277.18, 293.66].forEach((freq) => {
      addTone(buffer, ctx.sr, {
        durationSec: 1.2,
        freqStart: freq,
        amp: 0.32,
        waveform: 'saw',
        attackSec: 0.003,
        decaySec: 0.32,
        vibratoHz: 5.5,
        vibratoDepth: 0.004,
      });
      addTone(buffer, ctx.sr, {
        durationSec: 1.2,
        freqStart: freq * 1.003,
        amp: 0.2,
        attackSec: 0.003,
        decaySec: 0.28,
      });
    });
    addTransient(buffer, ctx.sr, {
      amp: 0.8,
      freq: 2600,
      q: 0.7,
      decaySec: 0.01,
      seed: ctx.seed,
    });
    addTone(buffer, ctx.sr, {
      durationSec: 1.1,
      freqStart: 70,
      freqEnd: 40,
      amp: 0.6,
      decaySec: 0.3,
    });
    return {
      buffer,
      reverb: { decaySec: 1.2, wet: 0.28 },
      finalize: { drive: 1.7 },
    };
  },

  scream: (ctx) => {
    const buffer = ctx.mk(1.4);
    addTone(buffer, ctx.sr, {
      durationSec: 0.95,
      freqStart: 760,
      freqEnd: 980,
      amp: 0.3,
      waveform: 'saw',
      shape: 'swell',
      peakAt: 0.35,
      vibratoHz: 7,
      vibratoDepth: 0.02,
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 0.95,
      amp: 0.5,
      color: 'white',
      mode: 'bandpass',
      startFreq: 1300,
      midFreq: 2900,
      endFreq: 1700,
      peakAt: 0.4,
      q: 3,
      shape: 'swell',
      seed: ctx.seed,
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 0.95,
      amp: 0.22,
      color: 'white',
      mode: 'bandpass',
      startFreq: 3400,
      endFreq: 4200,
      q: 4,
      shape: 'swell',
      peakAt: 0.4,
      seed: ctx.salt(1),
    });
    return {
      buffer,
      reverb: { decaySec: 0.8, wet: 0.26 },
      finalize: { drive: 1.8 },
    };
  },

  glitch: (ctx) => {
    const buffer = ctx.mk(0.55);
    const random = createNoise(ctx.seed);
    for (let index = 0; index < 9; index += 1) {
      const at = index * 0.045;
      const freq = 220 * Math.pow(2, Math.round((random() * 0.5 + 0.5) * 18) / 6);
      const length = 0.03 + (random() * 0.5 + 0.5) * 0.02;
      addTone(buffer, ctx.sr, {
        startSec: at,
        durationSec: length,
        freqStart: freq,
        amp: 0.4,
        waveform: index % 3 === 0 ? 'square' : 'saw',
        attackSec: 0.001,
        decaySec: length,
      });
      addTransient(buffer, ctx.sr, {
        startSec: at,
        amp: 0.35,
        freq: 4200,
        q: 1.4,
        decaySec: 0.003,
        seed: ctx.salt(index),
      });
    }
    return {
      buffer,
      reverb: { decaySec: 0.15, wet: 0.08 },
      finalize: { drive: 1.6 },
    };
  },

  laser: (ctx) => {
    const buffer = ctx.mk(0.55);
    addTone(buffer, ctx.sr, {
      durationSec: 0.34,
      freqStart: 2100,
      freqEnd: 210,
      amp: 0.55,
      waveform: 'saw',
      attackSec: 0.002,
      decaySec: 0.11,
    });
    addTone(buffer, ctx.sr, {
      durationSec: 0.34,
      freqStart: 1050,
      freqEnd: 105,
      amp: 0.35,
      attackSec: 0.002,
      decaySec: 0.13,
    });
    addTransient(buffer, ctx.sr, {
      amp: 0.5,
      freq: 5000,
      q: 1.0,
      decaySec: 0.004,
      seed: ctx.seed,
    });
    return { buffer, reverb: { decaySec: 0.3, wet: 0.16 } };
  },

  zap: (ctx) => {
    const buffer = ctx.mk(0.5);
    addNoise(buffer, ctx.sr, {
      durationSec: 0.3,
      amp: 0.6,
      color: 'white',
      mode: 'bandpass',
      startFreq: 2600,
      endFreq: 900,
      q: 2.2,
      decaySec: 0.09,
      seed: ctx.seed,
    });
    addTone(buffer, ctx.sr, {
      durationSec: 0.28,
      freqStart: 960,
      freqEnd: 180,
      amp: 0.4,
      waveform: 'square',
      decaySec: 0.08,
    });
    addTransient(buffer, ctx.sr, {
      amp: 0.6,
      freq: 4200,
      q: 0.9,
      decaySec: 0.005,
      seed: ctx.salt(1),
    });
    return { buffer, reverb: { decaySec: 0.25, wet: 0.14 } };
  },

  thunder: (ctx) => {
    const buffer = ctx.mk(3.0);
    addNoise(buffer, ctx.sr, {
      durationSec: 0.16,
      amp: 0.8,
      color: 'white',
      mode: 'highpass',
      startFreq: 900,
      endFreq: 1600,
      decaySec: 0.05,
      seed: ctx.seed,
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 2.6,
      amp: 0.9,
      color: 'brown',
      mode: 'lowpass',
      startFreq: 320,
      endFreq: 70,
      q: 0.9,
      decaySec: 0.9,
      seed: ctx.salt(1),
    });
    addNoise(buffer, ctx.sr, {
      startSec: 0.3,
      durationSec: 2.2,
      amp: 0.4,
      color: 'pink',
      mode: 'lowpass',
      startFreq: 900,
      endFreq: 180,
      decaySec: 0.7,
      seed: ctx.salt(2),
    });
    addTone(buffer, ctx.sr, {
      durationSec: 1.6,
      freqStart: 62,
      freqEnd: 30,
      amp: 0.5,
      decaySec: 0.5,
    });
    return {
      buffer,
      reverb: { decaySec: 1.9, wet: 0.34 },
      finalize: { drive: 1.8 },
    };
  },

  roar: (ctx) => {
    const buffer = ctx.mk(1.8);
    addTone(buffer, ctx.sr, {
      durationSec: 1.25,
      freqStart: 96,
      freqEnd: 74,
      amp: 0.5,
      waveform: 'saw',
      shape: 'swell',
      peakAt: 0.3,
      vibratoHz: 11,
      vibratoDepth: 0.03,
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 1.25,
      amp: 0.6,
      color: 'pink',
      mode: 'bandpass',
      startFreq: 420,
      midFreq: 950,
      endFreq: 520,
      peakAt: 0.3,
      q: 2.2,
      shape: 'swell',
      seed: ctx.seed,
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 1.25,
      amp: 0.3,
      color: 'white',
      mode: 'bandpass',
      startFreq: 2100,
      endFreq: 1500,
      q: 3,
      shape: 'swell',
      peakAt: 0.35,
      seed: ctx.salt(1),
    });
    return {
      buffer,
      reverb: { decaySec: 1.0, wet: 0.28 },
      finalize: { drive: 2 },
    };
  },

  conch: (ctx) => {
    const buffer = ctx.mk(2.0);
    addTone(buffer, ctx.sr, {
      durationSec: 1.5,
      freqStart: 174,
      freqEnd: 233,
      amp: 0.45,
      waveform: 'saw',
      shape: 'swell',
      peakAt: 0.35,
      vibratoHz: 4.5,
      vibratoDepth: 0.006,
      harmonics: [{ ratio: 2, amp: 0.25 }],
    });
    addTone(buffer, ctx.sr, {
      durationSec: 1.5,
      freqStart: 261,
      freqEnd: 349,
      amp: 0.22,
      shape: 'swell',
      peakAt: 0.35,
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 1.4,
      amp: 0.12,
      color: 'pink',
      mode: 'bandpass',
      startFreq: 700,
      endFreq: 1200,
      q: 1.4,
      shape: 'swell',
      peakAt: 0.3,
      seed: ctx.seed,
    });
    return {
      buffer,
      reverb: { decaySec: 1.3, wet: 0.28 },
      finalize: { drive: 1.5 },
    };
  },

  damru: (ctx) => {
    const buffer = ctx.mk(1.2);
    for (let index = 0; index < 10; index += 1) {
      const at = index * 0.075;
      const amp = 0.4 + 0.35 * Math.sin((Math.PI * index) / 9);
      addModal(buffer, ctx.sr, {
        startSec: at,
        baseFreq: index % 2 === 0 ? 420 : 560,
        amp,
        durationSec: 0.09,
        partials: metalPartials([1, 1.6, 2.3], 0.022),
      });
      addTransient(buffer, ctx.sr, {
        startSec: at,
        amp: amp * 0.5,
        freq: 2400,
        q: 1.1,
        decaySec: 0.003,
        seed: ctx.salt(index),
      });
    }
    return { buffer, reverb: { decaySec: 0.4, wet: 0.18 } };
  },

  om: (ctx) => {
    const buffer = ctx.mk(3.2);
    [110, 165, 220].forEach((freq, index) => {
      addTone(buffer, ctx.sr, {
        durationSec: 2.8,
        freqStart: freq,
        amp: 0.42 - index * 0.1,
        shape: 'swell',
        peakAt: 0.4,
        vibratoHz: 0.3,
        vibratoDepth: 0.003,
      });
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 2.8,
      amp: 0.12,
      color: 'pink',
      mode: 'bandpass',
      startFreq: 500,
      endFreq: 800,
      q: 1.2,
      shape: 'swell',
      peakAt: 0.4,
      seed: ctx.seed,
    });
    return {
      buffer,
      reverb: { decaySec: 1.9, wet: 0.3 },
      finalize: { drive: 1.3 },
    };
  },

  flute: (ctx) => {
    const buffer = ctx.mk(1.7);
    addTone(buffer, ctx.sr, {
      durationSec: 1.25,
      freqStart: 587.33,
      freqEnd: 659.25,
      amp: 0.42,
      shape: 'swell',
      peakAt: 0.25,
      vibratoHz: 5.2,
      vibratoDepth: 0.006,
      harmonics: [{ ratio: 2, amp: 0.12 }],
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 1.2,
      amp: 0.14,
      color: 'pink',
      mode: 'bandpass',
      startFreq: 2200,
      endFreq: 2800,
      q: 2.4,
      shape: 'swell',
      peakAt: 0.25,
      seed: ctx.seed,
    });
    return {
      buffer,
      reverb: { decaySec: 1.1, wet: 0.26 },
      finalize: { drive: 1.2 },
    };
  },

  // ---- ambience & environment ----------------------------------------------

  wind: (ctx) => {
    const buffer = ctx.mk(3.2);
    addNoise(buffer, ctx.sr, {
      durationSec: 2.9,
      amp: 0.8,
      color: 'pink',
      mode: 'bandpass',
      startFreq: 320,
      midFreq: 780,
      endFreq: 380,
      peakAt: 0.45,
      q: 1.6,
      shape: 'swell',
      seed: ctx.seed,
    });
    addNoise(buffer, ctx.sr, {
      startSec: 0.3,
      durationSec: 2.4,
      amp: 0.45,
      color: 'pink',
      mode: 'bandpass',
      startFreq: 900,
      midFreq: 1500,
      endFreq: 950,
      peakAt: 0.5,
      q: 3.2,
      shape: 'swell',
      seed: ctx.salt(1),
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 2.9,
      amp: 0.35,
      color: 'brown',
      mode: 'lowpass',
      startFreq: 150,
      endFreq: 110,
      shape: 'swell',
      peakAt: 0.45,
      seed: ctx.salt(2),
    });
    return { buffer, reverb: { decaySec: 0.9, wet: 0.2 } };
  },

  rain: (ctx) => {
    const buffer = ctx.mk(2.8);
    addNoise(buffer, ctx.sr, {
      durationSec: 2.5,
      amp: 0.5,
      color: 'pink',
      mode: 'bandpass',
      startFreq: 1800,
      endFreq: 2400,
      q: 0.7,
      shape: 'swell',
      peakAt: 0.3,
      seed: ctx.seed,
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 2.5,
      amp: 0.3,
      color: 'brown',
      mode: 'lowpass',
      startFreq: 260,
      endFreq: 220,
      shape: 'swell',
      peakAt: 0.3,
      seed: ctx.salt(1),
    });
    addGrains(buffer, ctx.sr, {
      durationSec: 2.4,
      count: 90,
      grainSec: 0.02,
      amp: 0.5,
      color: 'white',
      freqLo: 1500,
      freqHi: 4200,
      q: 1.2,
      ampJitter: 0.8,
      seed: ctx.salt(2),
    });
    return { buffer, reverb: { decaySec: 0.5, wet: 0.12 } };
  },

  fire_crackle: (ctx) => {
    const buffer = ctx.mk(2.6);
    addNoise(buffer, ctx.sr, {
      durationSec: 2.3,
      amp: 0.35,
      color: 'brown',
      mode: 'lowpass',
      startFreq: 340,
      endFreq: 300,
      shape: 'swell',
      peakAt: 0.25,
      seed: ctx.seed,
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 2.3,
      amp: 0.18,
      color: 'pink',
      mode: 'bandpass',
      startFreq: 700,
      endFreq: 900,
      q: 0.9,
      shape: 'swell',
      peakAt: 0.25,
      seed: ctx.salt(1),
    });
    addGrains(buffer, ctx.sr, {
      durationSec: 2.2,
      count: 46,
      grainSec: 0.012,
      amp: 0.9,
      color: 'white',
      freqLo: 1400,
      freqHi: 5200,
      q: 1.6,
      ampJitter: 1,
      seed: ctx.salt(2),
    });
    return { buffer, reverb: { decaySec: 0.4, wet: 0.1 } };
  },

  engine: (ctx) => {
    const buffer = ctx.mk(2.6);
    [62, 93, 124].forEach((freq, index) => {
      addTone(buffer, ctx.sr, {
        durationSec: 2.2,
        freqStart: freq * 0.8,
        freqEnd: freq * 1.25,
        amp: 0.5 - index * 0.12,
        waveform: 'saw',
        shape: 'swell',
        peakAt: 0.4,
      });
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 2.2,
      amp: 0.3,
      color: 'brown',
      mode: 'bandpass',
      startFreq: 260,
      endFreq: 420,
      q: 1.2,
      shape: 'swell',
      peakAt: 0.4,
      seed: ctx.seed,
    });
    for (let index = 0; index < 26; index += 1) {
      addTransient(buffer, ctx.sr, {
        startSec: index * 0.082,
        amp: 0.16,
        freq: 520,
        q: 1.1,
        decaySec: 0.005,
        seed: ctx.salt(index),
      });
    }
    return {
      buffer,
      reverb: { decaySec: 0.6, wet: 0.16 },
      finalize: { drive: 1.5 },
    };
  },

  footsteps: (ctx) => {
    const buffer = ctx.mk(1.7);
    for (let index = 0; index < 5; index += 1) {
      const at = index * 0.31;
      addNoise(buffer, ctx.sr, {
        startSec: at,
        durationSec: 0.13,
        amp: 0.85,
        color: 'pink',
        mode: 'bandpass',
        startFreq: 420,
        endFreq: 240,
        q: 1.3,
        shape: 'decay',
        attackSec: 0.004,
        decaySec: 0.035,
        seed: ctx.salt(index),
      });
      addTransient(buffer, ctx.sr, {
        startSec: at,
        amp: 0.3,
        freq: 1300,
        q: 1,
        decaySec: 0.004,
        seed: ctx.salt(index + 20),
      });
      addNoise(buffer, ctx.sr, {
        startSec: at + 0.06,
        durationSec: 0.07,
        amp: 0.2,
        color: 'white',
        mode: 'bandpass',
        startFreq: 2600,
        endFreq: 1800,
        q: 1.2,
        shape: 'decay',
        attackSec: 0.003,
        decaySec: 0.02,
        seed: ctx.salt(index + 40),
      });
    }
    return { buffer, reverb: { decaySec: 0.35, wet: 0.18 } };
  },

  door_creak: (ctx) => {
    const buffer = ctx.mk(1.5);
    addTone(buffer, ctx.sr, {
      durationSec: 1.05,
      freqStart: 210,
      freqEnd: 330,
      amp: 0.4,
      waveform: 'saw',
      shape: 'swell',
      peakAt: 0.5,
      vibratoHz: 9,
      vibratoDepth: 0.035,
    });
    addTone(buffer, ctx.sr, {
      durationSec: 1.05,
      freqStart: 317,
      freqEnd: 498,
      amp: 0.22,
      waveform: 'saw',
      shape: 'swell',
      peakAt: 0.55,
      vibratoHz: 13,
      vibratoDepth: 0.04,
    });
    addGrains(buffer, ctx.sr, {
      durationSec: 1.0,
      count: 70,
      grainSec: 0.01,
      amp: 0.45,
      color: 'white',
      freqLo: 900,
      freqHi: 2600,
      q: 2.2,
      ampJitter: 0.9,
      density: 'bell',
      seed: ctx.salt(1),
    });
    return {
      buffer,
      reverb: { decaySec: 0.5, wet: 0.2 },
      finalize: { drive: 1.4 },
    };
  },

  siren: (ctx) => {
    const buffer = ctx.mk(2.4);
    addTone(buffer, ctx.sr, {
      durationSec: 2.1,
      freqStart: 560,
      freqEnd: 1120,
      amp: 0.5,
      waveform: 'saw',
      shape: 'swell',
      peakAt: 0.2,
      harmonics: [{ ratio: 2, amp: 0.2 }],
    });
    addTone(buffer, ctx.sr, {
      durationSec: 2.1,
      freqStart: 1120,
      freqEnd: 560,
      amp: 0.4,
      waveform: 'saw',
      shape: 'swell',
      peakAt: 0.2,
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 2.1,
      amp: 0.1,
      color: 'pink',
      mode: 'bandpass',
      startFreq: 1500,
      endFreq: 2200,
      q: 1.4,
      shape: 'swell',
      peakAt: 0.2,
      seed: ctx.seed,
    });
    return {
      buffer,
      reverb: { decaySec: 0.9, wet: 0.26 },
      finalize: { drive: 1.3 },
    };
  },

  typing: (ctx) => {
    const buffer = ctx.mk(1.6);
    for (let index = 0; index < 14; index += 1) {
      const at = index * 0.1 + ((index * 37) % 5) * 0.006;
      addTransient(buffer, ctx.sr, {
        startSec: at,
        amp: 0.55,
        freq: 2100,
        q: 1.2,
        decaySec: 0.003,
        seed: ctx.salt(index),
      });
      addNoise(buffer, ctx.sr, {
        startSec: at,
        durationSec: 0.05,
        amp: 0.3,
        color: 'pink',
        mode: 'bandpass',
        startFreq: 700,
        endFreq: 500,
        q: 1.3,
        shape: 'decay',
        attackSec: 0.002,
        decaySec: 0.012,
        seed: ctx.salt(index + 30),
      });
    }
    return { buffer, reverb: { decaySec: 0.25, wet: 0.12 } };
  },

  // ---- detail & reaction ---------------------------------------------------

  sword: (ctx) => {
    const buffer = ctx.mk(0.9);
    addNoise(buffer, ctx.sr, {
      durationSec: 0.26,
      amp: 0.7,
      color: 'white',
      startFreq: 2600,
      endFreq: 5200,
      q: 1.8,
      shape: 'swell',
      peakAt: 0.6,
      seed: ctx.seed,
    });
    addModal(buffer, ctx.sr, {
      startSec: 0.12,
      baseFreq: 1750,
      amp: 0.5,
      durationSec: 0.7,
      partials: metalPartials([1, 2.32, 3.87, 5.13], 0.42),
      beatHz: 2.5,
    });
    return { buffer, reverb: { decaySec: 0.5, wet: 0.2 } };
  },

  glass_break: (ctx) => {
    const buffer = ctx.mk(1.2);
    addTransient(buffer, ctx.sr, {
      amp: 0.9,
      freq: 3200,
      q: 0.8,
      decaySec: 0.006,
      seed: ctx.seed,
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 0.12,
      amp: 0.6,
      color: 'white',
      mode: 'highpass',
      startFreq: 2200,
      endFreq: 3400,
      q: 0.8,
      shape: 'decay',
      attackSec: 0.001,
      decaySec: 0.03,
      seed: ctx.salt(1),
    });
    addModal(buffer, ctx.sr, {
      baseFreq: 2100,
      amp: 0.4,
      durationSec: 0.4,
      partials: GLASS_PARTIALS.map((ratio, index) => ({
        ratio,
        amp: 1 / (1 + index * 0.4),
        decaySec: 0.09 / (1 + index * 0.4),
      })),
    });
    addGrains(buffer, ctx.sr, {
      startSec: 0.03,
      durationSec: 0.7,
      count: 38,
      grainSec: 0.012,
      amp: 0.55,
      color: 'white',
      freqLo: 2400,
      freqHi: 6200,
      q: 2.4,
      ampJitter: 0.9,
      seed: ctx.salt(2),
    });
    return { buffer, reverb: { decaySec: 0.5, wet: 0.18 } };
  },

  crowd_gasp: (ctx) => {
    const buffer = ctx.mk(1.7);
    addNoise(buffer, ctx.sr, {
      durationSec: 1.0,
      amp: 0.7,
      color: 'pink',
      mode: 'bandpass',
      startFreq: 600,
      midFreq: 1250,
      endFreq: 720,
      peakAt: 0.25,
      q: 1.4,
      shape: 'swell',
      seed: ctx.seed,
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 1.0,
      amp: 0.35,
      color: 'pink',
      mode: 'bandpass',
      startFreq: 1900,
      midFreq: 2700,
      endFreq: 1900,
      peakAt: 0.25,
      q: 1.8,
      shape: 'swell',
      seed: ctx.salt(1),
    });
    addGrains(buffer, ctx.sr, {
      durationSec: 0.9,
      count: 30,
      grainSec: 0.09,
      amp: 0.3,
      color: 'pink',
      freqLo: 500,
      freqHi: 1400,
      q: 2.2,
      ampJitter: 0.7,
      density: 'bell',
      seed: ctx.salt(2),
    });
    return { buffer, reverb: { decaySec: 0.9, wet: 0.3 } };
  },

  notification: (ctx) => {
    const buffer = ctx.mk(0.9);
    [0, 0.13].forEach((at, index) => {
      addTone(buffer, ctx.sr, {
        startSec: at,
        durationSec: 0.45,
        freqStart: index === 0 ? 880 : 1318.5,
        amp: 0.5,
        shape: 'decay',
        attackSec: 0.006,
        decaySec: 0.13,
        harmonics: [{ ratio: 2, amp: 0.14 }],
      });
    });
    addTransient(buffer, ctx.sr, {
      amp: 0.18,
      freq: 2400,
      q: 1,
      decaySec: 0.003,
      seed: ctx.seed,
    });
    return { buffer, reverb: { decaySec: 0.45, wet: 0.18 } };
  },

  // ---- cinematic accents ---------------------------------------------------

  sub_drop: (ctx) => {
    const buffer = ctx.mk(2.0);
    addTone(buffer, ctx.sr, {
      durationSec: 1.6,
      freqStart: 130,
      freqEnd: 34,
      amp: 0.9,
      shape: 'decay',
      attackSec: 0.01,
      decaySec: 0.55,
      harmonics: [
        { ratio: 2, amp: 0.45 },
        { ratio: 3, amp: 0.25 },
      ],
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 0.5,
      amp: 0.35,
      color: 'pink',
      mode: 'bandpass',
      startFreq: 700,
      endFreq: 260,
      q: 1.1,
      shape: 'decay',
      attackSec: 0.004,
      decaySec: 0.12,
      seed: ctx.seed,
    });
    return { buffer, reverb: { decaySec: 1.1, wet: 0.2 } };
  },

  braam: (ctx) => {
    const buffer = ctx.mk(3.0);
    [55, 82.4, 110].forEach((freq, index) => {
      addTone(buffer, ctx.sr, {
        durationSec: 2.4,
        freqStart: freq,
        amp: 0.5 - index * 0.1,
        waveform: 'saw',
        shape: 'swell',
        peakAt: 0.16,
        harmonics: [
          { ratio: 2, amp: 0.3 },
          { ratio: 3, amp: 0.18 },
        ],
      });
    });
    addNoise(buffer, ctx.sr, {
      durationSec: 2.4,
      amp: 0.3,
      color: 'pink',
      mode: 'bandpass',
      startFreq: 420,
      endFreq: 620,
      q: 1.3,
      shape: 'swell',
      peakAt: 0.16,
      seed: ctx.seed,
    });
    addTransient(buffer, ctx.sr, {
      amp: 0.4,
      freq: 900,
      q: 0.9,
      decaySec: 0.012,
      seed: ctx.salt(1),
    });
    return {
      buffer,
      reverb: { decaySec: 2.0, wet: 0.3 },
      finalize: { drive: 1.8 },
    };
  },
};

/**
 * Renders a deterministic, layered sound effect.
 * The result is soft-clipped, peak-normalized and cached per type and rate, so
 * it can be played through Web Audio or inspected offline without DOM APIs.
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
  const rendered = RECIPES[sfx]({
    sr: rate,
    seed,
    mk: (durationSec) =>
      new Float32Array(Math.max(1, Math.ceil(rate * durationSec))),
    salt: (index) => hashString(`${sfx}:${index}`),
  });

  if (rendered.reverb) {
    addReverb(rendered.buffer, rate, rendered.reverb);
  }
  const finalized = finalize(rendered.buffer, rate, sfx, rendered.finalize);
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

export { scheduleProceduralBgm } from "./bgmSynth";
export { scheduleProceduralAmbience } from "./ambienceSynth";
