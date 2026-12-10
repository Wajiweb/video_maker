import {
  AudioSample,
  AudioSampleSource,
  BufferTarget,
  CanvasSource,
  canEncodeVideo,
  getFirstEncodableAudioCodec,
  Mp4OutputFormat,
  Output,
  Quality,
  StreamTarget,
  type StreamTargetChunk,
} from 'mediabunny';
import { getFrameBands } from '../audio/lyricAudio';
import { computePuzzleTimeline } from '../prompts/puzzleTemplates';
import type { LyricProject } from '../types/lyric';
import type { PuzzlePack } from '../types/puzzle';
import type {
  AspectRatio,
  CaptionColorPreset,
  CaptionPosition,
  CaptionStyle,
  CastMember,
  Theme,
  VisualStyle,
} from '../types/script';
import type { SyncedScene } from '../types/timeline';
import {
  getCanvasDimensions,
  renderFrame,
  type ActingMode,
  type CameraMode,
  type EndScreenConfig,
  type RenderQuality,
  type VisualMode,
} from './director';
import { ensureStudioFontsLoaded } from './fonts';
import {
  computeExportMetrics,
  computeFrameTimestampSec,
  computeTotalFrameCount,
  EXPORT_FPS,
  sliceChannelsIntoPlanarChunks,
  type PlanarPcmChunk,
} from './exportUtils';
import { renderLyricFrame } from './lyricRenderer';
import { renderPuzzleFrame } from './puzzleRenderer';

export type ExportStage =
  | 'initializing'
  | 'rendering'
  | 'encoding_audio'
  | 'finalizing'
  | 'complete'
  | 'canceled';

export interface FileHandleLike {
  name: string;
  createWritable?: () => Promise<WritableStream<unknown>>;
}

export interface ExportWorkerStartPayload {
  studioMode?: 'story' | 'puzzle' | 'lyric';
  title: string;
  aspectRatio: AspectRatio;
  style?: VisualStyle;
  theme: Theme;
  quality: RenderQuality;
  visualMode?: VisualMode;
  actingMode?: ActingMode;
  characterSeed?: number;
  cameraMode?: CameraMode;
  endScreen?: EndScreenConfig;
  cast?: Record<string, CastMember>;
  captionStyle?: CaptionStyle;
  captionPosition?: CaptionPosition;
  captionScale?: number;
  captionEnabled?: boolean;
  captionColorPreset?: CaptionColorPreset;
  showProgressBar?: boolean;
  durationSec: number;
  scenes: SyncedScene[];
  sceneImages: Array<{ sceneId: number; bitmap: ImageBitmap }>;
  puzzlePack?: PuzzlePack;
  lyricProject?: LyricProject;
  packedBands?: Float32Array;
  bandCount?: number;
  voiceEnvelope?: Float32Array;
  voiceEnvelopeRateHz?: number;
  audioPcm?: Float32Array[];
  sampleRate?: number;
  audioChunks: PlanarPcmChunk[];
  fileHandle: FileHandleLike | null;
}

export type WorkerInMessage =
  | { type: 'start'; payload: ExportWorkerStartPayload }
  | { type: 'cancel' };

export type WorkerOutMessage =
  | {
      type: 'progress';
      stage: ExportStage;
      renderedFrames: number;
      totalFrames: number;
      percent: number;
      fps: number;
      etaSec: number | null;
    }
  | {
      type: 'complete';
      mode: 'stream' | 'buffer';
      buffer?: ArrayBuffer;
      elapsedMs: number;
    }
  | { type: 'canceled' }
  | { type: 'error'; message: string };

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<WorkerInMessage>) => void) | null;
  postMessage: (message: WorkerOutMessage, transfer?: Transferable[]) => void;
};

let cancelRequested = false;
let activeOutput: Output | null = null;

function postProgress(
  stage: ExportStage,
  renderedFrames: number,
  totalFrames: number,
  startMs: number,
): void {
  const metrics = computeExportMetrics(
    renderedFrames,
    totalFrames,
    performance.now() - startMs,
  );
  workerScope.postMessage({
    type: 'progress',
    stage,
    ...metrics,
  });
}

