const MIN_FREQ_HZ = 40;
const MAX_FREQ_HZ = 14000;
const MAX_WINDOW_SIZE = 1024;

/** Speech/singing formant window used to separate vocals from sub-bass hits. */
export const VOCAL_MIN_HZ = 300;
export const VOCAL_MAX_HZ = 3400;

const BASS_BAND_COUNT = 4;
const BASS_LEAK = 0.55;
const ATTACK_SEC = 0.045;
const RELEASE_SEC = 0.12;
const ENVELOPE_SMOOTH_SEC = 0.25;
const MERGE_GAP_SEC = 0.6;
const MIN_VOCAL_BURST_SEC = 0.35;

export interface VocalSegment {
  startSec: number;
  endSec: number;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function bandIndexForFrequency(frequencyHz: number, bandCount: number): number {
  const safeBands = Math.max(1, Math.floor(bandCount));
  const clampedFrequency = Math.min(
    MAX_FREQ_HZ,
    Math.max(MIN_FREQ_HZ, frequencyHz),
  );
  const ratio = MAX_FREQ_HZ / MIN_FREQ_HZ;
  const index =
    (Math.log(clampedFrequency / MIN_FREQ_HZ) / Math.log(ratio)) *
    (safeBands - 1);
  return Math.min(safeBands - 1, Math.max(0, Math.round(index)));
}

function vocalBandRange(bandCount: number): {
  startBand: number;
  endBand: number;
} {
  const safeBands = Math.max(1, Math.floor(bandCount));
  const startBand = Math.min(
    safeBands - 1,
    bandIndexForFrequency(VOCAL_MIN_HZ, safeBands),
  );
  const endBand = Math.min(
    safeBands - 1,
    Math.max(startBand, bandIndexForFrequency(VOCAL_MAX_HZ, safeBands)),
  );
  return { startBand, endBand };
}

/**
 * Deterministic Hann-windowed Goertzel spectrum extraction at a fixed FPS.
 * Returns a packed `totalFrames * bandCount` Float32Array normalized to [0, 1].
 */
export function extractAudioBandsPerFrame(
  pcmData: Float32Array,
  sampleRate: number,
  fps = 30,
  bandCount = 24,
): Float32Array {
  const safeFps = Math.max(1, Math.floor(fps));
  const safeBands = Math.max(1, Math.floor(bandCount));
  const safeRate = Math.max(1, sampleRate);
  const totalFrames = Math.max(
    1,
    Math.ceil((pcmData.length / safeRate) * safeFps),
  );
  const packed = new Float32Array(totalFrames * safeBands);

  if (pcmData.length === 0) {
    return packed;
  }

  const windowSize = Math.min(
    MAX_WINDOW_SIZE,
    Math.max(64, Math.floor(safeRate / safeFps)),
  );
  const hann = new Float32Array(windowSize);
  let hannSum = 0;
  for (let i = 0; i < windowSize; i += 1) {
    const weight =
      windowSize > 1
        ? 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (windowSize - 1))
        : 1;
    hann[i] = weight;
    hannSum += weight;
  }
  const normalization = hannSum > 0 ? hannSum : 1;

  const coeffs = new Float32Array(safeBands);
  const tilt = new Float32Array(safeBands);
  const ratio =
    safeBands > 1 ? Math.pow(MAX_FREQ_HZ / MIN_FREQ_HZ, 1 / (safeBands - 1)) : 1;
  for (let band = 0; band < safeBands; band += 1) {
    const frequency = MIN_FREQ_HZ * Math.pow(ratio, band);
    const k = 0.5 + (windowSize * frequency) / safeRate;
    coeffs[band] = 2 * Math.cos((2 * Math.PI * k) / windowSize);
    tilt[band] = 1 + (band / Math.max(1, safeBands - 1)) * 1.35;
  }

  const previous = new Float32Array(safeBands);
  const raw = new Float32Array(totalFrames * safeBands);
  let globalMax = 0;
  const hop = safeRate / safeFps;

