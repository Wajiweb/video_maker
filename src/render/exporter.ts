import { computePuzzleTimeline } from '../prompts/puzzleTemplates';
import type { LyricProject } from '../types/lyric';
import type { PuzzlePack } from '../types/puzzle';
import type {
  CaptionColorPreset,
  CaptionPosition,
  CaptionStyle,
  MasterScript,
} from '../types/script';
import type { SyncedScene } from '../types/timeline';
import type { SceneVisualAsset } from '../visuals/imageFetcher';
import {
  computeTotalExportDurationSec,
  type ActingMode,
  type CameraMode,
  type EndScreenConfig,
  type RenderQuality,
  type VisualMode,
} from './director';
import {
  computeTotalFrameCount,
  createSilentPlanarChunks,
  EXPORT_FPS,
  sliceAudioBufferIntoPlanarChunks,
} from './exportUtils';
import type {
  ExportStage,
  ExportWorkerStartPayload,
  FileHandleLike,
  WorkerOutMessage,
} from './exportWorker';

interface SaveFilePickerWindow extends Window {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{
      description?: string;
      accept: Record<string, string[]>;
    }>;
  }) => Promise<FileHandleLike>;
}

export interface ExportProgressUpdate {
  stage: ExportStage;
  renderedFrames: number;
  totalFrames: number;
  percent: number;
  fps: number;
  etaSec: number | null;
}

export interface ExportResult {
  status: 'complete' | 'canceled';
  fileName: string;
  mode?: 'stream' | 'buffer';
  elapsedMs?: number;
}

export interface ExportController {
  promise: Promise<ExportResult>;
  cancel: () => void;
}

export function isWebCodecsSupported(): boolean {
  return (
    typeof VideoEncoder !== 'undefined' && typeof AudioEncoder !== 'undefined'
  );
}

export function sanitizeSuggestedFilename(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `${slug || 'opengen-video'}.mp4`;
}

/**
 * Prompts the browser Save File Picker synchronously on user click BEFORE any async work
 * so Chromium user-activation SecurityErrors never occur.
 * Returns `{ handle, canceledByUser }`. If `showSaveFilePicker` is unavailable, `handle` is `null`.
 */
export async function acquireExportFileHandle(
  suggestedName: string,
): Promise<{ handle: FileHandleLike | null; canceledByUser: boolean }> {
  const pickerWin = window as SaveFilePickerWindow;
  if (typeof pickerWin.showSaveFilePicker !== 'function') {
    return { handle: null, canceledByUser: false };
  }

  try {
    const handle = await pickerWin.showSaveFilePicker({
      suggestedName,
      types: [
        {
          description: 'MP4 Video',
          accept: { 'video/mp4': ['.mp4'] },
        },
      ],
    });
    return { handle, canceledByUser: false };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { handle: null, canceledByUser: true };
    }
    throw err;
  }
}

