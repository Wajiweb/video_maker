import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clapperboard,
  Dices,
  Download,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  Music,
  RefreshCw,
  Sliders,
  Trash2,
  Upload,
  Users,
  XCircle,
} from 'lucide-react';
import { decodeAudioFile } from '../audio/audioUtils';
import { mixProjectAudio } from '../audio/mixer';
import {
  computeVoiceEnvelope,
  type VoiceEnvelope,
} from '../audio/voiceEnvelope';
import {
  computeTotalExportDurationSec,
  getCanvasDimensions,
  renderFrame,
  type ActingMode,
  type CameraMode,
  type EndScreenConfig,
  type RenderQuality,
  type VisualMode,
} from '../render/director';
import { ensureStudioFontsLoaded } from '../render/fonts';
import {
  acquireExportFileHandle,
  isWebCodecsSupported,
  sanitizeSuggestedFilename,
  startMp4Export,
  type ExportController,
  type ExportProgressUpdate,
  type ExportResult,
} from '../render/exporter';
import { computeTotalFrameCount, EXPORT_FPS } from '../render/exportUtils';
import type { ByokSettings } from '../store/settings';
import {
  BGM_MOODS,
  type AmbienceMode,
  type AudioMixSettings,
  type BgmMood,
  type CaptionSettings,
  type MasterScript,
} from '../types/script';
import type { SyncedScene } from '../types/timeline';
import { clearImageCache } from '../visuals/imageCache';
import { BGM_LABELS } from './bgmLabels';
import {
  blobToSceneVisualAsset,
  CLOUDFLARE_IMAGE_MODELS,
  generateSceneVisualsBatch,
  generateSingleSceneImage,
  type BatchGenerationProgress,
  type CloudflareImageModel,
  type SceneVisualAsset,
} from '../visuals/imageFetcher';
import { CaptionStylePicker } from './CaptionStylePicker';
import { PreviewPlayer } from './PreviewPlayer';
import { StepActionBar } from './StepActionBar';
import { useToast } from './ToastProvider';

interface Step4PreviewAndExportProps {
  mode?: 'look_and_sound' | 'download';
  onNextToDownload?: () => void;
  onBackToStep5?: () => void;
  script: MasterScript | null;
  syncedScenes: SyncedScene[] | null;
  voiceBuffer: AudioBuffer | null;
  settings: ByokSettings;
  visualAssets: Record<number, SceneVisualAsset>;
  onVisualAssetUpdate: (asset: SceneVisualAsset) => void;
  onClearAllVisualAssets: () => void;
  mixedAudioBuffer: AudioBuffer | null;
  onMixedAudioChange: (buffer: AudioBuffer | null) => void;
  exportQuality: RenderQuality;
  onExportQualityChange: (quality: RenderQuality) => void;
  visualMode: VisualMode;
  onVisualModeChange: (mode: VisualMode) => void;
  actingMode: ActingMode;
  onActingModeChange: (mode: ActingMode) => void;
  characterSeed: number;
  onRerollCharacters: () => void;
  cameraMode: CameraMode;
  onCameraModeChange: (mode: CameraMode) => void;
  endScreen: EndScreenConfig;
  onEndScreenChange: (config: EndScreenConfig) => void;
  captionSettings: CaptionSettings;
  onCaptionSettingsChange: (next: CaptionSettings) => void;
  audioMix: AudioMixSettings;
  onAudioMixChange: (next: AudioMixSettings) => void;
  autoSavedAt: string | null;
  onExportComplete: () => void;
  onOpenSettings: () => void;
  onBackToStep2: () => void;
  onBackToStep3: () => void;
}