  for (let frame = 0; frame < totalFrames; frame += 1) {
    const frameStart = Math.floor(frame * hop - windowSize / 2);
    const start = Math.max(0, frameStart);
    const end = Math.min(pcmData.length, frameStart + windowSize);
    const available = end - start;
    const offset = frame * safeBands;

    if (available <= 0) {
      continue;
    }

    for (let band = 0; band < safeBands; band += 1) {
      const coeff = coeffs[band];
      let s0 = 0;
      let s1 = 0;
      let s2 = 0;

      for (let i = 0; i < available; i += 1) {
        const sample = pcmData[start + i] * hann[i];
        s0 = sample + coeff * s1 - s2;
        s2 = s1;
        s1 = s0;
      }

      const power = Math.max(0, s1 * s1 + s2 * s2 - coeff * s1 * s2);
      const amplitude = Math.sqrt(power) / normalization;
      const compressed = Math.log1p(amplitude * 140) * tilt[band];
      const attack = compressed > previous[band] ? 0.6 : 0.22;
      const smoothed =
        previous[band] + (compressed - previous[band]) * attack;
      previous[band] = smoothed;
      raw[offset + band] = smoothed;
      if (smoothed > globalMax) globalMax = smoothed;
    }
  }

  if (globalMax <= 1e-6) {
    return packed;
  }

  const scale = 1 / globalMax;
  for (let i = 0; i < raw.length; i += 1) {
    packed[i] = clamp01(raw[i] * scale);
  }
  return packed;
}

/**
 * Returns the `bandCount` values for a frame, zero-filled when the frame is out
 * of bounds or only partially available.
 */
export function getFrameBands(
  packedBands: Float32Array,
  frameIndex: number,
  bandCount = 24,
): Float32Array {
  const safeBands = Math.max(1, Math.floor(bandCount));
  const out = new Float32Array(safeBands);
  if (!Number.isFinite(frameIndex)) {
    return out;
  }

  const frame = Math.floor(frameIndex);
  if (frame < 0) {
    return out;
  }

  const offset = frame * safeBands;
  if (offset >= packedBands.length) {
    return out;
  }

  const available = Math.min(safeBands, packedBands.length - offset);
  out.set(packedBands.subarray(offset, offset + available));
  return out;
}

const STFT_SIZE = 1024;
const SIDE_SUPPRESSION = 0.85;
const HPSS_TIME_MEDIAN = 9;
const HPSS_FREQ_MEDIAN = 9;
const PROB_VOCAL_MIN_HZ = 250;
const PROB_VOCAL_MAX_HZ = 3800;
const PROB_ATTACK_SEC = 0.04;
const PROB_RELEASE_SEC = 0.11;
const PROB_MODULATION_LOW_HZ = 3;
const PROB_MODULATION_HIGH_HZ = 6;

interface FftPlan {
  size: number;
  reverse: Uint32Array;
  cos: Float64Array;
  sin: Float64Array;
}

let cachedFftPlan: FftPlan | null = null;
let cachedHannWindow: Float64Array | null = null;

/** Recursively halved, in-place radix-2 FFT plan (deterministic, no deps). */
function getFftPlan(size: number): FftPlan {
  if (cachedFftPlan && cachedFftPlan.size === size) return cachedFftPlan;

  let bits = 0;
  while (1 << bits < size) bits += 1;
  const reverse = new Uint32Array(size);
  for (let index = 0; index < size; index += 1) {
    let reversed = 0;
    for (let bit = 0; bit < bits; bit += 1) {
      reversed |= ((index >> bit) & 1) << (bits - 1 - bit);
    }
    reverse[index] = reversed;
  }

  const half = size >> 1;
  const cos = new Float64Array(half);
  const sin = new Float64Array(half);
  for (let index = 0; index < half; index += 1) {
    const angle = (-2 * Math.PI * index) / size;
    cos[index] = Math.cos(angle);
    sin[index] = Math.sin(angle);
  }

  cachedFftPlan = { size, reverse, cos, sin };
  return cachedFftPlan;
}

