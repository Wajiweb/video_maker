import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from 'react';
import {
  AudioWaveform,
  CheckCircle2,
  Clock,
  Cpu,
  Download,
  FileAudio,
  KeyRound,
  Keyboard,
  Loader2,
  Music,
  Play,
  RotateCcw,
  Scissors,
  Sparkles,
  Square,
  Undo2,
  Upload,
  Wand2,
} from 'lucide-react';
import {
  alignOfflineWordRatio,
  alignWithGroqWhisper,
  buildTapSyncedTimeline,
} from '../audio/aligner';
import { playSfxWithFallback } from '../audio/audioPack';
import {
  decodeAudioFile,
  encodeWavBlob,
  trimDeadAir,
} from '../audio/audioUtils';
import {
  GEMINI_PREBUILT_VOICES,
  GEMINI_TTS_MODELS,
  generateGeminiVoiceover,
  type GeminiPrebuiltVoice,
  type GeminiTtsModel,
} from '../audio/geminiTts';
import type { ByokSettings } from '../store/settings';
import {
  BGM_MOODS,
  type AudioMixSettings,
  type BgmMood,
  type MasterScript,
  type SceneType,
  type SfxType,
} from '../types/script';
import type { SyncedScene, SyncMode } from '../types/timeline';
import { StatusPill, StepActionBar } from './StepActionBar';
import { useToast } from './ToastProvider';

interface Step3VoiceAndSyncProps {
  script: MasterScript | null;
  settings: ByokSettings;
  audioBuffer: AudioBuffer | null;
  audioFileName: string | null;
  syncedScenes: SyncedScene[] | null;
  syncMode: SyncMode | null;
  audioMix: AudioMixSettings;
  onAudioMixChange: (next: AudioMixSettings) => void;
  onAudioChange: (
    buffer: AudioBuffer | null,
    fileName: string | null,
    downloadBlob?: Blob | null,
  ) => void;
  audioDownloadBlob: Blob | null;
  onTimelineChange: (scenes: SyncedScene[] | null, mode: SyncMode | null) => void;
  onOpenSettings: () => void;
  onBackToStep2: () => void;
  onProceedToStep4: () => void;
  autoSavedAt: string | null;
}

type VoiceTab = 'upload' | 'gemini_tts';

const SCENE_BAR_COLORS: Record<SceneType, string> = {
  hook: 'bg-rose-500/80 hover:bg-rose-400',
  story: 'bg-sky-500/80 hover:bg-sky-400',
  stat: 'bg-amber-500/80 hover:bg-amber-400',
  quote: 'bg-violet-500/80 hover:bg-violet-400',
};

const SYNC_MODE_LABEL: Record<SyncMode, string> = {
  groq_whisper: 'Groq Whisper Word-Sync',
  offline_ratio: 'Offline Smart Word-Ratio',
  tap_sync: 'Interactive Tap-to-Sync',
};

function formatTimeSec(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec - mins * 60;
  return `${mins}:${rem.toFixed(2).padStart(5, '0')}`;
}

