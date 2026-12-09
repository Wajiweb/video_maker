export interface AudioBufferLike {
  sampleRate: number;
  numberOfChannels: number;
  length: number;
  duration?: number;
  getChannelData(channel: number): Float32Array;
}

function getAudioContextConstructor(): typeof AudioContext {
  const ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!ctor) {
    throw new Error(
      'Web Audio API (AudioContext) is not supported in this browser.',
    );
  }
  return ctor;
}

export function createAudioBufferFromChannels(
  channels: Float32Array[],
  sampleRate: number,
): AudioBuffer {
  if (channels.length === 0 || channels[0].length === 0) {
    throw new Error('Cannot create an empty AudioBuffer.');
  }
  const AudioCtx = getAudioContextConstructor();
  const ctx = new AudioCtx({ sampleRate });
  try {
    const buffer = ctx.createBuffer(channels.length, channels[0].length, sampleRate);
    for (let ch = 0; ch < channels.length; ch += 1) {
      buffer.copyToChannel(new Float32Array(channels[ch]), ch);
    }
    return buffer;
  } finally {
    void ctx.close().catch(() => {});
  }
}

export async function decodeAudioBytes(bytes: ArrayBuffer): Promise<AudioBuffer> {
  const AudioCtx = getAudioContextConstructor();
  const ctx = new AudioCtx();
  try {
    // Copy buffer because decodeAudioData detaches the passed ArrayBuffer in some browsers
    const copy = bytes.slice(0);
    return await ctx.decodeAudioData(copy);
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Unknown decode failure.';
    throw new Error(`Failed to decode audio file: ${reason}`);
  } finally {
    void ctx.close().catch(() => {});
  }
}

export async function decodeAudioFile(file: File | Blob): Promise<AudioBuffer> {
  const bytes = await file.arrayBuffer();
  return decodeAudioBytes(bytes);
}

/**
 * Pure channel-level dead-air trimmer keeping up to `maxSilenceSec` of contiguous silence.
 */
export function computeTrimmedChannels(
  buffer: AudioBufferLike,
  maxSilenceSec = 0.25,
  threshold = 0.015,
): { channels: Float32Array[]; trimmed: boolean } {
  const { sampleRate, numberOfChannels, length } = buffer;
  if (length === 0 || maxSilenceSec < 0) {
    const raw: Float32Array[] = [];
    for (let ch = 0; ch < numberOfChannels; ch += 1) {
      raw.push(new Float32Array(buffer.getChannelData(ch)));
    }
    return { channels: raw, trimmed: false };
  }

  const inputChannels: Float32Array[] = [];
  for (let ch = 0; ch < numberOfChannels; ch += 1) {
    inputChannels.push(buffer.getChannelData(ch));
  }

  // Evaluate amplitude in ~10ms windows so voiced zero-crossings aren't treated as silence
  const windowSize = Math.max(1, Math.floor(sampleRate * 0.01));
  const maxSilentSamples = Math.max(0, Math.floor(sampleRate * maxSilenceSec));
  const keepFlags = new Uint8Array(length);
  let silentRun = 0;

  for (let start = 0; start < length; start += windowSize) {
    const end = Math.min(length, start + windowSize);
    let peak = 0;
    for (let i = start; i < end; i += 1) {
      for (let ch = 0; ch < numberOfChannels; ch += 1) {
        const amp = Math.abs(inputChannels[ch][i]);
        if (amp > peak) peak = amp;
      }
    }

    if (peak < threshold) {
      for (let i = start; i < end; i += 1) {
        if (silentRun < maxSilentSamples) {
          keepFlags[i] = 1;
          silentRun += 1;
        }
      }
    } else {
      silentRun = 0;
      for (let i = start; i < end; i += 1) {
        keepFlags[i] = 1;
      }
    }
  }

  let keptCount = 0;
  for (let i = 0; i < length; i += 1) {
    if (keepFlags[i] === 1) keptCount += 1;
  }

  if (keptCount === length || keptCount === 0) {
    return {
      channels: inputChannels.map((c) => new Float32Array(c)),
      trimmed: false,
    };
  }

  const outChannels = inputChannels.map(() => new Float32Array(keptCount));
  let writeIdx = 0;
  for (let i = 0; i < length; i += 1) {
    if (keepFlags[i] === 1) {
      for (let ch = 0; ch < numberOfChannels; ch += 1) {
        outChannels[ch][writeIdx] = inputChannels[ch][i];
      }
      writeIdx += 1;
    }
  }

  return { channels: outChannels, trimmed: true };
}