function getHannWindow(size: number): Float64Array {
  if (cachedHannWindow && cachedHannWindow.length === size) {
    return cachedHannWindow;
  }
  const window = new Float64Array(size);
  for (let index = 0; index < size; index += 1) {
    window[index] =
      size > 1 ? 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / (size - 1)) : 1;
  }
  cachedHannWindow = window;
  return cachedHannWindow;
}

function fftInPlace(
  plan: FftPlan,
  re: Float64Array,
  im: Float64Array,
): void {
  const { size, reverse, cos, sin } = plan;
  for (let index = 0; index < size; index += 1) {
    const target = reverse[index];
    if (target > index) {
      const tempRe = re[index];
      re[index] = re[target];
      re[target] = tempRe;
      const tempIm = im[index];
      im[index] = im[target];
      im[target] = tempIm;
    }
  }

  for (let length = 2; length <= size; length <<= 1) {
    const half = length >> 1;
    const step = size / length;
    for (let base = 0; base < size; base += length) {
      for (let k = 0; k < half; k += 1) {
        const twiddle = k * step;
        const wr = cos[twiddle];
        const wi = sin[twiddle];
        const even = base + k;
        const odd = even + half;
        const oddRe = re[odd] * wr - im[odd] * wi;
        const oddIm = re[odd] * wi + im[odd] * wr;
        re[odd] = re[even] - oddRe;
        im[odd] = im[even] - oddIm;
        re[even] += oddRe;
        im[even] += oddIm;
      }
    }
  }
}

function medianOfScratch(scratch: Float64Array, count: number): number {
  for (let index = 1; index < count; index += 1) {
    const value = scratch[index];
    let cursor = index - 1;
    while (cursor >= 0 && scratch[cursor] > value) {
      scratch[cursor + 1] = scratch[cursor];
      cursor -= 1;
    }
    scratch[cursor + 1] = value;
  }
  return scratch[count >> 1];
}

/** Percentile over a positive-valued feature curve (sorted copy, no mutation). */
function featurePercentile(values: Float32Array, fraction: number): number {
  if (values.length === 0) return 0;
  const sorted = Float32Array.from(values).sort();
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.round((sorted.length - 1) * fraction)),
  );
  return sorted[index] ?? 0;
}

/** Robust 0..1 squash using the 10th/95th percentile spread of the feature. */
function normalizeFeature(values: Float32Array): Float32Array {
  const out = new Float32Array(values.length);
  if (values.length === 0) return out;
  const low = featurePercentile(values, 0.1);
  const high = featurePercentile(values, 0.95);
  const span = high - low;
  if (!(span > 1e-9)) {
    return out;
  }
  for (let index = 0; index < values.length; index += 1) {
    out[index] = clamp01((values[index] - low) / span);
  }
  return out;
}

/**
 * Biquad band-pass envelope. Returns the rectified modulation magnitude so a
 * 3–6 Hz syllable rhythm on the harmonic energy shows up as a strong curve.
 */
function syllabicModulationEnergy(
  values: Float32Array,
  fps: number,
): Float32Array {
  const out = new Float32Array(values.length);
  if (values.length === 0) return out;

  const highHz = Math.min(PROB_MODULATION_HIGH_HZ, fps * 0.4);
  const lowHz = Math.min(PROB_MODULATION_LOW_HZ, highHz * 0.5);
  const centerHz = Math.sqrt(lowHz * highHz);
  if (!(highHz > lowHz) || centerHz <= 0) {
    return out;
  }

  const q = Math.max(0.5, centerHz / (highHz - lowHz));
  const w0 = (2 * Math.PI * centerHz) / fps;
  const cosW0 = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  const b0 = alpha / a0;
  const b2 = -alpha / a0;
  const a1 = (-2 * cosW0) / a0;
  const a2 = (1 - alpha) / a0;

  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  const rectified = new Float32Array(values.length);
  for (let index = 0; index < values.length; index += 1) {
    const input = values[index];
    const filtered = b0 * input + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = input;
    y2 = y1;
    y1 = filtered;
    rectified[index] = Math.abs(filtered);
  }

  const smoothing = Math.max(1, Math.round(fps * 0.1));
  return movingAverageCentered(rectified, smoothing);
}

