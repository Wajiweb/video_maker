import type { AudioBufferLike } from '../audio/audioUtils';

export const EXPORT_FPS = 30;

export interface PlanarPcmChunk {
  data: Float32Array;
  numberOfChannels: number;
  sampleRate: number;
  frameCount: number;
  timestampSec: number;
}

export interface ExportProgressMetrics {
  renderedFrames: number;
  totalFrames: number;
  percent: number;
  fps: number;
  etaSec: number | null;
}

/**
 * Computes exact total frame count at 30 FPS (minimum 1 frame).
 */
export function computeTotalFrameCount(
  durationSec: number,
  fps = EXPORT_FPS,
): number {
  const safeDuration = Math.max(1 / fps, durationSec);
  return Math.max(1, Math.ceil(safeDuration * fps));
}

/**
 * Computes presentation timestamp in seconds for frame `frameIndex` at `fps`.
 */
export function computeFrameTimestampSec(
  frameIndex: number,
  fps = EXPORT_FPS,
): number {
  return frameIndex / fps;
}

/**
 * Computes real-time render throughput (FPS) and estimated remaining seconds.
 */
export function computeExportMetrics(
  renderedFrames: number,
  totalFrames: number,
  elapsedMs: number,
): ExportProgressMetrics {
  const safeTotal = Math.max(1, totalFrames);
  const clampedRendered = Math.max(0, Math.min(safeTotal, renderedFrames));
  const percent = Math.round((clampedRendered / safeTotal) * 1000) / 10;

  if (clampedRendered === 0 || elapsedMs <= 20) {
    return {
      renderedFrames: clampedRendered,
      totalFrames: safeTotal,
      percent,
      fps: 0,
      etaSec: null,
    };
  }

  const elapsedSec = elapsedMs / 1000;
  const fps = Math.round((clampedRendered / elapsedSec) * 10) / 10;
  const remainingFrames = safeTotal - clampedRendered;
  const etaSec =
    fps > 0 ? Math.max(0, Math.round(remainingFrames / fps)) : null;

  return {
    renderedFrames: clampedRendered,
    totalFrames: safeTotal,
    percent,
    fps,
    etaSec,
  };
}

/**
 * Slices an AudioBuffer (or AudioBufferLike) into contiguous `f32-planar` Float32Array chunks
 * ready for zero-copy Worker transfer and mediabunny `AudioSample` construction.
 */
export function sliceAudioBufferIntoPlanarChunks(
  buffer: AudioBufferLike,
  framesPerChunk = 48000,
  maxDurationSec?: number,
): PlanarPcmChunk[] {
  const { sampleRate, numberOfChannels, length } = buffer;
  if (length <= 0 || numberOfChannels <= 0) {
    return [];
  }

  const totalLength =
    typeof maxDurationSec === 'number' && maxDurationSec > 0
      ? Math.min(length, Math.ceil(maxDurationSec * sampleRate))
      : length;
  const safeChunkSize = Math.max(1024, Math.floor(framesPerChunk));
  const channelData: Float32Array[] = [];
  for (let ch = 0; ch < numberOfChannels; ch += 1) {
    channelData.push(buffer.getChannelData(ch));
  }

  const chunks: PlanarPcmChunk[] = [];
  let offset = 0;

  while (offset < totalLength) {
    const frameCount = Math.min(safeChunkSize, totalLength - offset);
    const planar = new Float32Array(numberOfChannels * frameCount);

    for (let ch = 0; ch < numberOfChannels; ch += 1) {
      const slice = channelData[ch].subarray(offset, offset + frameCount);
      planar.set(slice, ch * frameCount);
    }

    chunks.push({
      data: planar,
      numberOfChannels,
      sampleRate,
      frameCount,
      timestampSec: offset / sampleRate,
    });

    offset += frameCount;
  }

  return chunks;
}

/**
 * Slices raw channel arrays into planar chunks for worker-side audio encoding.
 */
export function sliceChannelsIntoPlanarChunks(
  channels: Float32Array[],
  sampleRate: number,
  framesPerChunk = 48000,
): PlanarPcmChunk[] {
  if (channels.length === 0 || channels[0].length === 0) {
    return [];
  }

  return sliceAudioBufferIntoPlanarChunks(
    {
      sampleRate,
      numberOfChannels: channels.length,
      length: channels[0].length,
      getChannelData: (channel: number) => channels[channel],
    },
    framesPerChunk,
  );
}

/**
 * Generates silent `f32-planar` PCM chunks to pad End Screen duration seamlessly.
 */
export function createSilentPlanarChunks(
  durationSec: number,
  sampleRate: number,
  numberOfChannels: number,
  startTimestampSec: number,
  framesPerChunk = 48000,
): PlanarPcmChunk[] {
  const totalFrames = Math.round(Math.max(0, durationSec) * sampleRate);
  if (totalFrames <= 0 || numberOfChannels <= 0) {
    return [];
  }

  const safeChunkSize = Math.max(1024, Math.floor(framesPerChunk));
  const chunks: PlanarPcmChunk[] = [];
  let offset = 0;

  while (offset < totalFrames) {
    const frameCount = Math.min(safeChunkSize, totalFrames - offset);
    chunks.push({
      data: new Float32Array(numberOfChannels * frameCount),
      numberOfChannels,
      sampleRate,
      frameCount,
      timestampSec: startTimestampSec + offset / sampleRate,
    });
    offset += frameCount;
  }

  return chunks;
}