export function trimDeadAir(
  buffer: AudioBuffer,
  maxSilenceSec = 0.25,
  threshold = 0.015,
): AudioBuffer {
  const { channels, trimmed } = computeTrimmedChannels(
    buffer,
    maxSilenceSec,
    threshold,
  );
  if (!trimmed) {
    return buffer;
  }
  return createAudioBufferFromChannels(channels, buffer.sampleRate);
}

/**
 * Per-window RMS amplitude across every channel. Window `i` starts at
 * `i * windowSamples` and the final window may be shorter than the rest.
 */
export function computeRmsWindows(
  buffer: AudioBufferLike,
  windowSamples: number,
): Float32Array {
  const step = Math.max(1, Math.floor(windowSamples));
  const { length, numberOfChannels } = buffer;
  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numberOfChannels; ch += 1) {
    channels.push(buffer.getChannelData(ch));
  }

  const windowCount = Math.ceil(length / step);
  const rms = new Float32Array(windowCount);
  for (let w = 0; w < windowCount; w += 1) {
    const start = w * step;
    const end = Math.min(length, start + step);
    const count = (end - start) * numberOfChannels;
    let sumSq = 0;
    for (let i = start; i < end; i += 1) {
      for (let ch = 0; ch < numberOfChannels; ch += 1) {
        const sample = channels[ch][i];
        sumSq += sample * sample;
      }
    }
    rms[w] = count > 0 ? Math.sqrt(sumSq / count) : 0;
  }
  return rms;
}

export function mixAudioBufferToMono(buffer: AudioBufferLike): Float32Array {
  const { numberOfChannels, length } = buffer;
  const mono = new Float32Array(length);
  if (numberOfChannels === 1) {
    mono.set(buffer.getChannelData(0));
    return mono;
  }
  for (let ch = 0; ch < numberOfChannels; ch += 1) {
    const channelData = buffer.getChannelData(ch);
    for (let i = 0; i < length; i += 1) {
      mono[i] += channelData[i] / numberOfChannels;
    }
  }
  return mono;
}

function resampleMonoLinear(
  input: Float32Array,
  srcRate: number,
  dstRate: number,
): Float32Array {
  if (srcRate === dstRate || input.length === 0) {
    return input;
  }
  const ratio = srcRate / dstRate;
  const outLength = Math.max(1, Math.round(input.length / ratio));
  const output = new Float32Array(outLength);

  for (let i = 0; i < outLength; i += 1) {
    const srcPos = i * ratio;
    const idx = Math.floor(srcPos);
    const frac = srcPos - idx;
    const s0 = input[Math.min(idx, input.length - 1)];
    const s1 = input[Math.min(idx + 1, input.length - 1)];
    output[i] = s0 + (s1 - s0) * frac;
  }

  return output;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

export function encodePcm16WavBytes(
  channels: Float32Array[],
  sampleRate: number,
): Uint8Array {
  const numChannels = channels.length;
  const numSamples = channels[0]?.length ?? 0;
  const bitsPerSample = 16;
  const blockAlign = numChannels * (bitsPerSample / 8);
  const byteRate = sampleRate * blockAlign;
  const dataSize = numSamples * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM subchunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i += 1) {
    for (let ch = 0; ch < numChannels; ch += 1) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i] ?? 0));
      const int16 = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
      view.setInt16(offset, Math.round(int16), true);
      offset += 2;
    }
  }

  return new Uint8Array(buffer);
}