/**
 * Stereo Mid-Side + HPSS + syllabic-modulation vocal detector.
 *
 * Returns per-frame vocal probability `V[t] in [0, 1]` at `fps`:
 *  1. `Y_center = max(0, |Mid|² - 0.85·|Side|²)` cancels wide stereo instruments.
 *  2. Median-filtered HPSS + Wiener mask `H² / (H² + P²)` removes drums/percussion.
 *  3. Harmonic energy in 250 Hz – 3.8 kHz, spectral crest and 3–6 Hz syllable
 *     modulation are normalized and combined, then attack/release smoothed
 *     (40 ms / 110 ms) and peak-normalized.
 *
 * Pure TypeScript: no DOM, no WebAudio, no model downloads.
 */
export function computeVocalProbabilityCurve(
  channels: Float32Array[],
  sampleRate: number,
  fps = 30,
): Float32Array {
  const safeFps = Math.max(1, Math.floor(fps));
  const safeRate = Math.max(1, sampleRate);
  const left = channels[0];
  if (!left || left.length === 0) {
    return new Float32Array(0);
  }

  const right = channels.length >= 2 ? channels[1] : null;
  const totalFrames = Math.max(
    1,
    Math.ceil((left.length / safeRate) * safeFps),
  );
  const binCount = (STFT_SIZE >> 1) + 1;
  const frequencyPerBin = safeRate / STFT_SIZE;

  const bandStart = Math.max(1, Math.floor(PROB_VOCAL_MIN_HZ / frequencyPerBin));
  const bandEnd = Math.min(
    binCount - 1,
    Math.max(bandStart, Math.ceil(PROB_VOCAL_MAX_HZ / frequencyPerBin)),
  );
  const bandBins = bandEnd - bandStart + 1;
  const empty = new Float32Array(totalFrames);
  if (bandBins <= 0) {
    return empty;
  }

  const plan = getFftPlan(STFT_SIZE);
  const window = getHannWindow(STFT_SIZE);
  let windowSum = 0;
  for (let index = 0; index < STFT_SIZE; index += 1) {
    windowSum += window[index];
  }
  const windowGain = windowSum > 0 ? 2 / windowSum : 1;

  const midRe = new Float64Array(STFT_SIZE);
  const midIm = new Float64Array(STFT_SIZE);
  const sideRe = new Float64Array(STFT_SIZE);
  const sideIm = new Float64Array(STFT_SIZE);

  // Only the vocal band is retained: everything outside is irrelevant to V[t].
  const centerPower = new Float32Array(totalFrames * bandBins);
  const hop = safeRate / safeFps;
  const half = STFT_SIZE >> 1;

  for (let frame = 0; frame < totalFrames; frame += 1) {
    const start = Math.round(frame * hop - half);
    midRe.fill(0);
    midIm.fill(0);
    sideRe.fill(0);
    sideIm.fill(0);

    const from = Math.max(0, -start);
    const to = Math.min(STFT_SIZE, left.length - start);
    for (let index = from; index < to; index += 1) {
      const source = start + index;
      const l = left[source] ?? 0;
      const weight = window[index];
      if (right) {
        const r = right[source] ?? 0;
        midRe[index] = 0.5 * (l + r) * weight;
        sideRe[index] = 0.5 * (l - r) * weight;
      } else {
        midRe[index] = l * weight;
      }
    }

    fftInPlace(plan, midRe, midIm);
    let hasSide = false;
    if (right) {
      fftInPlace(plan, sideRe, sideIm);
      hasSide = true;
    }

    const offset = frame * bandBins;
    for (let bin = bandStart; bin <= bandEnd; bin += 1) {
      const midAmp =
        windowGain * Math.hypot(midRe[bin], midIm[bin]);
      let power = midAmp * midAmp;
      if (hasSide) {
        const sideAmp =
          windowGain * Math.hypot(sideRe[bin], sideIm[bin]);
        power -= SIDE_SUPPRESSION * sideAmp * sideAmp;
      }
      centerPower[offset + (bin - bandStart)] = power > 0 ? power : 0;
    }
  }

  // Harmonic-percussive source separation over the vocal band.
  const harmonic = new Float32Array(centerPower.length);
  const percussive = new Float32Array(centerPower.length);
  const timeHalf = HPSS_TIME_MEDIAN >> 1;
  const freqHalf = HPSS_FREQ_MEDIAN >> 1;
  const scratch = new Float64Array(HPSS_TIME_MEDIAN);

  for (let frame = 0; frame < totalFrames; frame += 1) {
    for (let bin = 0; bin < bandBins; bin += 1) {
      let count = 0;
      for (let step = -timeHalf; step <= timeHalf; step += 1) {
        const neighbour = Math.min(totalFrames - 1, Math.max(0, frame + step));
        scratch[count] = centerPower[neighbour * bandBins + bin];
        count += 1;
      }
      harmonic[frame * bandBins + bin] = medianOfScratch(scratch, count);
    }
  }

  for (let frame = 0; frame < totalFrames; frame += 1) {
    const rowOffset = frame * bandBins;
    for (let bin = 0; bin < bandBins; bin += 1) {
      let count = 0;
      for (let step = -freqHalf; step <= freqHalf; step += 1) {
        const neighbour = Math.min(bandBins - 1, Math.max(0, bin + step));
        scratch[count] = centerPower[rowOffset + neighbour];
        count += 1;
      }
      percussive[rowOffset + bin] = medianOfScratch(scratch, count);
    }
  }

  const harmonicEnergy = new Float32Array(totalFrames);
  const crestFactor = new Float32Array(totalFrames);
  for (let frame = 0; frame < totalFrames; frame += 1) {
    const rowOffset = frame * bandBins;
    let sum = 0;
    let peak = 0;
    for (let bin = 0; bin < bandBins; bin += 1) {
      const h = harmonic[rowOffset + bin];
      const p = percussive[rowOffset + bin];
      const mask = (h * h) / (h * h + p * p + 1e-9);
      const masked = mask * h;
      sum += masked;
      if (masked > peak) peak = masked;
    }
    harmonicEnergy[frame] = sum;
    const mean = sum / bandBins;
    crestFactor[frame] = peak / (mean + 1e-9);
  }

  const energyFeature = new Float32Array(totalFrames);
  const crestFeature = new Float32Array(totalFrames);
  for (let frame = 0; frame < totalFrames; frame += 1) {
    energyFeature[frame] = Math.log1p(harmonicEnergy[frame] * 40);
    crestFeature[frame] = Math.log1p(crestFactor[frame]);
  }

  const energyNorm = normalizeFeature(energyFeature);
  const crestNorm = normalizeFeature(crestFeature);
  const modulationNorm = normalizeFeature(
    syllabicModulationEnergy(energyFeature, safeFps),
  );

  const raw = new Float32Array(totalFrames);
  for (let frame = 0; frame < totalFrames; frame += 1) {
    const voiced = energyNorm[frame];
    if (voiced <= 0) {
      raw[frame] = 0;
      continue;
    }
    // Harmonic (crest) and syllable-rhythm gates separate singing from pads
    // and sustained strings, which are harmonic but have no 3–6 Hz rhythm.
    const crestGate = 0.45 + 0.55 * crestNorm[frame];
    const syllableGate = 0.3 + 0.7 * modulationNorm[frame];
    raw[frame] = voiced * crestGate * syllableGate;
  }

  const attack = 1 - Math.exp(-1 / Math.max(1e-6, PROB_ATTACK_SEC * safeFps));
  const release = 1 - Math.exp(-1 / Math.max(1e-6, PROB_RELEASE_SEC * safeFps));
  const smoothed = new Float32Array(totalFrames);
  let envelope = 0;
  let peak = 0;
  for (let frame = 0; frame < totalFrames; frame += 1) {
    const target = raw[frame];
    envelope += (target - envelope) * (target > envelope ? attack : release);
    smoothed[frame] = envelope;
    if (envelope > peak) peak = envelope;
  }

  if (peak <= 1e-9) {
    return smoothed;
  }
  const scale = 1 / peak;
  for (let frame = 0; frame < totalFrames; frame += 1) {
    smoothed[frame] = clamp01(smoothed[frame] * scale);
  }
  return smoothed;
}