export function Step4PreviewAndExport({
  mode = 'look_and_sound',
  onNextToDownload,
  onBackToStep5,
  script,
  syncedScenes,
  voiceBuffer,
  settings,
  visualAssets,
  onVisualAssetUpdate,
  onClearAllVisualAssets,
  mixedAudioBuffer,
  onMixedAudioChange,
  exportQuality,
  onExportQualityChange,
  visualMode,
  onVisualModeChange,
  actingMode,
  onActingModeChange,
  characterSeed,
  onRerollCharacters,
  cameraMode,
  onCameraModeChange,
  endScreen,
  onEndScreenChange,
  captionSettings,
  onCaptionSettingsChange,
  audioMix,
  onAudioMixChange,
  autoSavedAt,
  onExportComplete,
  onOpenSettings,
  onBackToStep2,
  onBackToStep3,
}: Step4PreviewAndExportProps) {
  const toast = useToast();

  // Visual generation controls
  const [imageModel, setImageModel] = useState<CloudflareImageModel>(
    '@cf/black-forest-labs/flux-1-schnell',
  );
  const [isGeneratingAll, setIsGeneratingAll] = useState(false);
  const [batchProgress, setBatchProgress] =
    useState<BatchGenerationProgress | null>(null);

  // Audio mix controls
  const [customBgmBuffer, setCustomBgmBuffer] = useState<AudioBuffer | null>(null);
  const [customBgmName, setCustomBgmName] = useState<string | null>(null);
  const [isMixingAudio, setIsMixingAudio] = useState(false);
  const [isMixStale, setIsMixStale] = useState(false);

  // Preview playback state
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  // Export MP4 state
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] =
    useState<ExportProgressUpdate | null>(null);
  const [exportDone, setExportDone] = useState<ExportResult | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveAudioCtxRef = useRef<AudioContext | null>(null);
  const activeSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const exportControllerRef = useRef<ExportController | null>(null);
  const playbackTokenRef = useRef(0);
  const mixTokenRef = useRef(0);
  const visualSessionRef = useRef(0);
  const playbackAnchorRef = useRef<{ ctxStart: number; offsetSec: number }>({
    ctxStart: 0,
    offsetSec: 0,
  });
  const currentTimeRef = useRef(0);
  currentTimeRef.current = currentTimeSec;
  const isPlayingRef = useRef(false);
  isPlayingRef.current = isPlaying;

  const autoMixedOnceRef = useRef(false);

  const totalDurationSec = useMemo(() => {
    if (!syncedScenes || syncedScenes.length === 0) {
      return voiceBuffer?.duration ?? 0;
    }
    return computeTotalExportDurationSec(
      syncedScenes,
      voiceBuffer?.duration ?? 0,
      endScreen,
    );
  }, [endScreen, syncedScenes, voiceBuffer]);

  const previewDims = useMemo(() => {
    if (!script) return { width: 720, height: 1280 };
    return getCanvasDimensions(script.aspectRatio, exportQuality);
  }, [exportQuality, script]);

  const bitmapsBySceneId = useMemo(() => {
    const map = new Map<number, ImageBitmap>();
    for (const [idStr, asset] of Object.entries(visualAssets)) {
      if (asset.bitmap) {
        map.set(Number(idStr), asset.bitmap);
      }
    }
    return map;
  }, [visualAssets]);

  // Loudness envelope that drives lip-sync openness; preview and export share it.
  const [voiceEnvelope, setVoiceEnvelope] = useState<VoiceEnvelope | null>(null);
  useEffect(() => {
    if (!voiceBuffer) {
      setVoiceEnvelope(null);
      return;
    }
    try {
      setVoiceEnvelope(computeVoiceEnvelope(voiceBuffer));
    } catch (err) {
      setVoiceEnvelope(null);
      toast.error(
        'Lip sync unavailable',
        err instanceof Error
          ? err.message
          : 'Unable to compute the voice loudness envelope.',
      );
    }
  }, [toast, voiceBuffer]);

  const renderPropsRef = useRef({
    script,
    syncedScenes,
    bitmapsBySceneId,
    visualMode,
    actingMode,
    characterSeed,
    cameraMode,
    endScreen,
    captionSettings,
    voiceEnvelope,
  });
  renderPropsRef.current = {
    script,
    syncedScenes,
    bitmapsBySceneId,
    visualMode,
    actingMode,
    characterSeed,
    cameraMode,
    endScreen,
    captionSettings,
    voiceEnvelope,
  };

  useEffect(() => {
    visualSessionRef.current += 1;
    mixTokenRef.current += 1;
    autoMixedOnceRef.current = false;
    setIsMixStale(false);
  }, [script, voiceBuffer, syncedScenes]);

  const drawAtTime = useCallback(
    (timeSec: number) => {
      const canvas = canvasRef.current;
      const latest = renderPropsRef.current;
      if (!canvas || !latest.script || !latest.syncedScenes) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        toast.error('Canvas Error', 'Unable to acquire 2D rendering context.');
        return;
      }

      renderFrame(ctx, timeSec, {
        width: canvas.width,
        height: canvas.height,
        title: latest.script.title,
        aspectRatio: latest.script.aspectRatio,
        style: latest.script.style,
        theme: latest.script.theme,
        scenes: latest.syncedScenes,
        imagesBySceneId: latest.bitmapsBySceneId,
        visualMode: latest.visualMode,
        actingMode: latest.actingMode,
        characterSeed: latest.characterSeed,
        cameraMode: latest.cameraMode,
        endScreen: latest.endScreen,
        cast: latest.script.cast,
        captionStyle: latest.captionSettings.style,
        captionPosition: latest.captionSettings.position,
        captionScale: latest.captionSettings.scale,
        captionEnabled: latest.captionSettings.enabled,
        captionColorPreset: latest.captionSettings.colorPreset,
        voiceEnvelope: latest.voiceEnvelope?.data,
        voiceEnvelopeRateHz: latest.voiceEnvelope?.rateHz,
      });
    },
    [toast],
  );

  useEffect(() => {
    let mounted = true;
    void ensureStudioFontsLoaded()
      .then(() => {
        if (mounted && !isPlayingRef.current) {
          drawAtTime(currentTimeRef.current);
        }
      })
      .catch((err) => {
        if (mounted) {
          toast.error(
            'Font loading error',
            err instanceof Error ? err.message : 'Unable to load bundled studio fonts.',
          );
        }
      });
    return () => {
      mounted = false;
    };
  }, [drawAtTime, toast]);

  // Redraw preview frame when paused and time, assets, quality, or script changes
  useEffect(() => {
    if (!isPlaying) {
      drawAtTime(currentTimeSec);
    }
  }, [
    actingMode,
    bitmapsBySceneId,
    cameraMode,
    captionSettings,
    characterSeed,
    currentTimeSec,
    drawAtTime,
    endScreen,
    isPlaying,
    previewDims,
    script,
    syncedScenes,
    visualMode,
  ]);

  const stopPlayback = useCallback(() => {
    playbackTokenRef.current += 1;
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (activeSourceRef.current) {
      try {
        activeSourceRef.current.onended = null;
        activeSourceRef.current.stop();
        activeSourceRef.current.disconnect();
      } catch {
        // Ignore already-stopped source node
      }
      activeSourceRef.current = null;
    }
    setIsPlaying(false);
  }, []);

  useEffect(() => {
    return () => {
      exportControllerRef.current?.cancel();
      stopPlayback();
      if (liveAudioCtxRef.current) {
        void liveAudioCtxRef.current.close().catch(() => {});
        liveAudioCtxRef.current = null;
      }
    };
  }, [stopPlayback]);

  const handleRebuildMix = useCallback(
    async (silent = false): Promise<AudioBuffer | null> => {
      if (!voiceBuffer || !syncedScenes) return null;
      const token = ++mixTokenRef.current;
      setIsMixingAudio(true);
      try {
        const mixed = await mixProjectAudio({
          voiceBuffer,
          scenes: syncedScenes,
          bgmMood: audioMix.bgmMood,
          customBgmBuffer,
          bgmVolume: audioMix.bgmVolume,
          sfxVolume: audioMix.sfxVolume,
          ambience: audioMix.ambience,
          ambienceVolume: audioMix.ambienceVolume,
        });
        if (token !== mixTokenRef.current) {
          return null;
        }
        onMixedAudioChange(mixed);
        setIsMixStale(false);
        if (!silent) {
          toast.success(
            'Audio mix rebuilt',
            `48 kHz stereo mix ready (${mixed.duration.toFixed(1)}s).`,
          );
        }
        return mixed;
      } catch (err) {
        if (token !== mixTokenRef.current) {
          return null;
        }
        toast.error(
          'Audio mixing failed',
          err instanceof Error ? err.message : 'OfflineAudioContext failed.',
        );
        return null;
      } finally {
        if (token === mixTokenRef.current) {
          setIsMixingAudio(false);
        }
      }
    },
    [
      audioMix,
      customBgmBuffer,
      onMixedAudioChange,
      syncedScenes,
      toast,
      voiceBuffer,
    ],
  );

  // Build initial mix automatically when arriving in Step 5 with synced audio
  useEffect(() => {
    if (
      voiceBuffer &&
      syncedScenes &&
      !mixedAudioBuffer &&
      !autoMixedOnceRef.current
    ) {
      autoMixedOnceRef.current = true;
      void handleRebuildMix(true);
    }
  }, [handleRebuildMix, mixedAudioBuffer, syncedScenes, voiceBuffer]);

  const startPlayback = async (fromOffsetSec?: number) => {
    const bufferToPlay = mixedAudioBuffer ?? voiceBuffer;
    if (!bufferToPlay || !syncedScenes) return;

    stopPlayback();
    const myToken = playbackTokenRef.current;

    const startOffset = Math.min(
      Math.max(0, fromOffsetSec ?? currentTimeRef.current),
      Math.max(0, totalDurationSec - 0.05),
    );
    const offset = startOffset >= totalDurationSec - 0.05 ? 0 : startOffset;

    try {
      const AudioCtx =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) {
        throw new Error('Web Audio API (AudioContext) is not supported.');
      }

      if (!liveAudioCtxRef.current) {
        liveAudioCtxRef.current = new AudioCtx();
      }
      const ctx = liveAudioCtxRef.current;
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      if (playbackTokenRef.current !== myToken) {
        return;
      }

      const source = ctx.createBufferSource();
      source.buffer = bufferToPlay;
      source.connect(ctx.destination);
      source.onended = () => {
        if (activeSourceRef.current === source) {
          stopPlayback();
          setCurrentTimeSec(totalDurationSec);
        }
      };

      activeSourceRef.current = source;
      playbackAnchorRef.current = {
        ctxStart: ctx.currentTime,
        offsetSec: offset,
      };

      source.start(0, offset);
      setIsPlaying(true);

      const tick = () => {
        if (!liveAudioCtxRef.current || activeSourceRef.current !== source) {
          return;
        }
        const elapsed =
          liveAudioCtxRef.current.currentTime - playbackAnchorRef.current.ctxStart;
        const nextTime = Math.min(
          totalDurationSec,
          playbackAnchorRef.current.offsetSec + elapsed,
        );
        setCurrentTimeSec(nextTime);
        drawAtTime(nextTime);

        if (nextTime < totalDurationSec) {
          rafIdRef.current = requestAnimationFrame(tick);
        } else {
          stopPlayback();
        }
      };

      rafIdRef.current = requestAnimationFrame(tick);
    } catch (err) {
      stopPlayback();
      toast.error(
        'Preview playback error',
        err instanceof Error ? err.message : 'Unable to start audio playback.',
      );
    }
  };

  const handleTogglePlay = () => {
    if (isPlaying) {
      stopPlayback();
    } else {
      void startPlayback();
    }
  };

  const handleScrub = (nextSec: number) => {
    const clamped = Math.max(0, Math.min(totalDurationSec, nextSec));
    setCurrentTimeSec(clamped);
    drawAtTime(clamped);
    if (isPlaying) {
      void startPlayback(clamped);
    }
  };

  const handleGenerateAllVisuals = async () => {
    if (!script) return;
    if (!settings.cloudflareAccountId.trim() || !settings.cloudflareApiToken.trim()) {
      toast.error(
        'Cloudflare credentials required',
        'Add Cloudflare Account ID & API Token in Settings, or upload images manually.',
      );
      onOpenSettings();
      return;
    }

    const sessionId = ++visualSessionRef.current;
    setIsGeneratingAll(true);
    setBatchProgress({
      completed: 0,
      total: script.scenes.length,
      succeeded: 0,
      failed: 0,
    });

    try {
      const summary = await generateSceneVisualsBatch({
        scenes: script.scenes,
        style: script.style,
        aspectRatio: script.aspectRatio,
        model: imageModel,
        accountId: settings.cloudflareAccountId,
        apiToken: settings.cloudflareApiToken,
        concurrency: 4,
        onSceneUpdate: (asset) => {
          if (visualSessionRef.current !== sessionId) {
            if (asset.previewUrl) URL.revokeObjectURL(asset.previewUrl);
            asset.bitmap?.close();
            return;
          }
          onVisualAssetUpdate(asset);
        },
        onProgress: (prog) => {
          if (visualSessionRef.current === sessionId) {
            setBatchProgress(prog);
          }
        },
      });

      if (visualSessionRef.current !== sessionId) return;

      if (summary.failed > 0) {
        toast.error(
          'Some visuals failed',
          `${summary.succeeded} succeeded, ${summary.failed} failed. Retry individual scenes below.`,
        );
      } else {
        toast.success(
          'All scene visuals ready',
          `Generated/loaded ${summary.succeeded} scene images.`,
        );
      }
    } catch (err) {
      if (visualSessionRef.current === sessionId) {
        toast.error(
          'Batch visual generation error',
          err instanceof Error ? err.message : 'Failed to generate scene visuals.',
        );
      }
    } finally {
      if (visualSessionRef.current === sessionId) {
        setIsGeneratingAll(false);
      }
    }
  };

  const handleRegenerateScene = async (sceneIndex: number) => {
    if (!script) return;
    const scene = script.scenes[sceneIndex];
    if (!scene) return;

    if (!settings.cloudflareAccountId.trim() || !settings.cloudflareApiToken.trim()) {
      toast.error(
        'Cloudflare credentials required',
        'Add Cloudflare Account ID & API Token in Settings first.',
      );
      onOpenSettings();
      return;
    }

    const sessionId = visualSessionRef.current;
    onVisualAssetUpdate({
      sceneId: scene.id,
      status: 'generating',
      blob: null,
      bitmap: null,
      previewUrl: null,
      source: 'none',
      error: null,
    });

    try {
      const { blob } = await generateSingleSceneImage({
        scene,
        style: script.style,
        aspectRatio: script.aspectRatio,
        model: imageModel,
        accountId: settings.cloudflareAccountId,
        apiToken: settings.cloudflareApiToken,
        forceRegenerate: true,
      });
      const asset = await blobToSceneVisualAsset(scene.id, blob, 'cloudflare');
      if (visualSessionRef.current !== sessionId) {
        if (asset.previewUrl) URL.revokeObjectURL(asset.previewUrl);
        asset.bitmap?.close();
        return;
      }
      onVisualAssetUpdate(asset);
      toast.success(`Scene #${scene.id} regenerated`);
    } catch (err) {
      if (visualSessionRef.current !== sessionId) return;
      const message =
        err instanceof Error ? err.message : 'Scene regeneration failed.';
      onVisualAssetUpdate({
        sceneId: scene.id,
        status: 'error',
        blob: null,
        bitmap: null,
        previewUrl: null,
        source: 'none',
        error: message,
      });
      toast.error(`Scene #${scene.id} error`, message);
    }
  };

  const handleManualImageUpload = async (
    sceneId: number,
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    const sessionId = visualSessionRef.current;
    try {
      const asset = await blobToSceneVisualAsset(sceneId, file, 'upload');
      if (visualSessionRef.current !== sessionId) {
        if (asset.previewUrl) URL.revokeObjectURL(asset.previewUrl);
        asset.bitmap?.close();
        return;
      }
      onVisualAssetUpdate(asset);
      toast.success(`Scene #${sceneId} image uploaded`, file.name);
    } catch (err) {
      toast.error(
        'Image load failed',
        err instanceof Error ? err.message : 'Invalid or unreadable image file.',
      );
    }
  };

  const handleCustomBgmUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      const decoded = await decodeAudioFile(file);
      setCustomBgmBuffer(decoded);
      setCustomBgmName(file.name);
      setIsMixStale(true);
      toast.success('Custom BGM loaded', `${file.name} (${decoded.duration.toFixed(1)}s)`);
    } catch (err) {
      toast.error(
        'BGM decode failed',
        err instanceof Error ? err.message : 'Unable to decode BGM file.',
      );
    }
  };

  const handleClearCache = async () => {
    try {
      visualSessionRef.current += 1;
      await clearImageCache();
      onClearAllVisualAssets();
      setBatchProgress(null);
      setIsGeneratingAll(false);
      toast.info('Visual cache cleared', 'IndexedDB cached images removed.');
    } catch (err) {
      toast.error(
        'Clear cache failed',
        err instanceof Error ? err.message : 'Unable to clear IndexedDB cache.',
      );
    }
  };

  const handleExportMp4 = async () => {
    if (!script || !syncedScenes || !voiceBuffer || isExporting) return;

    if (!isWebCodecsSupported()) {
      toast.error(
        'WebCodecs not supported',
        'VideoEncoder / AudioEncoder is required for MP4 export. Please use a modern Chromium-based browser.',
      );
      return;
    }

    stopPlayback();

    const suggestedFileName = sanitizeSuggestedFilename(script.title);
    let fileHandle = null;
    try {
      const pickerResult = await acquireExportFileHandle(suggestedFileName);
      if (pickerResult.canceledByUser) {
        return;
      }
      fileHandle = pickerResult.handle;
    } catch (err) {
      toast.error(
        'File save prompt failed',
        err instanceof Error ? err.message : 'Unable to open save file picker.',
      );
      return;
    }

    setExportDone(null);
    setIsExporting(true);

    try {
      let mixToUse = mixedAudioBuffer;
      if (!mixToUse || isMixStale) {
        mixToUse = await handleRebuildMix(true);
      }
      if (!mixToUse) {
        return;
      }

      const controller = await startMp4Export({
        script,
        scenes: syncedScenes,
        quality: exportQuality,
        visualMode,
        actingMode,
        characterSeed,
        cameraMode,
        endScreen,
        captionStyle: captionSettings.style,
        captionPosition: captionSettings.position,
        captionScale: captionSettings.scale,
        captionEnabled: captionSettings.enabled,
        captionColorPreset: captionSettings.colorPreset,
        voiceEnvelope: voiceEnvelope?.data,
        voiceEnvelopeRateHz: voiceEnvelope?.rateHz,
        mixedAudioBuffer: mixToUse,
        visualAssets,
        fileHandle,
        suggestedFileName,
        onProgress: setExportProgress,
      });

      exportControllerRef.current = controller;
      const result = await controller.promise;

      if (result.status === 'canceled') {
        toast.info('Export canceled', 'Video rendering was stopped.');
      } else {
        setExportDone(result);
        onExportComplete();
        toast.success(
          'MP4 export complete',
          `Saved ${result.fileName} in ${((result.elapsedMs ?? 0) / 1000).toFixed(1)}s.`,
        );
      }
    } catch (err) {
      toast.error(
        'MP4 export failed',
        err instanceof Error ? err.message : 'WebCodecs export encountered an error.',
      );
    } finally {
      exportControllerRef.current = null;
      setIsExporting(false);
    }
  };

  const handleCancelExport = () => {
    exportControllerRef.current?.cancel();
  };

  if (!script) {
    return (
      <section className="rounded-2xl border border-dashed border-rule bg-paper-2/40 p-10 text-center max-w-xl mx-auto mt-6 space-y-4">
        <ImageIcon className="mx-auto h-10 w-10 text-ink-3" />
        <h2 className="text-base font-semibold text-ink">
          Load a Master Script First
        </h2>
        <p className="text-xs text-ink-3">
          Validate a script in Step 3 and sync your voiceover in Step 4 before previewing visuals.
        </p>
        <button
          type="button"
          onClick={onBackToStep2}
          className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-ink"
        >
          Go to Step 3
        </button>
      </section>
    );
  }

  if (!syncedScenes || !voiceBuffer) {
    return (
      <section className="rounded-2xl border border-dashed border-rule bg-paper-2/40 p-10 text-center max-w-xl mx-auto mt-6 space-y-4">
        <Clapperboard className="mx-auto h-10 w-10 text-ink-3" />
        <h2 className="text-base font-semibold text-ink">
          Sync Voiceover Audio in Step 4 First
        </h2>
        <p className="text-xs text-ink-3">
          Step 5 needs your decoded voiceover and aligned scene timeline from Step 4.
        </p>
        <button
          type="button"
          onClick={onBackToStep3}
          className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-ink"
        >
          Go to Step 4
        </button>
      </section>
    );
  }

  const readyCount = script.scenes.filter(
    (s) => visualAssets[s.id]?.status === 'ready',
  ).length;

  return (
    <div className="space-y-4">
      <div className="grid gap-6 lg:grid-cols-12">
      {/* Left Column: Visual Generation Grid & Audio Mix Controls */}
      {mode === 'look_and_sound' ? (
      <div className="lg:col-span-7 space-y-6">
        {/* Scene Visuals Panel */}
        <section className="rounded-2xl border border-rule bg-paper-2/60 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-ink">
                5A. Visual Mode &amp; Stage
              </h2>
              <p className="text-xs text-ink-3">
                Choose zero-API animated characters &amp; parallax worlds or Cloudflare AI / uploaded scene images.
              </p>
            </div>

            {visualMode === 'ai_images' ? (
              <button
                type="button"
                onClick={handleClearCache}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rule bg-paper px-2.5 py-1.5 text-[11px] font-medium text-ink-2 hover:bg-rule"
              >
                <Trash2 className="h-3.5 w-3.5 text-ink-3" />
                Clear Cache
              </button>
            ) : null}
          </div>

          <div className="grid gap-2 sm:grid-cols-2 rounded-xl bg-paper p-1.5 border border-rule">
            <button
              type="button"
              disabled={isExporting}
              onClick={() => onVisualModeChange('procedural')}
              className={`rounded-lg px-3 py-2 text-left transition-colors ${
                visualMode === 'procedural'
                  ? 'bg-accent text-white'
                  : 'text-ink-2 hover:bg-paper-2'
              }`}
            >
              <div className="text-xs font-semibold">
                Procedural Animated (Free · Instant · No API)
              </div>
              <div
                className={`text-[11px] ${
                  visualMode === 'procedural' ? 'text-paper-2/80' : 'text-ink-3'
                }`}
              >
                Animated parallax settings, weather &amp; talking characters
              </div>
            </button>

            <button
              type="button"
              disabled={isExporting}
              onClick={() => onVisualModeChange('ai_images')}
              className={`rounded-lg px-3 py-2 text-left transition-colors ${
                visualMode === 'ai_images'
                  ? 'bg-accent text-white'
                  : 'text-ink-2 hover:bg-paper-2'
              }`}
            >
              <div className="text-xs font-semibold">
                AI Pictures (Cloudflare BYOK / Uploaded · {readyCount}/{script.scenes.length})
              </div>
              <div
                className={`text-[11px] ${
                  visualMode === 'ai_images' ? 'text-paper-2/80' : 'text-ink-3'
                }`}
              >
                Generated images with procedural fallback if missing
              </div>
            </button>
          </div>

          {/* Procedural Acting & Character Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rule bg-paper/70 px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <Users className="h-4 w-4 text-accent-ink" />
              <label
                htmlFor="acting-mode-select"
                className="text-xs font-medium text-ink-2"
              >
                Acting:
              </label>
              <select
                id="acting-mode-select"
                disabled={isExporting}
                value={actingMode}
                onChange={(e) => onActingModeChange(e.target.value as ActingMode)}
                className="rounded-lg border border-rule bg-paper-2 px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
              >
                <option value="auto">Auto from words</option>
                <option value="script_only">Script only</option>
                <option value="off">Off</option>
              </select>

              <label
                htmlFor="camera-mode-select"
                className="text-xs font-medium text-ink-2 ml-1"
              >
                Camera:
              </label>
              <select
                id="camera-mode-select"
                disabled={isExporting}
                value={cameraMode}
                onChange={(e) => onCameraModeChange(e.target.value as CameraMode)}
                className="rounded-lg border border-rule bg-paper-2 px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
              >
                <option value="director_cuts">Director Cuts</option>
                <option value="slow_zoom">Slow Zoom</option>
              </select>
            </div>

            <button
              type="button"
              disabled={isExporting || actingMode === 'off'}
              onClick={onRerollCharacters}
              className="inline-flex items-center gap-1.5 rounded-lg border border-accent/40 bg-accent/10 px-3 py-1.5 text-xs font-medium text-accent-ink hover:bg-accent/20 disabled:opacity-45 transition-colors"
            >
              <Dices className="h-3.5 w-3.5" />
              New Characters (Cast #{characterSeed})
            </button>
          </div>

          {/* Animated End Screen CTA */}
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-rule bg-paper/70 px-3.5 py-2.5">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-ink-2 cursor-pointer select-none">
              <input
                type="checkbox"
                disabled={isExporting}
                checked={endScreen.enabled}
                onChange={(e) =>
                  onEndScreenChange({ ...endScreen, enabled: e.target.checked })
                }
                className="h-4 w-4 rounded border-rule bg-paper-2 accent-accent"
              />
              Animated End Screen (+2.5s CTA)
            </label>

            {endScreen.enabled ? (
              <input
                type="text"
                disabled={isExporting}
                value={endScreen.ctaText}
                onChange={(e) =>
                  onEndScreenChange({ ...endScreen, ctaText: e.target.value })
                }
                placeholder="Follow for Part 2!"
                aria-label="End screen CTA text"
                className="flex-1 min-w-[180px] rounded-lg border border-rule bg-paper-2 px-2.5 py-1.5 text-xs text-ink placeholder:text-ink-3 focus:border-accent focus:outline-none"
              />
            ) : (
              <span className="text-[11px] text-ink-3">
                Optional 2.5s outro card appended to preview &amp; MP4
              </span>
            )}
          </div>

          {visualMode === 'procedural' ? (
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3.5 text-xs text-emerald-200/90 leading-relaxed">
              <strong>Zero-API Engine Active:</strong> Style <code>{script.style}</code>{' '}
              renders deterministic multi-layer parallax backgrounds, weather particles, blinking
              characters, and speech-synced lip movements directly on Canvas—ready to preview and
              export immediately.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  aria-label="Cloudflare image model"
                  value={imageModel}
                  onChange={(e) =>
                    setImageModel(e.target.value as CloudflareImageModel)
                  }
                  className="rounded-lg border border-rule bg-paper px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
                >
                  {CLOUDFLARE_IMAGE_MODELS.map((model) => (
                    <option key={model} value={model}>
                      {model}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  disabled={isGeneratingAll}
                  onClick={handleGenerateAllVisuals}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-ink disabled:opacity-50 transition-colors"
                >
                  {isGeneratingAll ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Generating ({batchProgress?.completed ?? 0}/
                      {batchProgress?.total ?? script.scenes.length})
                    </>
                  ) : (
                    <>
                      Generate All Visuals (Parallel)
                    </>
                  )}
                </button>

                {!settings.cloudflareAccountId.trim() ||
                !settings.cloudflareApiToken.trim() ? (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-accent/35 bg-accent/10 px-3 py-2 text-xs font-medium text-accent-ink hover:bg-accent/20"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    Add Cloudflare Keys
                  </button>
                ) : null}
              </div>

              {batchProgress ? (
                <div className="w-full h-1.5 rounded-full bg-paper overflow-hidden border border-rule">
                  <div
                    className="h-full bg-accent transition-all duration-200"
                    style={{
                      width: `${
                        batchProgress.total > 0
                          ? (batchProgress.completed / batchProgress.total) * 100
                          : 0
                      }%`,
                    }}
                  />
                </div>
              ) : null}

              <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 max-h-[420px] overflow-y-auto pr-1">
                {script.scenes.map((scene, idx) => {
                  const asset = visualAssets[scene.id];
                  const status = asset?.status ?? 'idle';
                  return (
                    <div
                      key={scene.id}
                      className="rounded-xl border border-rule bg-paper/80 overflow-hidden flex flex-col"
                    >
                      <div className="relative aspect-video bg-paper-2 flex items-center justify-center overflow-hidden">
                        {asset?.previewUrl ? (
                          <img
                            src={asset.previewUrl}
                            alt={`Scene ${scene.id}`}
                            className="h-full w-full object-cover"
                          />
                        ) : status === 'generating' ? (
                          <div className="flex flex-col items-center gap-1 text-accent-ink">
                            <Loader2 className="h-5 w-5 animate-spin" />
                            <span className="text-[10px]">Generating…</span>
                          </div>
                        ) : (
                          <div className="px-3 text-center">
                            <ImageIcon className="mx-auto h-5 w-5 text-ink-3 mb-1" />
                            <span className="text-[10px] text-ink-3">
                              Procedural fallback
                            </span>
                          </div>
                        )}

                        <span className="absolute top-1.5 left-1.5 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-ink">
                          #{scene.id} · {scene.type}
                        </span>

                        {status === 'ready' ? (
                          <CheckCircle2 className="absolute top-1.5 right-1.5 h-4 w-4 text-emerald-400 drop-shadow" />
                        ) : status === 'error' ? (
                          <AlertCircle className="absolute top-1.5 right-1.5 h-4 w-4 text-rose-400 drop-shadow" />
                        ) : null}
                      </div>

                      <div className="p-2.5 flex-1 flex flex-col justify-between gap-2">
                        <p className="text-[11px] text-ink-3 line-clamp-2">
                          {asset?.error ? (
                            <span className="text-rose-300">{asset.error}</span>
                          ) : (
                            scene.visualPrompt
                          )}
                        </p>

                        <div className="flex items-center gap-1.5">
                          <label className="flex-1 cursor-pointer inline-flex items-center justify-center gap-1 rounded-md border border-rule bg-paper-2 px-2 py-1 text-[10px] font-medium text-ink-2 hover:bg-rule">
                            <Upload className="h-3 w-3" />
                            Upload
                            <input
                              type="file"
                              accept=".png,.jpg,.jpeg,.webp,image/*"
                              className="hidden"
                              onChange={(e) => void handleManualImageUpload(scene.id, e)}
                            />
                          </label>

                          <button
                            type="button"
                            disabled={isGeneratingAll || status === 'generating'}
                            onClick={() => void handleRegenerateScene(idx)}
                            className="flex-1 inline-flex items-center justify-center gap-1 rounded-md border border-rule bg-paper-2 px-2 py-1 text-[10px] font-medium text-ink-2 hover:bg-rule disabled:opacity-45"
                          >
                            <RefreshCw className="h-3 w-3" />
                            Regen
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </section>

        {/* Audio Mix Controls */}
        <section className="rounded-2xl border border-rule bg-paper-2/60 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sliders className="h-4 w-4 text-accent-ink" />
              <h2 className="text-sm font-semibold text-ink">
                5B. OfflineAudioContext Mix (Voice + Ducked BGM + SFX)
              </h2>
            </div>

            <div className="flex items-center gap-2">
              {isMixStale ? (
                <span className="rounded-md border border-accent/40 bg-accent/10 px-2 py-1 text-[10px] font-medium text-accent-ink">
                  Mix outdated
                </span>
              ) : null}
              <button
                type="button"
                disabled={isMixingAudio}
                onClick={() => void handleRebuildMix(false)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rule px-3 py-1.5 text-xs font-medium text-ink hover:bg-rule disabled:opacity-50"
              >
                {isMixingAudio ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Mixing…
                  </>
                ) : (
                  <>
                    <RefreshCw className="h-3.5 w-3.5" />
                    Rebuild Mix
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="mix-bgm-mood"
                className="block text-xs font-medium text-ink-2 mb-1"
              >
                BGM Mood
              </label>
              <select
                id="mix-bgm-mood"
                value={audioMix.bgmMood}
                onChange={(e) => {
                  onAudioMixChange({
                    ...audioMix,
                    bgmMood: e.target.value as BgmMood,
                  });
                  setIsMixStale(true);
                }}
                className="w-full rounded-lg border border-rule bg-paper px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
              >
                {BGM_MOODS.map((mood) => (
                  <option key={mood} value={mood}>
                    {BGM_LABELS[mood]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <span className="block text-xs font-medium text-ink-2 mb-1">
                Custom BGM Track (Optional)
              </span>
              <div className="flex items-center gap-2">
                <label className="flex-1 cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-lg border border-rule bg-paper px-3 py-2 text-xs text-ink-2 hover:bg-rule truncate">
                  <Music className="h-3.5 w-3.5 text-accent-ink shrink-0" />
                  <span className="truncate">
                    {customBgmName ?? 'Upload .mp3 / .wav'}
                  </span>
                  <input
                    type="file"
                    accept=".mp3,.wav,.m4a,audio/*"
                    className="hidden"
                    onChange={(e) => void handleCustomBgmUpload(e)}
                  />
                </label>
                {customBgmBuffer ? (
                  <button
                    type="button"
                    onClick={() => {
                      setCustomBgmBuffer(null);
                      setCustomBgmName(null);
                      setIsMixStale(true);
                    }}
                    className="rounded-lg border border-rule px-2.5 py-2 text-xs text-ink-2 hover:bg-rule"
                  >
                    Clear
                  </button>
                ) : null}
              </div>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <div className="flex justify-between text-xs text-ink-2 mb-1">
                <span>BGM Volume (auto-ducks on speech)</span>
                <span className="font-mono text-ink-3">
                  {Math.round(audioMix.bgmVolume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={0.8}
                step={0.02}
                value={audioMix.bgmVolume}
                onChange={(e) => {
                  onAudioMixChange({
                    ...audioMix,
                    bgmVolume: Number(e.target.value),
                  });
                  setIsMixStale(true);
                }}
                className="w-full accent-accent"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs text-ink-2 mb-1">
                <span>Transition SFX Volume</span>
                <span className="font-mono text-ink-3">
                  {Math.round(audioMix.sfxVolume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={audioMix.sfxVolume}
                onChange={(e) => {
                  onAudioMixChange({
                    ...audioMix,
                    sfxVolume: Number(e.target.value),
                  });
                  setIsMixStale(true);
                }}
                className="w-full accent-accent"
              />
            </div>

            <div className="sm:col-span-2 grid gap-4 border-t border-rule pt-4">
              <div>
                <label
                  htmlFor="mix-ambience-mode"
                  className="block text-xs font-medium text-ink-2 mb-1"
                >
                  Scene Ambience
                </label>
                <select
                  id="mix-ambience-mode"
                  value={audioMix.ambience}
                  onChange={(e) => {
                    onAudioMixChange({
                      ...audioMix,
                      ambience: e.target.value as AmbienceMode,
                    });
                    setIsMixStale(true);
                  }}
                  className="w-full rounded-lg border border-rule bg-paper px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
                >
                  <option value="auto">Auto — from each scene setting</option>
                  <option value="on">On — bed under every scene</option>
                  <option value="off">Off</option>
                </select>
              </div>

              <div>
                <div className="flex justify-between text-xs text-ink-2 mb-1">
                  <span>Ambience Volume</span>
                  <span className="font-mono text-ink-3">
                    {Math.round(audioMix.ambienceVolume * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.6}
                  step={0.05}
                  value={audioMix.ambienceVolume}
                  onChange={(e) => {
                    onAudioMixChange({
                      ...audioMix,
                      ambienceVolume: Number(e.target.value),
                    });
                    setIsMixStale(true);
                  }}
                  className="w-full accent-accent"
                />
              </div>
            </div>
          </div>
        </section>
      </div>
      ) : null}

      {/* Right Column: Real-Time Canvas Preview Player + Export Placeholder */}
      <div
        className={
          mode === 'download'
            ? 'lg:col-span-8 lg:col-start-3 space-y-6'
            : 'lg:col-span-5 space-y-6'
        }
      >
        <PreviewPlayer
          canvasRef={canvasRef}
          width={previewDims.width}
          height={previewDims.height}
          aspectRatio={script.aspectRatio}
          currentTimeSec={currentTimeSec}
          totalDurationSec={totalDurationSec}
          isPlaying={isPlaying}
          scenes={syncedScenes}
          audioLabel={
            mixedAudioBuffer
              ? isMixStale
                ? 'Mix stale (rebuild to update)'
                : 'Mixed audio ready'
              : 'Voiceover fallback'
          }
          onTogglePlay={handleTogglePlay}
          onScrub={handleScrub}
        />

        {/* Caption Style & Layout */}
        {mode === 'look_and_sound' ? (
        <section className="rounded-2xl border border-rule bg-paper-2/60 p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-ink">
              5C. Caption Style &amp; Layout
            </h3>
            <p className="text-xs text-ink-3">
              Word-timed viral captions rendered in the Canvas 2D pipeline — previewed and exported identically.
            </p>
          </div>
          <CaptionStylePicker
            value={captionSettings}
            onChange={onCaptionSettingsChange}
            disabled={isExporting}
            theme={script.theme}
          />
        </section>
        ) : null}

        {/* Export MP4 (Web Worker + Mediabunny WebCodecs) */}
        {mode === 'download' ? (
        <section className="rounded-2xl border border-rule bg-paper-2/60 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-ink">
                Export MP4 (WebCodecs Worker)
              </h3>
              <p className="text-xs text-ink-3">
                {EXPORT_FPS} FPS ·{' '}
                {computeTotalFrameCount(totalDurationSec, EXPORT_FPS)} frames ·{' '}
                {totalDurationSec.toFixed(1)}s
              </p>
            </div>
            <div className="flex items-center gap-1 rounded-lg bg-paper p-1 border border-rule">
              {(['720p', '1080p'] as const).map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={isExporting}
                  onClick={() => onExportQualityChange(q)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                    exportQuality === q
                      ? 'bg-accent text-white font-semibold'
                      : 'text-ink-3 hover:text-ink-2'
                  }`}
                >
                  {q === '1080p' ? '1080p Full HD' : '720p Fast'}
                </button>
              ))}
            </div>
          </div>

          {isExporting && exportProgress ? (
            <div className="rounded-xl border border-accent/30 bg-paper/90 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-accent-ink capitalize">
                  {exportProgress.stage.replace('_', ' ')}…
                </span>
                <span className="font-mono text-ink-2">
                  {exportProgress.percent.toFixed(1)}%
                </span>
              </div>

              <div className="h-2 w-full overflow-hidden rounded-full bg-paper-2 border border-rule">
                <div
                  className="h-full bg-accent transition-all duration-150"
                  style={{ width: `${Math.min(100, exportProgress.percent)}%` }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-3">
                <span>
                  Frame {exportProgress.renderedFrames}/{exportProgress.totalFrames}
                </span>
                <span>
                  {exportProgress.fps > 0 ? `${exportProgress.fps} fps` : 'Warming up…'}
                  {exportProgress.etaSec !== null
                    ? ` · ETA ${exportProgress.etaSec}s`
                    : ''}
                </span>
              </div>
            </div>
          ) : null}

          {exportDone && exportDone.status === 'complete' ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3 text-xs text-emerald-200">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <div className="min-w-0">
                <p className="font-semibold">
                  Exported {exportDone.fileName}
                </p>
                <p className="text-[11px] text-emerald-300/80">
                  Finished in {((exportDone.elapsedMs ?? 0) / 1000).toFixed(1)}s via{' '}
                  {exportDone.mode === 'stream'
                    ? 'disk StreamTarget'
                    : 'BufferTarget download'}
                  .
                </p>
              </div>
            </div>
          ) : null}

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={isExporting || isMixingAudio}
              onClick={() => void handleExportMp4()}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-xs font-semibold text-white hover:bg-accent-ink disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {isExporting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Exporting {exportQuality} MP4…
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" />
                  Export MP4 ({exportQuality === '1080p' ? '1080p Full HD' : '720p Fast'})
                </>
              )}
            </button>

            {isExporting ? (
              <button
                type="button"
                onClick={handleCancelExport}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3.5 py-2.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/25 transition-colors"
              >
                <XCircle className="h-4 w-4" />
                Cancel Export
              </button>
            ) : null}
          </div>
        </section>
        ) : null}
      </div>
      </div>

      {mode === 'download' ? (
        <StepActionBar
          onBack={onBackToStep5}
          backLabel="Back to look & sound"
          autoSavedAt={autoSavedAt}
          hint="Rendered in an OffscreenCanvas Web Worker and encoded with WebCodecs"
          exportMode
          onExport={() => void handleExportMp4()}
          exportLabel={`Export ${exportQuality === '1080p' ? '1080p' : '720p'} MP4`}
          exportDisabled={isMixingAudio}
          isExporting={isExporting}
        />
      ) : (
        <StepActionBar
          onBack={onBackToStep3}
          backLabel="Back to voice"
          onNext={onNextToDownload}
          nextLabel="Continue to download"
          autoSavedAt={autoSavedAt}
          hint="Preview, captions, BGM and SFX are tuned here. Export lives in the next step."
        />
      )}
    </div>
  );
}