/**
 * Downsamples any AudioBuffer to 16 kHz mono 16-bit WAV bytes (under ~6 MB for 3 minutes).
 */
export function encodeMono16kWavBytes(buffer: AudioBufferLike): Uint8Array {
  const mono = mixAudioBufferToMono(buffer);
  const resampled = resampleMonoLinear(mono, buffer.sampleRate, 16000);
  return encodePcm16WavBytes([resampled], 16000);
}

export function encodeMono16kWav(buffer: AudioBufferLike): Blob {
  const bytes = encodeMono16kWavBytes(buffer);
  return new Blob([new Uint8Array(bytes)], { type: 'audio/wav' });
}

export function encodeWavBlob(buffer: AudioBufferLike): Blob {
  const channels: Float32Array[] = [];
  for (let ch = 0; ch < buffer.numberOfChannels; ch += 1) {
    channels.push(buffer.getChannelData(ch));
  }
  const bytes = encodePcm16WavBytes(channels, buffer.sampleRate);
  return new Blob([new Uint8Array(bytes)], { type: 'audio/wav' });
}

/**
 * Decodes raw little-endian 16-bit signed PCM bytes into normalized Float32Array samples.
 */
export function decodePcm16Samples(
  pcmBytes: Uint8Array,
  channels = 1,
): Float32Array[] {
  const safeChannels = Math.max(1, channels);
  const frameBytes = safeChannels * 2;
  const totalFrames = Math.floor(pcmBytes.byteLength / frameBytes);
  const output = Array.from({ length: safeChannels }, () => new Float32Array(totalFrames));
  const view = new DataView(
    pcmBytes.buffer,
    pcmBytes.byteOffset,
    pcmBytes.byteLength,
  );

  for (let frame = 0; frame < totalFrames; frame += 1) {
    for (let ch = 0; ch < safeChannels; ch += 1) {
      const byteOffset = (frame * safeChannels + ch) * 2;
      const sample = view.getInt16(byteOffset, true);
      output[ch][frame] = sample / 32768;
    }
  }

  return output;
}

export function pcm16ToAudioBuffer(
  pcmBytes: Uint8Array,
  sampleRate = 24000,
  channels = 1,
): AudioBuffer {
  const decodedChannels = decodePcm16Samples(pcmBytes, channels);
  return createAudioBufferFromChannels(decodedChannels, sampleRate);
}

export function parseSampleRateFromMime(
  mimeType: string,
  fallback = 24000,
): number {
  const match = /rate=(\d+)/i.exec(mimeType);
  if (!match) return fallback;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function concatenateAudioBuffers(buffers: AudioBuffer[]): AudioBuffer {
  if (buffers.length === 0) {
    throw new Error('Cannot concatenate zero AudioBuffers.');
  }
  if (buffers.length === 1) {
    return buffers[0];
  }

  const targetRate = buffers[0].sampleRate;
  const targetChannels = Math.max(...buffers.map((b) => b.numberOfChannels));

  const resampledChunks = buffers.map((buf) => {
    const chunkChannels: Float32Array[] = [];
    for (let ch = 0; ch < targetChannels; ch += 1) {
      const srcChannel = buf.getChannelData(Math.min(ch, buf.numberOfChannels - 1));
      chunkChannels.push(
        buf.sampleRate === targetRate
          ? srcChannel
          : resampleMonoLinear(srcChannel, buf.sampleRate, targetRate),
      );
    }
    return chunkChannels;
  });

  const totalLength = resampledChunks.reduce(
    (sum, chunk) => sum + (chunk[0]?.length ?? 0),
    0,
  );
  const merged = Array.from(
    { length: targetChannels },
    () => new Float32Array(totalLength),
  );

  let offset = 0;
  for (const chunk of resampledChunks) {
    const chunkLen = chunk[0]?.length ?? 0;
    for (let ch = 0; ch < targetChannels; ch += 1) {
      merged[ch].set(chunk[ch], offset);
    }
    offset += chunkLen;
  }

  return createAudioBufferFromChannels(merged, targetRate);
}