/**
 * Per-frame vocal presence in [0, 1]. When a `vocalProb` curve from
 * `computeVocalProbabilityCurve` is supplied it is used directly; otherwise a
 * mid-range band energy heuristic (~300 Hz – 3.4 kHz) minus the
 * sub-bass/percussion share is used, attack/release smoothed and normalized
 * against the loudest vocal moment in the track.
 */
export function detectVocalActivity(
  packedBands: Float32Array,
  fps = 30,
  bandCount = 24,
  vocalProb?: Float32Array | null,
): Float32Array {
  if (vocalProb && vocalProb.length > 0) {
    const out = new Float32Array(vocalProb.length);
    for (let index = 0; index < vocalProb.length; index += 1) {
      out[index] = clamp01(vocalProb[index]);
    }
    return out;
  }
  const safeBands = Math.max(1, Math.floor(bandCount));
  const safeFps = Math.max(1, Math.floor(fps));
  const totalFrames = Math.floor(packedBands.length / safeBands);
  const out = new Float32Array(totalFrames);
  if (totalFrames === 0) {
    return out;
  }

  const { startBand, endBand } = vocalBandRange(safeBands);
  const vocalBandCount = endBand - startBand + 1;
  const bassBands = Math.min(BASS_BAND_COUNT, safeBands);
  const attack = 1 - Math.exp(-1 / Math.max(1e-6, ATTACK_SEC * safeFps));
  const release = 1 - Math.exp(-1 / Math.max(1e-6, RELEASE_SEC * safeFps));

  let envelope = 0;
  let peak = 0;

  for (let frame = 0; frame < totalFrames; frame += 1) {
    const offset = frame * safeBands;

    let vocalEnergy = 0;
    for (let band = startBand; band <= endBand; band += 1) {
      vocalEnergy += clamp01(packedBands[offset + band] ?? 0);
    }
    vocalEnergy /= vocalBandCount;

    let bassEnergy = 0;
    for (let band = 0; band < bassBands; band += 1) {
      bassEnergy += clamp01(packedBands[offset + band] ?? 0);
    }
    bassEnergy /= Math.max(1, bassBands);

    const presence = Math.max(0, vocalEnergy - bassEnergy * BASS_LEAK);
    const coefficient = presence > envelope ? attack : release;
    envelope += (presence - envelope) * coefficient;
    out[frame] = envelope;
    if (envelope > peak) peak = envelope;
  }

  if (peak <= 1e-6) {
    return out;
  }

  const scale = 1 / peak;
  for (let frame = 0; frame < totalFrames; frame += 1) {
    out[frame] = clamp01(out[frame] * scale);
  }
  return out;
}