export function Step3VoiceAndSync({
  script,
  settings,
  audioBuffer,
  audioFileName,
  syncedScenes,
  syncMode,
  audioMix,
  onAudioMixChange,
  onAudioChange,
  audioDownloadBlob,
  onTimelineChange,
  onOpenSettings,
  onBackToStep2,
  onProceedToStep4,
  autoSavedAt,
}: Step3VoiceAndSyncProps) {
  const toast = useToast();
  const [voiceTab, setVoiceTab] = useState<VoiceTab>('upload');
  const [isDragging, setIsDragging] = useState(false);
  const [isDecoding, setIsDecoding] = useState(false);

  // Gemini TTS controls
  const [ttsModel, setTtsModel] = useState<GeminiTtsModel>('gemini-3.8-flash-tts');
  const [ttsVoice, setTtsVoice] = useState<GeminiPrebuiltVoice>('Kore');
  const [isGeneratingTts, setIsGeneratingTts] = useState(false);
  const [ttsProgress, setTtsProgress] = useState<{ done: number; total: number } | null>(
    null,
  );

  // Alignment state
  const [isSyncingGroq, setIsSyncingGroq] = useState(false);
  const [tapActive, setTapActive] = useState(false);
  const [tapStarts, setTapStarts] = useState<number[]>([0]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const previewCtxRef = useRef<AudioContext | null>(null);

  const [audioUrl, setAudioUrl] = useState<string | null>(null);

  const uniqueSfx = useMemo<SfxType[]>(() => {
    if (!script) return [];
    const list = script.scenes
      .map((scene) => scene.sfx)
      .filter((sfx) => sfx !== 'none');
    return Array.from(new Set(list));
  }, [script]);

  useEffect(() => {
    return () => {
      void previewCtxRef.current?.close().catch(() => {});
      previewCtxRef.current = null;
    };
  }, []);

  const handlePreviewSfx = useCallback(
    async (sfx: SfxType) => {
      try {
        if (!previewCtxRef.current) {
          previewCtxRef.current = new AudioContext();
        }
        const ctx = previewCtxRef.current;
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }
        const gain = ctx.createGain();
        gain.gain.value = audioMix.sfxVolume;
        gain.connect(ctx.destination);
        playSfxWithFallback(ctx, gain, sfx, 0);
      } catch (err) {
        toast.error(
          'Sound preview failed',
          err instanceof Error ? err.message : 'Unable to preview this SFX cue.',
        );
      }
    },
    [audioMix.sfxVolume, toast],
  );

  useEffect(() => {
    if (!audioBuffer) {
      setAudioUrl(null);
      return;
    }
    const blob = audioDownloadBlob ?? encodeWavBlob(audioBuffer);
    const url = URL.createObjectURL(blob);
    setAudioUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [audioBuffer, audioDownloadBlob]);

  const applyOfflineSync = useCallback(
    (buf: AudioBuffer, targetScript: MasterScript, notify = false) => {
      const synced = alignOfflineWordRatio(targetScript.scenes, buf.duration);
      onTimelineChange(synced, 'offline_ratio');
      if (notify) {
        toast.success(
          'Offline Word-Ratio sync complete',
          `Aligned ${synced.length} scenes across ${buf.duration.toFixed(1)}s.`,
        );
      }
    },
    [onTimelineChange, toast],
  );

  const ingestFile = useCallback(
    async (file: File) => {
      setIsDecoding(true);
      try {
        const decoded = await decodeAudioFile(file);
        onAudioChange(decoded, file.name, file);
        toast.success(
          'Voiceover loaded',
          `${file.name} (${decoded.duration.toFixed(1)}s, ${decoded.sampleRate} Hz)`,
        );
        if (script) {
          applyOfflineSync(decoded, script, false);
        }
      } catch (err) {
        toast.error(
          'Audio decode failed',
          err instanceof Error ? err.message : 'Unable to decode selected audio file.',
        );
      } finally {
        setIsDecoding(false);
      }
    },
    [applyOfflineSync, onAudioChange, script, toast],
  );

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void ingestFile(file);
    }
  };

  const handleTrimDeadAir = () => {
    if (!audioBuffer) return;
    try {
      const before = audioBuffer.duration;
      const trimmed = trimDeadAir(audioBuffer, 0.25, 0.015);
      const removed = before - trimmed.duration;
      if (removed < 0.05) {
        toast.info('No long pauses detected', 'Audio already has no silence > 0.25s.');
        return;
      }
      const wav = encodeWavBlob(trimmed);
      onAudioChange(trimmed, audioFileName ?? 'voiceover-trimmed.wav', wav);
      toast.success(
        'Dead air trimmed',
        `Removed ${removed.toFixed(2)}s of silence (${trimmed.duration.toFixed(1)}s remaining).`,
      );
      if (script) {
        applyOfflineSync(trimmed, script, false);
      }
    } catch (err) {
      toast.error(
        'Trim Dead Air failed',
        err instanceof Error ? err.message : 'Failed to process audio buffer.',
      );
    }
  };

  const handleGenerateTts = async () => {
    if (!script) return;
    if (!settings.geminiApiKey.trim()) {
      toast.error(
        'Gemini API Key required',
        'Add your Gemini API Key in Settings to generate built-in TTS.',
      );
      onOpenSettings();
      return;
    }

    setIsGeneratingTts(true);
    setTtsProgress(null);
    try {
      const result = await generateGeminiVoiceover({
        apiKey: settings.geminiApiKey,
        model: ttsModel,
        voiceName: ttsVoice,
        script,
        onProgress: (done, total) => setTtsProgress({ done, total }),
      });

      const fileName = `${script.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .slice(0, 32) || 'voiceover'}-${ttsModel}.wav`;

      onAudioChange(result.audioBuffer, fileName, result.wavBlob);
      toast.success(
        'Gemini TTS generated',
        `Synthesized ${result.audioBuffer.duration.toFixed(1)}s across ${result.chunksGenerated} chunk(s).`,
      );
      applyOfflineSync(result.audioBuffer, script, false);
    } catch (err) {
      toast.error(
        'Gemini TTS failed',
        err instanceof Error ? err.message : 'Unable to generate speech audio.',
      );
    } finally {
      setIsGeneratingTts(false);
      setTtsProgress(null);
    }
  };

  const handleDownloadWav = () => {
    if (!audioBuffer) return;
    const blob =
      audioDownloadBlob && audioDownloadBlob.type === 'audio/wav'
        ? audioDownloadBlob
        : encodeWavBlob(audioBuffer);
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = audioFileName?.endsWith('.wav')
      ? audioFileName
      : `${(audioFileName ?? 'voiceover').replace(/\.[^.]+$/, '')}.wav`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleGroqSync = async () => {
    if (!script || !audioBuffer) return;
    if (!settings.groqApiKey.trim()) {
      toast.error(
        'Groq API Key required',
        'Add your Groq key in Settings, or use Offline Word-Ratio / Tap-to-Sync.',
      );
      onOpenSettings();
      return;
    }

    setIsSyncingGroq(true);
    try {
      const synced = await alignWithGroqWhisper(
        script.scenes,
        audioBuffer,
        settings.groqApiKey,
      );
      onTimelineChange(synced, 'groq_whisper');
      toast.success(
        'Groq Whisper word-sync complete',
        `Aligned ${synced.length} scenes with word-level timestamps.`,
      );
    } catch (err) {
      toast.error(
        'Groq Word-Sync failed',
        err instanceof Error ? err.message : 'Whisper alignment request failed.',
      );
    } finally {
      setIsSyncingGroq(false);
    }
  };

  // Interactive Tap-to-Sync (Space key)
  const finishTapSync = useCallback(
    (boundaries: number[]) => {
      if (!script || !audioBuffer) return;
      const synced = buildTapSyncedTimeline(
        script.scenes,
        boundaries,
        audioBuffer.duration,
      );
      onTimelineChange(synced, 'tap_sync');
      setTapActive(false);
      audioRef.current?.pause();
      toast.success(
        'Tap-to-Sync applied',
        `Stamped ${boundaries.length} of ${script.scenes.length} scene starts.`,
      );
    },
    [audioBuffer, onTimelineChange, script, toast],
  );

  const startTapSync = async () => {
    if (!script || !audioBuffer || !audioRef.current) return;
    setTapStarts([0]);
    setTapActive(true);
    try {
      audioRef.current.currentTime = 0;
      await audioRef.current.play();
    } catch (err) {
      setTapActive(false);
      toast.error(
        'Audio playback failed',
        err instanceof Error ? err.message : 'Could not start audio playback.',
      );
    }
  };

  const recordTap = useCallback(() => {
    if (!tapActive || !script || !audioRef.current) return;
    const nextSceneIdx = tapStarts.length;
    if (nextSceneIdx >= script.scenes.length) {
      finishTapSync(tapStarts);
      return;
    }

    const nowSec = audioRef.current.currentTime;
    const prevSec = tapStarts[tapStarts.length - 1];
    const stamped = Math.max(prevSec + 0.08, nowSec);
    const updated = [...tapStarts, Number(stamped.toFixed(3))];
    setTapStarts(updated);

    if (updated.length >= script.scenes.length) {
      finishTapSync(updated);
    }
  }, [finishTapSync, script, tapActive, tapStarts]);

  useEffect(() => {
    if (!tapActive) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      e.preventDefault();
      recordTap();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [recordTap, tapActive]);

  if (!script) {
    return (
      <div className="space-y-4">
        <section className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/40 p-10 text-center max-w-xl mx-auto mt-6 space-y-4">
          <AudioWaveform className="mx-auto h-10 w-10 text-zinc-600" />
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-zinc-100">
              Load a Master Script First
            </h2>
            <p className="text-xs text-zinc-400">
              Step 3 needs a validated script from Step 2 before ingesting voiceover and syncing scene timestamps.
            </p>
          </div>
          <button
            type="button"
            onClick={onBackToStep2}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
          >
            Go to Step 2
          </button>
        </section>
        <StepActionBar
          onBack={onBackToStep2}
          backLabel="Back to Script & Scenes"
          autoSavedAt={autoSavedAt}
          hidePrimary
        />
      </div>
    );
  }

  const currentTapSceneIdx = Math.min(tapStarts.length - 1, script.scenes.length - 1);
  const nextTapSceneIdx = tapStarts.length < script.scenes.length ? tapStarts.length : null;

  return (
    <div className="space-y-4">
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Left column: Voiceover ingestion & optional Gemini TTS */}
      <section className="lg:col-span-5 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-zinc-100">
              3A. Voiceover Audio
            </h2>
            <p className="text-xs text-zinc-400">
              Upload your recorded/TTS track (.mp3, .wav, .m4a) or synthesize via Gemini.
            </p>
          </div>
          <FileAudio className="h-5 w-5 text-amber-400 shrink-0" />
        </div>

        <div className="flex items-center gap-1.5 rounded-xl bg-zinc-950 p-1 border border-zinc-800">
          <button
            type="button"
            onClick={() => setVoiceTab('upload')}
            className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
              voiceTab === 'upload'
                ? 'bg-zinc-800 text-zinc-100'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Upload className="h-3.5 w-3.5" />
            Upload Voiceover
          </button>
          <button
            type="button"
            onClick={() => setVoiceTab('gemini_tts')}
            className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
              voiceTab === 'gemini_tts'
                ? 'bg-zinc-800 text-zinc-100'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Gemini TTS (Optional)
          </button>
        </div>

        {voiceTab === 'upload' ? (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`cursor-pointer rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
              isDragging
                ? 'border-amber-400 bg-amber-500/10'
                : 'border-zinc-700 bg-zinc-950/70 hover:border-zinc-500'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".mp3,.wav,.m4a,audio/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void ingestFile(file);
              }}
            />
            {isDecoding ? (
              <div className="flex flex-col items-center gap-2 text-amber-300">
                <Loader2 className="h-7 w-7 animate-spin" />
                <p className="text-xs font-medium">Decoding audio waveform…</p>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2">
                <Upload className="h-7 w-7 text-zinc-400" />
                <p className="text-xs font-medium text-zinc-200">
                  Drop `.mp3`, `.wav`, or `.m4a` here, or click to browse
                </p>
                <p className="text-[11px] text-zinc-500">
                  Decoded 100% locally in your browser via Web Audio API
                </p>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="tts-model"
                  className="block text-xs font-medium text-zinc-300 mb-1"
                >
                  TTS Model
                </label>
                <select
                  id="tts-model"
                  value={ttsModel}
                  onChange={(e) => setTtsModel(e.target.value as GeminiTtsModel)}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-2 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                >
                  {GEMINI_TTS_MODELS.map((model) => (
                    <option key={model} value={model}>
                      {model}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="tts-voice"
                  className="block text-xs font-medium text-zinc-300 mb-1"
                >
                  Voice
                </label>
                <select
                  id="tts-voice"
                  value={ttsVoice}
                  onChange={(e) => setTtsVoice(e.target.value as GeminiPrebuiltVoice)}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-2 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                >
                  {GEMINI_PREBUILT_VOICES.map((voice) => (
                    <option key={voice} value={voice}>
                      {voice}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {script.voiceDirection ? (
              <p className="rounded-lg bg-zinc-900/90 border border-zinc-800 px-3 py-2 text-[11px] text-zinc-400">
                <strong className="text-zinc-300">Direction:</strong>{' '}
                {script.voiceDirection}
              </p>
            ) : null}

            {!settings.geminiApiKey.trim() ? (
              <button
                type="button"
                onClick={onOpenSettings}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-300 hover:bg-amber-500/20"
              >
                <KeyRound className="h-3.5 w-3.5" />
                Add Gemini API Key in Settings
              </button>
            ) : null}

            <button
              type="button"
              disabled={isGeneratingTts}
              onClick={handleGenerateTts}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-50 transition-colors"
            >
              {isGeneratingTts ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Synthesizing
                  {ttsProgress ? ` (${ttsProgress.done}/${ttsProgress.total})` : '…'}
                </>
              ) : (
                <>
                  <Wand2 className="h-3.5 w-3.5" />
                  Generate Voiceover ({script.scenes.length} scenes)
                </>
              )}
            </button>
          </div>
        )}

        {audioBuffer && audioUrl ? (
          <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-zinc-100">
                  {audioFileName ?? 'Loaded Voiceover'}
                </p>
                <p className="text-[11px] text-zinc-400">
                  {audioBuffer.duration.toFixed(2)}s · {audioBuffer.sampleRate} Hz ·{' '}
                  {audioBuffer.numberOfChannels}ch
                </p>
              </div>
              <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
            </div>

            <audio ref={audioRef} controls src={audioUrl} className="w-full h-9" />

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleTrimDeadAir}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors"
              >
                <Scissors className="h-3.5 w-3.5 text-amber-400" />
                Trim Dead Air (&gt;0.25s)
              </button>

              <button
                type="button"
                onClick={handleDownloadWav}
                className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors"
              >
                <Download className="h-3.5 w-3.5 text-zinc-400" />
                Download .wav
              </button>
            </div>
          </div>
        ) : null}

        {/* 3C. BGM mood & balance + Sound Pack cue preview */}
        <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-zinc-100">
              3C. BGM Mood &amp; Sound Pack Cues
            </h3>
            <Music className="h-4 w-4 text-amber-400" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block text-[11px] font-medium text-zinc-400">
              BGM Mood
              <select
                value={audioMix.bgmMood}
                onChange={(event) =>
                  onAudioMixChange({
                    ...audioMix,
                    bgmMood: event.target.value as BgmMood,
                  })
                }
                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-2 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
              >
                {BGM_MOODS.map((mood) => (
                  <option key={mood} value={mood}>
                    {mood}
                  </option>
                ))}
              </select>
            </label>

            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-zinc-400">
                <span>BGM Balance</span>
                <span className="font-mono">
                  {Math.round(audioMix.bgmVolume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={0.8}
                step={0.02}
                value={audioMix.bgmVolume}
                onChange={(event) =>
                  onAudioMixChange({
                    ...audioMix,
                    bgmVolume: Number(event.target.value),
                  })
                }
                className="w-full accent-amber-500"
              />
              <div className="flex justify-between text-[11px] text-zinc-400">
                <span>SFX Balance</span>
                <span className="font-mono">
                  {Math.round(audioMix.sfxVolume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={audioMix.sfxVolume}
                onChange={(event) =>
                  onAudioMixChange({
                    ...audioMix,
                    sfxVolume: Number(event.target.value),
                  })
                }
                className="w-full accent-amber-500"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-zinc-400">
              Cue preview ({uniqueSfx.length})
            </p>
            <div className="flex flex-wrap gap-1.5">
              {uniqueSfx.length === 0 ? (
                <span className="text-[11px] text-zinc-500">
                  No SFX cues in this script.
                </span>
              ) : (
                uniqueSfx.map((sfx) => (
                  <button
                    key={sfx}
                    type="button"
                    onClick={() => void handlePreviewSfx(sfx)}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200 hover:bg-zinc-800"
                  >
                    <Play className="h-3 w-3 text-emerald-400" />
                    {sfx}
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Right column: 3-Mode Scene & Word Alignment */}
      <section className="lg:col-span-7 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 flex flex-col space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-zinc-100">
              3B. Word &amp; Scene Alignment
            </h2>
            <p className="text-xs text-zinc-400">
              Sync voiceover timing to all {script.scenes.length} scenes for karaoke captions and camera cuts.
            </p>
          </div>
          {syncMode ? (
            <StatusPill
              state="ready"
              label={`Timing synced · ${SYNC_MODE_LABEL[syncMode]}`}
            />
          ) : (
            <StatusPill state="pending" label="Timing not synced yet" />
          )}
        </div>

        {/* 3 Alignment Mode Actions */}
        <div className="grid gap-2.5 sm:grid-cols-3">
          <button
            type="button"
            disabled={!audioBuffer || isSyncingGroq}
            onClick={handleGroqSync}
            className="flex flex-col items-start gap-1 rounded-xl border border-zinc-700 bg-zinc-950/80 p-3 text-left hover:border-amber-500/60 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
          >
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
              {isSyncingGroq ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
              ) : (
                <Cpu className="h-3.5 w-3.5 text-amber-400" />
              )}
              Groq Word-Sync
            </span>
            <span className="text-[11px] text-zinc-400">
              Exact Whisper v3 Turbo word timestamps (16 kHz WAV)
            </span>
          </button>

          <button
            type="button"
            disabled={!audioBuffer}
            onClick={() => audioBuffer && applyOfflineSync(audioBuffer, script, true)}
            className="flex flex-col items-start gap-1 rounded-xl border border-zinc-700 bg-zinc-950/80 p-3 text-left hover:border-sky-500/60 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
          >
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
              <Clock className="h-3.5 w-3.5 text-sky-400" />
              Offline Word-Ratio
            </span>
            <span className="text-[11px] text-zinc-400">
              100% offline punctuation-weighted pacing
            </span>
          </button>

          <button
            type="button"
            disabled={!audioBuffer}
            onClick={tapActive ? () => finishTapSync(tapStarts) : startTapSync}
            className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left disabled:opacity-45 disabled:cursor-not-allowed transition-colors ${
              tapActive
                ? 'border-rose-500 bg-rose-500/15'
                : 'border-zinc-700 bg-zinc-950/80 hover:border-emerald-500/60'
            }`}
          >
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
              {tapActive ? (
                <Square className="h-3.5 w-3.5 text-rose-400" />
              ) : (
                <Keyboard className="h-3.5 w-3.5 text-emerald-400" />
              )}
              {tapActive ? 'Finish Tap-to-Sync' : 'Tap-to-Sync (Space)'}
            </span>
            <span className="text-[11px] text-zinc-400">
              {tapActive
                ? 'Click to finalize stamped boundaries'
                : 'Play audio & tap Space at each scene cut'}
            </span>
          </button>
        </div>

        {/* Interactive Tap-to-Sync HUD */}
        {tapActive ? (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                <Play className="h-3.5 w-3.5" />
                Live Tap-to-Sync ({tapStarts.length}/{script.scenes.length} stamped)
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={tapStarts.length <= 1}
                  onClick={() => setTapStarts((prev) => prev.slice(0, -1))}
                  className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
                >
                  <Undo2 className="h-3 w-3" />
                  Undo Last Tap
                </button>
                <button
                  type="button"
                  onClick={startTapSync}
                  className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-200 hover:bg-zinc-800"
                >
                  <RotateCcw className="h-3 w-3" />
                  Restart
                </button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-amber-500/30 bg-zinc-950/90 p-3">
                <p className="text-[10px] uppercase tracking-wider text-amber-400 font-semibold">
                  Speaking Now · Scene #{script.scenes[currentTapSceneIdx].id}
                </p>
                <p className="mt-1 text-xs text-zinc-100 leading-relaxed">
                  {script.scenes[currentTapSceneIdx].narration}
                </p>
              </div>

              <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-3">
                <p className="text-[10px] uppercase tracking-wider text-zinc-400 font-semibold">
                  {nextTapSceneIdx !== null
                    ? `Press SPACE when Scene #${script.scenes[nextTapSceneIdx].id} starts`
                    : 'All scenes stamped!'}
                </p>
                <p className="mt-1 text-xs text-zinc-400 leading-relaxed">
                  {nextTapSceneIdx !== null
                    ? script.scenes[nextTapSceneIdx].narration
                    : 'Click Finish Tap-to-Sync or press Space once more to apply.'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={recordTap}
              className="w-full rounded-lg bg-amber-500 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
            >
              Tap (or Press Spacebar) to Stamp Next Scene
            </button>
          </div>
        ) : null}

        {/* Visual Timeline + Synced Scene Rows */}
        {!syncedScenes ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center py-14 px-6 border border-dashed border-zinc-800 rounded-xl">
            <AudioWaveform className="h-10 w-10 text-zinc-600 mb-3" />
            <p className="text-sm font-medium text-zinc-300">
              No timeline aligned yet
            </p>
            <p className="mt-1 text-xs text-zinc-500 max-w-sm">
              Upload or generate a voiceover track on the left, then pick Groq Word-Sync,
              Offline Word-Ratio, or Tap-to-Sync.
            </p>
          </div>
        ) : (
          <>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                <span>Timeline Distribution</span>
                <span>
                  Total: {formatTimeSec(syncedScenes[syncedScenes.length - 1].endSec)}
                </span>
              </div>
              <div className="flex h-6 w-full overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950">
                {syncedScenes.map((scene) => {
                  const total = syncedScenes[syncedScenes.length - 1].endSec || 1;
                  const widthPct = ((scene.endSec - scene.startSec) / total) * 100;
                  return (
                    <div
                      key={scene.id}
                      style={{ width: `${Math.max(widthPct, 1)}%` }}
                      title={`#${scene.id} (${scene.type}): ${formatTimeSec(scene.startSec)} – ${formatTimeSec(scene.endSec)}`}
                      className={`flex items-center justify-center border-r border-zinc-950/70 text-[10px] font-semibold text-zinc-950 transition-colors ${SCENE_BAR_COLORS[scene.type]}`}
                    >
                      {widthPct >= 6 ? `#${scene.id}` : ''}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2 overflow-y-auto max-h-[360px] pr-1">
              {syncedScenes.map((scene) => {
                const dur = scene.endSec - scene.startSec;
                return (
                  <div
                    key={scene.id}
                    className="rounded-xl border border-zinc-800 bg-zinc-950/80 px-3.5 py-2.5 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-semibold text-zinc-200">
                          #{scene.id}
                        </span>
                        <span className="uppercase text-[10px] tracking-wide text-zinc-400">
                          {scene.type}
                        </span>
                        <span className="text-[11px] text-zinc-500">
                          {scene.words.length} timed words
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-amber-300">
                        {formatTimeSec(scene.startSec)} → {formatTimeSec(scene.endSec)}{' '}
                        <span className="text-zinc-500">({dur.toFixed(2)}s)</span>
                      </div>
                    </div>
                    <p className="text-xs text-zinc-300 line-clamp-2">{scene.narration}</p>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>
    </div>

    <StepActionBar
      onBack={onBackToStep2}
      backLabel="Back to Script & Scenes"
      onNext={onProceedToStep4}
      nextLabel="Next Step: Captions, Preview & Export"
      autoSavedAt={autoSavedAt}
      hint={
        syncedScenes
          ? 'Timings ready — captions and visuals are next.'
          : 'No sync yet? Next auto-runs Offline Word-Ratio so you never get stuck.'
      }
    />
    </div>
  );
}