function triggerBlobDownload(buffer: ArrayBuffer, fileName: string): void {
  const blob = new Blob([buffer], { type: 'video/mp4' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Shared Web Worker MP4 export runner used by both Story Studio and Puzzle Studio.
 */
function executeWorkerMp4Export(params: {
  payload: Omit<ExportWorkerStartPayload, 'audioChunks' | 'fileHandle'>;
  mixedAudioBuffer: AudioBuffer;
  fileHandle: FileHandleLike | null;
  suggestedFileName: string;
  onProgress: (update: ExportProgressUpdate) => void;
}): ExportController {
  const {
    payload,
    mixedAudioBuffer,
    fileHandle,
    suggestedFileName,
    onProgress,
  } = params;

  const totalFrames = computeTotalFrameCount(payload.durationSec, EXPORT_FPS);
  onProgress({
    stage: 'initializing',
    renderedFrames: 0,
    totalFrames,
    percent: 0,
    fps: 0,
    etaSec: null,
  });

  const audioChunks = sliceAudioBufferIntoPlanarChunks(
    mixedAudioBuffer,
    48000,
    payload.durationSec,
  );
  if (payload.durationSec > mixedAudioBuffer.duration + 0.01) {
    audioChunks.push(
      ...createSilentPlanarChunks(
        payload.durationSec - mixedAudioBuffer.duration,
        mixedAudioBuffer.sampleRate,
        mixedAudioBuffer.numberOfChannels,
        mixedAudioBuffer.duration,
        48000,
      ),
    );
  }
  const transferList: Transferable[] = [
    ...payload.sceneImages.map((item) => item.bitmap),
    ...audioChunks.map((chunk) => chunk.data.buffer),
  ];
  if (payload.packedBands) {
    transferList.push(payload.packedBands.buffer as ArrayBuffer);
  }
  // Copy before transfer so the preview keeps reading the same envelope.
  const voiceEnvelopeCopy = payload.voiceEnvelope
    ? payload.voiceEnvelope.slice()
    : undefined;
  if (voiceEnvelopeCopy) {
    transferList.push(voiceEnvelopeCopy.buffer as ArrayBuffer);
  }

  const worker = new Worker(new URL('./exportWorker.ts', import.meta.url), {
    type: 'module',
  });

  const targetFileName = fileHandle?.name || suggestedFileName;

  const promise = new Promise<ExportResult>((resolve, reject) => {
    let settled = false;

    const cleanupWorker = () => {
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
    };

    worker.onmessage = (event: MessageEvent<WorkerOutMessage>) => {
      const msg = event.data;
      if (msg.type === 'progress') {
        onProgress({
          stage: msg.stage,
          renderedFrames: msg.renderedFrames,
          totalFrames: msg.totalFrames,
          percent: msg.percent,
          fps: msg.fps,
          etaSec: msg.etaSec,
        });
        return;
      }

      if (msg.type === 'complete') {
        settled = true;
        cleanupWorker();
        if (msg.mode === 'buffer' && msg.buffer) {
          triggerBlobDownload(msg.buffer, targetFileName);
        }
        resolve({
          status: 'complete',
          fileName: targetFileName,
          mode: msg.mode,
          elapsedMs: msg.elapsedMs,
        });
        return;
      }

      if (msg.type === 'canceled') {
        settled = true;
        cleanupWorker();
        resolve({
          status: 'canceled',
          fileName: targetFileName,
        });
        return;
      }

      if (msg.type === 'error') {
        settled = true;
        cleanupWorker();
        reject(new Error(msg.message));
      }
    };

    worker.onerror = (err) => {
      if (settled) return;
      settled = true;
      cleanupWorker();
      reject(new Error(err.message || 'Export Web Worker crashed unexpectedly.'));
    };

    try {
      worker.postMessage(
        {
          type: 'start',
          payload: {
            ...payload,
            audioChunks,
            fileHandle,
            voiceEnvelope: voiceEnvelopeCopy,
          },
        },
        transferList,
      );
    } catch (err) {
      settled = true;
      cleanupWorker();
      payload.sceneImages.forEach((item) => item.bitmap.close());
      reject(
        err instanceof Error
          ? err
          : new Error('Failed to post export payload to Web Worker.'),
      );
    }
  });

  return {
    promise,
    cancel: () => {
      worker.postMessage({ type: 'cancel' });
    },
  };
}

/**
 * Starts the Web Worker MP4 export using cloned ImageBitmaps and transferred planar PCM chunks.
 */
export async function startMp4Export(params: {
  script: MasterScript;
  scenes: SyncedScene[];
  quality: RenderQuality;
  visualMode: VisualMode;
  actingMode: ActingMode;
  characterSeed: number;
  cameraMode: CameraMode;
  endScreen: EndScreenConfig;
  captionStyle?: CaptionStyle;
  captionPosition?: CaptionPosition;
  captionScale?: number;
  captionEnabled?: boolean;
  captionColorPreset?: CaptionColorPreset;
  showProgressBar?: boolean;
  voiceEnvelope?: Float32Array;
  voiceEnvelopeRateHz?: number;
  mixedAudioBuffer: AudioBuffer;
  visualAssets: Record<number, SceneVisualAsset>;
  fileHandle: FileHandleLike | null;
  suggestedFileName: string;
  onProgress: (update: ExportProgressUpdate) => void;
}): Promise<ExportController> {
  if (!isWebCodecsSupported()) {
    throw new Error(
      'WebCodecs (VideoEncoder / AudioEncoder) is not supported in this browser. Use a modern Chromium-based or WebCodecs-enabled browser.',
    );
  }

  const {
    script,
    scenes,
    quality,
    visualMode,
    actingMode,
    characterSeed,
    cameraMode,
    endScreen,
    captionStyle,
    captionPosition,
    captionScale,
    captionEnabled,
    captionColorPreset,
    showProgressBar,
    voiceEnvelope,
    voiceEnvelopeRateHz,
    mixedAudioBuffer,
    visualAssets,
    fileHandle,
    suggestedFileName,
    onProgress,
  } = params;

  const durationSec = computeTotalExportDurationSec(
    scenes,
    mixedAudioBuffer.duration,
    endScreen,
  );

  // Clone fresh ImageBitmaps only when exporting AI/uploaded pictures
  const clonedSceneImages: Array<{ sceneId: number; bitmap: ImageBitmap }> = [];
  if (visualMode === 'ai_images') {
    try {
      for (const scene of scenes) {
        const asset = visualAssets[scene.id];
        if (asset?.blob) {
          const cloned = await createImageBitmap(asset.blob);
          clonedSceneImages.push({ sceneId: scene.id, bitmap: cloned });
        } else if (asset?.bitmap) {
          const cloned = await createImageBitmap(asset.bitmap);
          clonedSceneImages.push({ sceneId: scene.id, bitmap: cloned });
        }
      }
    } catch (err) {
      clonedSceneImages.forEach((item) => item.bitmap.close());
      throw new Error(
        err instanceof Error
          ? `Failed to clone scene images for worker export: ${err.message}`
          : 'Failed to clone scene images for worker export.',
      );
    }
  }

  return executeWorkerMp4Export({
    payload: {
      studioMode: 'story',
      title: script.title,
      aspectRatio: script.aspectRatio,
      style: script.style,
      theme: script.theme,
      quality,
      visualMode,
      actingMode,
      characterSeed,
      cameraMode,
      endScreen,
      cast: script.cast,
      captionStyle,
      captionPosition,
      captionScale,
      captionEnabled,
      captionColorPreset,
      showProgressBar,
      voiceEnvelope,
      voiceEnvelopeRateHz,
      durationSec,
      scenes,
      sceneImages: clonedSceneImages,
    },
    mixedAudioBuffer,
    fileHandle,
    suggestedFileName,
    onProgress,
  });
}

/**
 * Starts the Web Worker MP4 export for Lyrical Tower mode.
 * The packed spectrum is copied before transfer so preview state stays intact.
 */
export async function exportLyricMp4(params: {
  project: LyricProject;
  songBuffer: AudioBuffer;
  packedBands: Float32Array;
  bandCount?: number;
  quality: RenderQuality;
  fileHandle: FileHandleLike | null;
  suggestedFileName: string;
  onProgress: (update: ExportProgressUpdate) => void;
}): Promise<ExportController> {
  if (!isWebCodecsSupported()) {
    throw new Error(
      'WebCodecs (VideoEncoder / AudioEncoder) is not supported in this browser. Use a modern Chromium-based or WebCodecs-enabled browser.',
    );
  }

  const {
    project,
    songBuffer,
    packedBands,
    bandCount = 24,
    quality,
    fileHandle,
    suggestedFileName,
    onProgress,
  } = params;

  return executeWorkerMp4Export({
    payload: {
      studioMode: 'lyric',
      title: project.title,
      aspectRatio: project.aspectRatio,
      theme: 'neon',
      quality,
      durationSec: project.songDurationSec,
      scenes: [],
      sceneImages: [],
      lyricProject: project,
      packedBands: packedBands.slice(),
      bandCount,
    },
    mixedAudioBuffer: songBuffer,
    fileHandle,
    suggestedFileName,
    onProgress,
  });
}

/**
 * Starts the Web Worker MP4 export for Viral Puzzle / Quiz mode (pure OffscreenCanvas + WebCodecs).
 */
export async function startPuzzleMp4Export(params: {
  pack: PuzzlePack;
  quality: RenderQuality;
  mixedAudioBuffer: AudioBuffer;
  fileHandle: FileHandleLike | null;
  suggestedFileName: string;
  onProgress: (update: ExportProgressUpdate) => void;
}): Promise<ExportController> {
  if (!isWebCodecsSupported()) {
    throw new Error(
      'WebCodecs (VideoEncoder / AudioEncoder) is not supported in this browser. Use a modern Chromium-based or WebCodecs-enabled browser.',
    );
  }

  const {
    pack,
    quality,
    mixedAudioBuffer,
    fileHandle,
    suggestedFileName,
    onProgress,
  } = params;

  const timeline = computePuzzleTimeline(pack, mixedAudioBuffer.duration);

  return executeWorkerMp4Export({
    payload: {
      studioMode: 'puzzle',
      title: pack.title,
      aspectRatio: pack.aspectRatio,
      theme: pack.theme,
      quality,
      durationSec: timeline.totalDurationSec,
      scenes: [],
      sceneImages: [],
      puzzlePack: pack,
    },
    mixedAudioBuffer,
    fileHandle,
    suggestedFileName,
    onProgress,
  });
}