function movingAverageCentered(
  values: Float32Array,
  windowSize: number,
): Float32Array {
  const length = values.length;
  const out = new Float32Array(length);
  if (length === 0) return out;

  const half = Math.max(0, Math.floor((Math.max(1, windowSize) - 1) / 2));
  const prefix = new Float64Array(length + 1);
  for (let i = 0; i < length; i += 1) {
    prefix[i + 1] = prefix[i] + values[i];
  }
  for (let i = 0; i < length; i += 1) {
    const from = Math.max(0, i - half);
    const to = Math.min(length, i + half + 1);
    out[i] = (prefix[to] - prefix[from]) / Math.max(1, to - from);
  }
  return out;
}

function percentileOf(values: Float32Array, fraction: number): number {
  if (values.length === 0) return 0;
  const sorted = Float32Array.from(values).sort();
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.round((sorted.length - 1) * fraction)),
  );
  return sorted[index] ?? 0;
}

function countFramesAbove(
  values: Float32Array,
  startFrame: number,
  endFrame: number,
  threshold: number,
): number {
  const from = Math.max(0, Math.floor(startFrame));
  const to = Math.min(values.length, Math.ceil(endFrame));
  let count = 0;
  for (let frame = from; frame < to; frame += 1) {
    if ((values[frame] ?? 0) >= threshold) count += 1;
  }
  return count;
}