async function runExport(payload: ExportWorkerStartPayload): Promise<void> {
  cancelRequested = false;
  activeOutput = null;

  const startMs = performance.now();
  const dims = getCanvasDimensions(payload.aspectRatio, payload.quality);
  const totalFrames = computeTotalFrameCount(payload.durationSec, EXPORT_FPS);
  const frameDurationSec = 1 / EXPORT_FPS;
  const audioChunks =
    payload.audioChunks.length > 0
      ? payload.audioChunks
      : payload.audioPcm &&
          payload.audioPcm.length > 0 &&
          payload.sampleRate
        ? sliceChannelsIntoPlanarChunks(payload.audioPcm, payload.sampleRate)
        : [];

  const bitmapsMap = new Map<number, ImageBitmap>();
  for (const item of payload.sceneImages) {
    bitmapsMap.set(item.sceneId, item.bitmap);
  }

  let output: Output | null = null;
  let canvasSource: CanvasSource | null = null;
  let audioSource: AudioSampleSource | null = null;
  let terminalPosted = false;
  const postTerminal = (message: WorkerOutMessage) => {
    terminalPosted = true;
    workerScope.postMessage(message);
  };

  try {
    postProgress('initializing', 0, totalFrames, startMs);

    if (typeof OffscreenCanvas === 'undefined') {
      throw new Error(
        'OffscreenCanvas is not available inside this Web Worker, so frames cannot be rendered. Use a recent Chromium-based browser or Safari 17+.',
      );
    }
    if (
      typeof VideoEncoder === 'undefined' ||
      typeof AudioEncoder === 'undefined'
    ) {
      throw new Error(
        'WebCodecs (VideoEncoder / AudioEncoder) is not available inside this Web Worker. Use a recent Chromium-based or WebCodecs-enabled browser.',
      );
    }

    await ensureStudioFontsLoaded();

    const videoBitrate = payload.quality === '1080p' ? 4_500_000 : 2_500_000;
    const videoQuality = new Quality({ bitrate: videoBitrate });

    const avcSupported = await canEncodeVideo('avc', {
      width: dims.width,
      height: dims.height,
      frameRate: EXPORT_FPS,
      quality: videoQuality,
    });
    if (!avcSupported) {
      throw new Error(
        `WebCodecs H.264 (avc) encoding is not supported at ${dims.width}×${dims.height} in this browser.`,
      );
    }

    const sampleRate =
      audioChunks[0]?.sampleRate ?? payload.sampleRate ?? 48000;
    const numberOfChannels = audioChunks[0]?.numberOfChannels ?? 2;
    const audioQuality = new Quality({ bitrate: 128_000 });
    const audioCodec =
      audioChunks.length > 0
        ? await getFirstEncodableAudioCodec(['aac', 'opus'], {
            numberOfChannels,
            sampleRate,
            quality: audioQuality,
          })
        : 'aac';

    if (audioChunks.length > 0 && !audioCodec) {
      throw new Error(
        'WebCodecs audio encoding (AAC/Opus) is not supported in this browser.',
      );
    }

    let offscreen: OffscreenCanvas;
    try {
      offscreen = new OffscreenCanvas(dims.width, dims.height);
    } catch (err) {
      throw new Error(
        `Failed to create a ${dims.width}×${dims.height} OffscreenCanvas in the export worker: ${err instanceof Error ? err.message : 'Unknown error'}. Try a lower export quality.`,
      );
    }
    const ctx = offscreen.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to create OffscreenCanvas 2D context in worker.');
    }

    let target: StreamTarget | BufferTarget;
    let targetMode: 'stream' | 'buffer';

    if (payload.fileHandle && typeof payload.fileHandle.createWritable === 'function') {
      const writable = await payload.fileHandle.createWritable();
      target = new StreamTarget(
        writable as unknown as WritableStream<StreamTargetChunk>,
        { chunked: true, chunkSize: 4 * 1024 * 1024 },
      );
      targetMode = 'stream';
    } else {
      target = new BufferTarget();
      targetMode = 'buffer';
    }

    const format = new Mp4OutputFormat({
      fastStart: targetMode === 'buffer' ? 'in-memory' : false,
    });

    output = new Output({ format, target });
    activeOutput = output;

    canvasSource = new CanvasSource(offscreen, {
      codec: 'avc',
      quality: videoQuality,
      keyFrameInterval: 2,
    });
    output.addVideoTrack(canvasSource, { frameRate: EXPORT_FPS });

    if (audioChunks.length > 0 && audioCodec) {
      audioSource = new AudioSampleSource({
        codec: audioCodec,
        quality: audioQuality,
      });
      output.addAudioTrack(audioSource);
    }

    await output.start();

    const isPuzzleMode =
      payload.studioMode === 'puzzle' && Boolean(payload.puzzlePack);
    const isLyricMode =
      payload.studioMode === 'lyric' && Boolean(payload.lyricProject);
    const puzzleTimeline =
      isPuzzleMode && payload.puzzlePack
        ? computePuzzleTimeline(payload.puzzlePack, payload.durationSec)
        : undefined;

    // 1. Render and encode 30 FPS frames
    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx += 1) {
      if (cancelRequested) {
        await output.cancel();
        postTerminal({ type: 'canceled' });
        return;
      }

      const timestampSec = computeFrameTimestampSec(frameIdx, EXPORT_FPS);
      if (isLyricMode && payload.lyricProject) {
        renderLyricFrame(
          ctx,
          payload.lyricProject,
          timestampSec,
          payload.packedBands
            ? getFrameBands(
                payload.packedBands,
                frameIdx,
                payload.bandCount ?? 24,
              )
            : new Float32Array(payload.bandCount ?? 24),
          dims.width,
          dims.height,
        );
      } else if (isPuzzleMode && payload.puzzlePack) {
        renderPuzzleFrame(ctx, timestampSec, {
          width: dims.width,
          height: dims.height,
          pack: payload.puzzlePack,
          timeline: puzzleTimeline,
        });
      } else {
        renderFrame(ctx, timestampSec, {
          width: dims.width,
          height: dims.height,
          title: payload.title,
          aspectRatio: payload.aspectRatio,
          style: payload.style ?? 'story_ai',
          theme: payload.theme,
          scenes: payload.scenes,
          imagesBySceneId: bitmapsMap,
          visualMode: payload.visualMode,
          actingMode: payload.actingMode,
          characterSeed: payload.characterSeed,
          cameraMode: payload.cameraMode,
          endScreen: payload.endScreen,
          cast: payload.cast,
          captionStyle: payload.captionStyle,
          captionPosition: payload.captionPosition,
          captionScale: payload.captionScale,
          captionEnabled: payload.captionEnabled,
          captionColorPreset: payload.captionColorPreset,
          showProgressBar: payload.showProgressBar,
          voiceEnvelope: payload.voiceEnvelope,
          voiceEnvelopeRateHz: payload.voiceEnvelopeRateHz,
        });
      }

      await canvasSource.add(timestampSec, frameDurationSec);

      if (frameIdx === 0 || (frameIdx + 1) % 3 === 0 || frameIdx === totalFrames - 1) {
        postProgress('rendering', frameIdx + 1, totalFrames, startMs);
      }
    }

    canvasSource.close();

    // 2. Encode transferred planar PCM audio chunks
    if (audioSource && audioChunks.length > 0) {
      postProgress('encoding_audio', totalFrames, totalFrames, startMs);
      for (const chunk of audioChunks) {
        if (cancelRequested) {
          await output.cancel();
          postTerminal({ type: 'canceled' });
          return;
        }
        const sample = new AudioSample({
          data: chunk.data,
          format: 'f32-planar',
          numberOfChannels: chunk.numberOfChannels,
          sampleRate: chunk.sampleRate,
          timestamp: chunk.timestampSec,
        });
        try {
          await audioSource.add(sample);
        } finally {
          sample.close();
        }
      }
      audioSource.close();
    }

    if (cancelRequested) {
      await output.cancel();
      postTerminal({ type: 'canceled' });
      return;
    }

    postProgress('finalizing', totalFrames, totalFrames, startMs);
    await output.finalize();

    const elapsedMs = Math.round(performance.now() - startMs);
    if (target instanceof BufferTarget) {
      const arrayBuffer = target.buffer;
      if (!arrayBuffer) {
        throw new Error('Mediabunny BufferTarget produced an empty output buffer.');
      }
      terminalPosted = true;
      workerScope.postMessage(
        {
          type: 'complete',
          mode: 'buffer',
          buffer: arrayBuffer,
          elapsedMs,
        },
        [arrayBuffer],
      );
    } else {
      postTerminal({
        type: 'complete',
        mode: 'stream',
        elapsedMs,
      });
    }
  } catch (err) {
    if (cancelRequested) {
      try {
        await output?.cancel();
      } catch {
        // Ignore cancel cleanup errors after abort
      }
      postTerminal({ type: 'canceled' });
      return;
    }
    try {
      await output?.cancel();
    } catch {
      // Ignore secondary cleanup errors
    }
    const message =
      err instanceof Error ? err.message : 'MP4 export failed in Web Worker.';
    postTerminal({ type: 'error', message });
  } finally {
    activeOutput = null;
    let cleanupError: unknown = null;
    for (const bmp of bitmapsMap.values()) {
      try {
        bmp.close();
      } catch (err) {
        cleanupError = cleanupError ?? err;
      }
    }
    bitmapsMap.clear();
    // Only reachable while the main thread still listens; after a terminal message it has terminated us.
    if (cleanupError !== null && !terminalPosted) {
      const detail =
        cleanupError instanceof Error ? cleanupError.message : String(cleanupError);
      workerScope.postMessage({
        type: 'error',
        message: `Export cleanup failed: ${detail}`,
      });
    }
  }
}

workerScope.onmessage = (event: MessageEvent<WorkerInMessage>) => {
  const msg = event.data;
  if (msg.type === 'cancel') {
    cancelRequested = true;
    void activeOutput?.cancel().catch(() => {});
    return;
  }
  if (msg.type === 'start') {
    void runExport(msg.payload).catch((err: unknown) => {
      workerScope.postMessage({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'MP4 export failed in Web Worker.',
      });
    });
  }
};