function peakWithin(
  values: Float32Array,
  startFrame: number,
  endFrame: number,
): number {
  const from = Math.max(0, Math.floor(startFrame));
  const to = Math.min(values.length, Math.ceil(endFrame));
  let peak = 0;
  for (let frame = from; frame < to; frame += 1) {
    const value = values[frame] ?? 0;
    if (value > peak) peak = value;
  }
  return peak;
}

/**
 * Finds sung regions in a packed band track.
 *
 * The vocal envelope is smoothed over ~0.25s, thresholded above an adaptive
 * noise floor, breath gaps under 0.6s are merged, and transient bursts shorter
 * than 0.35s (snare/hi-hat hits) are discarded. The first segment start is the
 * real `firstVocalSec` (skipping an instrumental intro), the last segment end
 * is `lastVocalSec` (skipping an instrumental outro), and any gap of 2.5s or
 * more between segments is an instrumental break.
 *
 * Pass a `vocalProb` curve (see `computeVocalProbabilityCurve`) to segment the
 * mid-side + HPSS vocal probability instead of the coarse band heuristic.
 */
export function findVocalSegments(
  packedBands: Float32Array,
  fps = 30,
  bandCount = 24,
  vocalProb?: Float32Array | null,
): VocalSegment[] {
  const safeBands = Math.max(1, Math.floor(bandCount));
  const safeFps = Math.max(1, Math.floor(fps));
  const presence = detectVocalActivity(
    packedBands,
    safeFps,
    safeBands,
    vocalProb,
  );
  const totalFrames = presence.length;
  if (totalFrames === 0) {
    return [];
  }

  const windowFrames = Math.max(1, Math.round(ENVELOPE_SMOOTH_SEC * safeFps));
  const envelope = movingAverageCentered(presence, windowFrames);
  const loud = percentileOf(envelope, 0.9);
  const quiet = percentileOf(envelope, 0.25);
  const threshold = Math.min(
    0.75,
    Math.max(0.16, quiet + 0.08, loud * 0.4),
  );
  const releaseThreshold = threshold * 0.6;
  const minBurstFrames = Math.max(1, Math.round(MIN_VOCAL_BURST_SEC * safeFps));

  const candidates: Array<{ startFrame: number; endFrame: number }> = [];
  let openFrame = -1;
  for (let frame = 0; frame < totalFrames; frame += 1) {
    const value = envelope[frame] ?? 0;
    if (openFrame < 0) {
      if (value >= threshold) openFrame = frame;
      continue;
    }
    if (value < releaseThreshold) {
      candidates.push({ startFrame: openFrame, endFrame: frame });
      openFrame = -1;
    }
  }
  if (openFrame >= 0) {
    candidates.push({ startFrame: openFrame, endFrame: totalFrames });
  }

  const merged: Array<{ startFrame: number; endFrame: number }> = [];
  for (const candidate of candidates) {
    const last = merged[merged.length - 1];
    if (
      last &&
      (candidate.startFrame - last.endFrame) / safeFps < MERGE_GAP_SEC
    ) {
      last.endFrame = Math.max(last.endFrame, candidate.endFrame);
    } else {
      merged.push({ ...candidate });
    }
  }

  return merged
    .filter((segment) => {
      if (segment.endFrame - segment.startFrame < minBurstFrames) return false;
      // A real sung phrase holds close to its own peak; a hi-hat/snare hit is a
      // short spike that only survives the smoothing as a decaying tail.
      const segmentPeak = peakWithin(
        presence,
        segment.startFrame,
        segment.endFrame,
      );
      const sustainedFrames = countFramesAbove(
        presence,
        segment.startFrame,
        segment.endFrame,
        segmentPeak * 0.5,
      );
      return sustainedFrames >= minBurstFrames;
    })
    .map((segment) => ({
      startSec: segment.startFrame / safeFps,
      endSec: segment.endFrame / safeFps,
    }));
}
