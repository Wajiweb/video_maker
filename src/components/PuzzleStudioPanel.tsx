import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import {
  CheckCircle2,
  ClipboardCopy,
  Download,
  FileCode2,
  Mic,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Timer,
  Trash2,
  Volume2,
  XCircle,
} from 'lucide-react';
import { decodeAudioFile } from '../audio/audioUtils';
import { mixPuzzleAudio } from '../audio/mixer';
import {
  buildCustomPuzzlePrompt,
  buildPuzzleSfxEvents,
  clampThinkingSec,
  computePuzzleTimeline,
  generateBuiltInFiveRoundPack,
  parsePuzzlePackJson,
} from '../prompts/puzzleTemplates';
import { getCanvasDimensions, type RenderQuality } from '../render/director';
import {
  acquireExportFileHandle,
  isWebCodecsSupported,
  sanitizeSuggestedFilename,
  startPuzzleMp4Export,
  type ExportController,
  type ExportProgressUpdate,
  type ExportResult,
} from '../render/exporter';
import { ensureStudioFontsLoaded } from '../render/fonts';
import { renderPuzzleFrame } from '../render/puzzleRenderer';
import {
  MAX_THINKING_SEC,
  MIN_THINKING_SEC,
  type PuzzleFormat,
  type PuzzlePack,
  type PuzzleRevealMode,
} from '../types/puzzle';
import {
  ASPECT_RATIOS,
  BGM_MOODS,
  THEMES,
  type AspectRatio,
  type BgmMood,
  type Theme,
} from '../types/script';
import { useToast } from './ToastProvider';

const FORMAT_BADGE_MAP: Record<PuzzleFormat, { label: string; badge: string }> = {
  emoji_maths: {
    label: 'Emoji Maths',
    badge: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  },
  odd_one_out: {
    label: 'Odd One Out',
    badge: 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30',
  },
  number_sequence: {
    label: 'Number Logic',
    badge: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
  },
  trivia_mcq: {
    label: 'Trivia MCQ',
    badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  },
  riddle: {
    label: 'Riddle',
    badge: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  },
};

function formatClock(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const rem = Math.floor(safe % 60);
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export function PuzzleStudioPanel({
  soundPackRevision = 0,
}: {
  soundPackRevision?: number;
}) {
  const toast = useToast();
  const [variantIndex, setVariantIndex] = useState(0);
  const [pack, setPack] = useState<PuzzlePack>(() =>
    generateBuiltInFiveRoundPack({ variantIndex: 0 }),
  );
  const [exportQuality, setExportQuality] = useState<RenderQuality>('1080p');

  // Optional custom topic JSON drawer
  const [showCustomJsonDrawer, setShowCustomJsonDrawer] = useState(false);
  const [customTopic, setCustomTopic] = useState('Mind-Bending Brain Teasers');
  const [customJsonText, setCustomJsonText] = useState('');

  // Optional Voiceover (works 100% with ZERO voiceover)
  const [voiceBuffer, setVoiceBuffer] = useState<AudioBuffer | null>(null);
  const [voiceFileName, setVoiceFileName] = useState<string | null>(null);

  // Audio mix & playback state
  const [mixedAudioBuffer, setMixedAudioBuffer] = useState<AudioBuffer | null>(
    null,
  );
  const [isMixingAudio, setIsMixingAudio] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);

  // WebCodecs MP4 export state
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
  const playbackAnchorRef = useRef<{ ctxStart: number; offsetSec: number }>({
    ctxStart: 0,
    offsetSec: 0,
  });
  const currentTimeRef = useRef(0);
  currentTimeRef.current = currentTimeSec;
  const isPlayingRef = useRef(false);
  isPlayingRef.current = isPlaying;

  const timeline = useMemo(
    () => computePuzzleTimeline(pack, voiceBuffer?.duration ?? 0),
    [pack, voiceBuffer],
  );
  const previewDims = useMemo(
    () => getCanvasDimensions(pack.aspectRatio, exportQuality),
    [exportQuality, pack.aspectRatio],
  );

  const renderStateRef = useRef({ pack, timeline });
  renderStateRef.current = { pack, timeline };

  const stopPlayback = useCallback(() => {
    playbackTokenRef.current += 1;
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (activeSourceRef.current) {
      try {
        activeSourceRef.current.stop();
      } catch {
        // Ignore already-stopped AudioBufferSourceNode
      }
      activeSourceRef.current.disconnect();
      activeSourceRef.current = null;
    }
    setIsPlaying(false);
  }, []);

  const drawAtTime = useCallback(
    (timeSec: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        toast.error('Canvas Error', 'Unable to acquire 2D rendering context.');
        return;
      }
      const latest = renderStateRef.current;
      renderPuzzleFrame(ctx, timeSec, {
        width: canvas.width,
        height: canvas.height,
        pack: latest.pack,
        timeline: latest.timeline,
      });
    },
    [toast],
  );

  // Preload bundled studio fonts cleanly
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
            err instanceof Error ? err.message : 'Unable to load studio fonts.',
          );
        }
      });
    return () => {
      mounted = false;
    };
  }, [drawAtTime, toast]);

  // Redraw when paused and pack/dimensions/scrubber change
  useEffect(() => {
    if (!isPlaying) {
      drawAtTime(currentTimeSec);
    }
  }, [currentTimeSec, drawAtTime, isPlaying, pack, previewDims, timeline]);

  // Invalidate cached mix when audio-relevant settings change
  useEffect(() => {
    mixTokenRef.current += 1;
    setMixedAudioBuffer(null);
  }, [
    pack.bgmMood,
    pack.revealMode,
    pack.thinkingSec,
    pack.rounds,
    soundPackRevision,
    voiceBuffer,
  ]);

  // Unmount cleanup
  useEffect(() => {
    return () => {
      stopPlayback();
      exportControllerRef.current?.cancel();
      if (liveAudioCtxRef.current) {
        void liveAudioCtxRef.current.close().catch(() => {});
        liveAudioCtxRef.current = null;
      }
    };
  }, [stopPlayback]);

  const buildMix = useCallback(async (): Promise<AudioBuffer> => {
    const token = ++mixTokenRef.current;
    setIsMixingAudio(true);
    try {
      const sfxEvents = buildPuzzleSfxEvents(timeline, pack.revealMode);
      const rendered = await mixPuzzleAudio({
        totalDurationSec: timeline.totalDurationSec,
        sfxEvents,
        bgmMood: pack.bgmMood,
        voiceBuffer,
      });
      if (token === mixTokenRef.current) {
        setMixedAudioBuffer(rendered);
      }
      return rendered;
    } finally {
      if (token === mixTokenRef.current) {
        setIsMixingAudio(false);
      }
    }
  }, [pack.bgmMood, pack.revealMode, timeline, voiceBuffer]);

  const handleTogglePlay = async () => {
    if (isPlaying) {
      stopPlayback();
      return;
    }

    try {
      let bufferToPlay = mixedAudioBuffer;
      if (!bufferToPlay) {
        bufferToPlay = await buildMix();
      }

      const startOffset =
        currentTimeSec >= timeline.totalDurationSec - 0.05 ? 0 : currentTimeSec;

      if (!liveAudioCtxRef.current) {
        const AudioCtx =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext;
        liveAudioCtxRef.current = new AudioCtx();
      }
      const audioCtx = liveAudioCtxRef.current;
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
      }

      stopPlayback();
      const myToken = playbackTokenRef.current;

      const source = audioCtx.createBufferSource();
      source.buffer = bufferToPlay;
      source.connect(audioCtx.destination);
      activeSourceRef.current = source;

      playbackAnchorRef.current = {
        ctxStart: audioCtx.currentTime,
        offsetSec: startOffset,
      };
      setIsPlaying(true);
      source.start(0, startOffset);

      source.onended = () => {
        if (playbackTokenRef.current === myToken) {
          stopPlayback();
          setCurrentTimeSec(timeline.totalDurationSec);
          drawAtTime(timeline.totalDurationSec);
        }
      };

      const tickFrame = () => {
        if (playbackTokenRef.current !== myToken) return;
        const elapsed =
          playbackAnchorRef.current.offsetSec +
          (audioCtx.currentTime - playbackAnchorRef.current.ctxStart);
        if (elapsed >= timeline.totalDurationSec) {
          setCurrentTimeSec(timeline.totalDurationSec);
          drawAtTime(timeline.totalDurationSec);
          stopPlayback();
          return;
        }
        setCurrentTimeSec(elapsed);
        drawAtTime(elapsed);
        rafIdRef.current = requestAnimationFrame(tickFrame);
      };
      rafIdRef.current = requestAnimationFrame(tickFrame);
    } catch (err) {
      stopPlayback();
      toast.error(
        'Preview Playback Failed',
        err instanceof Error ? err.message : 'Unable to start audio/canvas preview.',
      );
    }
  };

  const handleGenerateBuiltInPack = () => {
    stopPlayback();
    const nextVariant = variantIndex + 1;
    setVariantIndex(nextVariant);
    const nextPack = generateBuiltInFiveRoundPack({
      aspectRatio: pack.aspectRatio,
      theme: pack.theme,
      bgmMood: pack.bgmMood,
      thinkingSec: pack.thinkingSec,
      revealMode: pack.revealMode,
      variantIndex: nextVariant,
    });
    setPack(nextPack);
    setCurrentTimeSec(0);
    setExportDone(null);
    toast.success(
      'Generated Fresh 5-Round Pack',
      `Ready with 0 APIs (${nextPack.rounds.length} rounds · ${computePuzzleTimeline(nextPack).totalDurationSec.toFixed(1)}s).`,
    );
  };

  const handleCopyCustomPrompt = async () => {
    const prompt = buildCustomPuzzlePrompt({
      topic: customTopic,
      aspectRatio: pack.aspectRatio,
      theme: pack.theme,
      bgmMood: pack.bgmMood,
      thinkingSec: pack.thinkingSec,
      revealMode: pack.revealMode,
    });
    try {
      await navigator.clipboard.writeText(prompt);
      toast.success(
        'Puzzle Prompt Copied',
        'Paste into Gemini, ChatGPT, or Claude, then paste the JSON below.',
      );
    } catch {
      toast.error('Clipboard Blocked', 'Copy permissions are unavailable.');
    }
  };

  const handleApplyCustomJson = () => {
    const res = parsePuzzlePackJson(customJsonText);
    if (!res.ok) {
      toast.error('Invalid Puzzle JSON', res.errors[0]);
      return;
    }
    stopPlayback();
    setPack(res.pack);
    setCurrentTimeSec(0);
    setExportDone(null);
    setShowCustomJsonDrawer(false);
    toast.success(
      'Custom Puzzle Pack Loaded',
      `${res.pack.rounds.length} rounds ready to preview & export.`,
    );
  };

  const handleVoiceUpload = async (ev: ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    ev.target.value = '';
    if (!file) return;
    try {
      stopPlayback();
      const decoded = await decodeAudioFile(file);
      setVoiceBuffer(decoded);
      setVoiceFileName(file.name);
      toast.success(
        'Optional Voiceover Attached',
        `${file.name} (${decoded.duration.toFixed(1)}s) will mix with puzzle SFX + BGM.`,
      );
    } catch (err) {
      toast.error(
        'Audio Decode Failed',
        err instanceof Error ? err.message : 'Unable to read audio file.',
      );
    }
  };

  const handleExportMp4 = async () => {
    if (!isWebCodecsSupported()) {
      toast.error(
        'WebCodecs Unavailable',
        'Use a modern Chrome/Edge browser with WebCodecs VideoEncoder & AudioEncoder support.',
      );
      return;
    }

    stopPlayback();
    const suggestedFileName = sanitizeSuggestedFilename(pack.title);

    // Must prompt File System Access picker BEFORE async audio mixing (user activation rule)
    let fileHandle = null;
    try {
      const picked = await acquireExportFileHandle(suggestedFileName);
      if (picked.canceledByUser) {
        return;
      }
      fileHandle = picked.handle;
    } catch (err) {
      toast.error(
        'Save File Picker Error',
        err instanceof Error ? err.message : 'Unable to open file save dialog.',
      );
      return;
    }

    setIsExporting(true);
    setExportDone(null);
    setExportProgress({
      stage: 'initializing',
      renderedFrames: 0,
      totalFrames: Math.ceil(timeline.totalDurationSec * 30),
      percent: 0,
      fps: 0,
      etaSec: null,
    });

    try {
      await ensureStudioFontsLoaded();
      const audioToEncode = mixedAudioBuffer ?? (await buildMix());

      const controller = await startPuzzleMp4Export({
        pack,
        quality: exportQuality,
        mixedAudioBuffer: audioToEncode,
        fileHandle,
        suggestedFileName,
        onProgress: (update) => setExportProgress(update),
      });
      exportControllerRef.current = controller;

      const result = await controller.promise;
      exportControllerRef.current = null;
      setIsExporting(false);

      if (result.status === 'canceled') {
        toast.info('Export Canceled', 'MP4 export was stopped cleanly.');
        return;
      }

      setExportDone(result);
      toast.success(
        'Puzzle Video Exported!',
        `${result.fileName} (${((result.elapsedMs ?? 0) / 1000).toFixed(1)}s via WebCodecs).`,
      );
    } catch (err) {
      exportControllerRef.current = null;
      setIsExporting(false);
      toast.error(
        'Export Failed',
        err instanceof Error ? err.message : 'Web Worker MP4 export failed.',
      );
    }
  };

  return (
    <div className="space-y-6">
      {/* Banner + Quick Actions */}
      <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-semibold text-emerald-300">
              <Sparkles className="h-3.5 w-3.5" />
              100% Zero-API Viral Puzzle & Quiz Engine
            </div>
            <h2 className="text-lg font-semibold text-zinc-100">
              Instant Quiz Video Generator (Emoji Maths · Odd One Out · Sequences · Trivia)
            </h2>
            <p className="text-xs text-zinc-400">
              Auto-timed countdown rings, synthesized tick-tock &amp; reveal ding SFX, deterministic confetti, and direct WebCodecs MP4 export. Zero API keys or voiceover required.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleGenerateBuiltInPack}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-400 transition-colors"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Generate Fresh 5-Round Pack
            </button>
            <button
              type="button"
              onClick={() => setShowCustomJsonDrawer((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors"
            >
              <FileCode2 className="h-3.5 w-3.5 text-cyan-400" />
              Custom Topic Prompt / JSON
            </button>
          </div>
        </div>

        {showCustomJsonDrawer ? (
          <div className="mt-4 space-y-3 rounded-xl border border-zinc-800 bg-zinc-950/80 p-4">
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex-1 min-w-[220px] space-y-1">
                <span className="text-[11px] font-medium text-zinc-400">
                  Custom Quiz Topic
                </span>
                <input
                  type="text"
                  value={customTopic}
                  onChange={(e) => setCustomTopic(e.target.value)}
                  placeholder="e.g., Space Mysteries, 90s Movies, Python Trick Questions"
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100"
                />
              </label>
              <button
                type="button"
                onClick={handleCopyCustomPrompt}
                className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3.5 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25"
              >
                <ClipboardCopy className="h-3.5 w-3.5" />
                Copy Puzzle JSON Prompt
              </button>
            </div>
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-zinc-400">
                Paste Custom Puzzle Pack JSON (or export current JSON to tweak)
              </span>
              <textarea
                rows={5}
                value={customJsonText}
                onChange={(e) => setCustomJsonText(e.target.value)}
                placeholder='Paste JSON generated by your LLM here, then click "Load Custom JSON"...'
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-[11px] text-zinc-200"
              />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleApplyCustomJson}
                className="rounded-lg bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-cyan-400"
              >
                Load Custom JSON
              </button>
              <button
                type="button"
                onClick={() => setCustomJsonText(JSON.stringify(pack, null, 2))}
                className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
              >
                Inspect Current Pack JSON
              </button>
            </div>
          </div>
        ) : null}
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left column: Controls + Round list */}
        <div className="space-y-5 lg:col-span-5">
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
            <h3 className="text-sm font-semibold text-zinc-100">
              Format, Timer &amp; Reveal Controls
            </h3>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-zinc-400">Video Title</span>
              <input
                type="text"
                value={pack.title}
                onChange={(e) =>
                  setPack((prev) => ({ ...prev, title: e.target.value }))
                }
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100"
              />
            </label>

            <div className="grid grid-cols-3 gap-2.5">
              <label className="space-y-1">
                <span className="text-[11px] font-medium text-zinc-400">Aspect</span>
                <select
                  value={pack.aspectRatio}
                  onChange={(e) =>
                    setPack((prev) => ({
                      ...prev,
                      aspectRatio: e.target.value as AspectRatio,
                    }))
                  }
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-2 text-xs text-zinc-100"
                >
                  {ASPECT_RATIOS.map((ar) => (
                    <option key={ar} value={ar}>
                      {ar}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-medium text-zinc-400">Theme</span>
                <select
                  value={pack.theme}
                  onChange={(e) =>
                    setPack((prev) => ({
                      ...prev,
                      theme: e.target.value as Theme,
                    }))
                  }
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-2 text-xs text-zinc-100"
                >
                  {THEMES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-medium text-zinc-400">BGM Mood</span>
                <select
                  value={pack.bgmMood}
                  onChange={(e) =>
                    setPack((prev) => ({
                      ...prev,
                      bgmMood: e.target.value as BgmMood,
                    }))
                  }
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-2 text-xs text-zinc-100"
                >
                  {BGM_MOODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {/* Thinking Timer */}
            <div className="space-y-1.5 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-zinc-200">
                  <Timer className="h-3.5 w-3.5 text-amber-400" />
                  Thinking Countdown Timer
                </span>
                <span className="rounded bg-amber-500/20 px-2 py-0.5 font-mono text-xs font-semibold text-amber-300">
                  {pack.thinkingSec}s
                </span>
              </div>
              <input
                type="range"
                min={MIN_THINKING_SEC}
                max={MAX_THINKING_SEC}
                step={1}
                value={pack.thinkingSec}
                onChange={(e) => {
                  const val = clampThinkingSec(Number(e.target.value));
                  setPack((prev) => ({ ...prev, thinkingSec: val }));
                }}
                className="w-full accent-amber-500"
              />
              <div className="flex justify-between text-[10px] text-zinc-500">
                <span>3s (Fast Shorts)</span>
                <span>10s (Hard Puzzle)</span>
              </div>
            </div>

            {/* Reveal Mode */}
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-zinc-400">
                Answer Reveal Mode
              </span>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    {
                      id: 'show_answer',
                      title: 'Show Answer + Confetti',
                      sub: 'Ding SFX & highlight',
                    },
                    {
                      id: 'comment_answer',
                      title: 'Comment Your Answer!',
                      sub: 'Engagement bait CTA',
                    },
                  ] as Array<{
                    id: PuzzleRevealMode;
                    title: string;
                    sub: string;
                  }>
                ).map((item) => {
                  const active = pack.revealMode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() =>
                        setPack((prev) => ({ ...prev, revealMode: item.id }))
                      }
                      className={`rounded-xl border p-2.5 text-left transition-colors ${
                        active
                          ? 'border-amber-500 bg-amber-500/15 text-amber-100'
                          : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:bg-zinc-900'
                      }`}
                    >
                      <div className="text-xs font-semibold">{item.title}</div>
                      <div className="text-[10px] text-zinc-400">{item.sub}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-zinc-400">
                End Card CTA Text
              </span>
              <input
                type="text"
                value={pack.endCardText}
                onChange={(e) =>
                  setPack((prev) => ({ ...prev, endCardText: e.target.value }))
                }
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100"
              />
            </label>

            {/* Optional Voiceover Attachment */}
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-200">
                  <Mic className="h-3.5 w-3.5 text-cyan-400" />
                  Optional Voiceover Track
                </span>
                <span className="text-[10px] text-zinc-500">
                  Not required (auto SFX mode)
                </span>
              </div>

              {voiceBuffer && voiceFileName ? (
                <div className="flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs">
                  <span className="truncate text-emerald-200">
                    {voiceFileName} ({voiceBuffer.duration.toFixed(1)}s)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      stopPlayback();
                      setVoiceBuffer(null);
                      setVoiceFileName(null);
                    }}
                    className="ml-2 text-zinc-400 hover:text-rose-300"
                    title="Remove optional voiceover"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <label className="flex cursor-pointer items-center justify-center rounded-lg border border-dashed border-zinc-700 px-3 py-2 text-xs text-zinc-300 hover:border-zinc-500 hover:bg-zinc-900">
                  <span>Attach .mp3 / .wav / .m4a (Optional)</span>
                  <input
                    type="file"
                    accept="audio/*,.mp3,.wav,.m4a"
                    onChange={handleVoiceUpload}
                    className="hidden"
                  />
                </label>
              )}
            </div>
          </div>

          {/* Rounds inspector */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-zinc-100">
                Puzzle Rounds ({pack.rounds.length})
              </h3>
              <span className="text-[11px] font-mono text-zinc-400">
                Total: {timeline.totalDurationSec.toFixed(1)}s
              </span>
            </div>

            <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
              {timeline.rounds.map((item) => {
                const meta = FORMAT_BADGE_MAP[item.round.format];
                const summary =
                  item.round.format === 'trivia_mcq'
                    ? item.round.question
                    : item.round.format === 'riddle'
                      ? item.round.riddle
                      : item.round.prompt;
                const isActive =
                  currentTimeSec >= item.startSec && currentTimeSec < item.endSec;

                return (
                  <div
                    key={item.round.id}
                    className={`rounded-xl border p-3 transition-colors ${
                      isActive
                        ? 'border-amber-500/60 bg-amber-500/10'
                        : 'border-zinc-800 bg-zinc-950/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-semibold ${meta.badge}`}
                      >
                        R{item.roundIndex + 1} · {meta.label}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            stopPlayback();
                            setCurrentTimeSec(item.thinkingStartSec + 0.15);
                          }}
                          className="rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10px] text-zinc-300 hover:bg-zinc-800"
                        >
                          Question
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            stopPlayback();
                            setCurrentTimeSec(item.revealStartSec + 0.25);
                          }}
                          className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-300 hover:bg-emerald-500/20"
                        >
                          Reveal
                        </button>
                      </div>
                    </div>
                    <p className="mt-1.5 text-xs text-zinc-200 line-clamp-2">
                      {summary}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right column: Preview Canvas + Audio Mix + WebCodecs Export */}
        <div className="space-y-5 lg:col-span-7">
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">
                  Live Canvas Preview ({previewDims.width}×{previewDims.height})
                </h3>
                <p className="text-[11px] text-zinc-400">
                  Deterministic OffscreenCanvas parity · {pack.thinkingSec}s countdown + tick-tock &amp; reveal ding SFX
                </p>
              </div>

              <div className="flex items-center gap-2">
                {(['1080p', '720p'] as RenderQuality[]).map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setExportQuality(q)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                      exportQuality === q
                        ? 'bg-amber-500 text-zinc-950 font-semibold'
                        : 'border border-zinc-700 bg-zinc-950 text-zinc-300 hover:bg-zinc-800'
                    }`}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>

            {/* Canvas Container */}
            <div className="flex justify-center rounded-xl border border-zinc-800 bg-zinc-950 p-3">
              <canvas
                ref={canvasRef}
                width={previewDims.width}
                height={previewDims.height}
                className="max-h-[540px] w-auto max-w-full rounded-lg shadow-2xl"
              />
            </div>

            {/* Playback Controls */}
            <div className="space-y-2.5">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleTogglePlay}
                  disabled={isMixingAudio || isExporting}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-60"
                >
                  {isPlaying ? (
                    <>
                      <Pause className="h-3.5 w-3.5" />
                      Pause
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5" />
                      {isMixingAudio ? 'Mixing Audio...' : 'Play with SFX & BGM'}
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    stopPlayback();
                    setCurrentTimeSec(0);
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Start
                </button>

                <button
                  type="button"
                  onClick={() => {
                    stopPlayback();
                    setCurrentTimeSec(timeline.endCardStartSec + 0.5);
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800"
                >
                  End Card
                </button>

                <span className="ml-auto font-mono text-xs text-zinc-400">
                  {formatClock(currentTimeSec)} / {formatClock(timeline.totalDurationSec)}
                </span>
              </div>

              <input
                type="range"
                min={0}
                max={Math.max(0.1, timeline.totalDurationSec)}
                step={0.05}
                value={Math.min(currentTimeSec, timeline.totalDurationSec)}
                onChange={(e) => {
                  stopPlayback();
                  setCurrentTimeSec(Number(e.target.value));
                }}
                className="w-full accent-amber-500"
              />
            </div>

            {/* Audio Mix + WebCodecs Export Bar */}
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs">
                  <Volume2 className="h-4 w-4 text-emerald-400" />
                  <span className="text-zinc-300">
                    {mixedAudioBuffer
                      ? `Audio Mix Ready (${mixedAudioBuffer.duration.toFixed(1)}s · Tick + Ding + BGM)`
                      : 'Audio auto-mixes on Play or Export (CC0 /audio/*.mp3 or Web Audio synth)'}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isMixingAudio || isExporting}
                    onClick={() => {
                      void buildMix()
                        .then((buf) =>
                          toast.success(
                            'Puzzle Audio Mixed',
                            `Rendered ${buf.duration.toFixed(1)}s stereo track.`,
                          ),
                        )
                        .catch((err) =>
                          toast.error(
                            'Audio Mix Failed',
                            err instanceof Error ? err.message : 'Unable to mix puzzle audio.',
                          ),
                        );
                    }}
                    className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
                  >
                    {isMixingAudio ? 'Mixing...' : 'Pre-Mix Audio'}
                  </button>

                  {!isExporting ? (
                    <button
                      type="button"
                      onClick={handleExportMp4}
                      className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 transition-colors"
                    >
                      <Download className="h-4 w-4" />
                      Export MP4 ({exportQuality})
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => exportControllerRef.current?.cancel()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-400"
                    >
                      <XCircle className="h-4 w-4" />
                      Cancel Export
                    </button>
                  )}
                </div>
              </div>

              {isExporting && exportProgress ? (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-[11px] text-zinc-300">
                    <span className="capitalize">
                      Stage: {exportProgress.stage.replace('_', ' ')} ({exportProgress.renderedFrames}/{exportProgress.totalFrames} frames)
                    </span>
                    <span className="font-mono">
                      {exportProgress.percent.toFixed(0)}% · {exportProgress.fps.toFixed(1)} fps
                      {exportProgress.etaSec !== null
                        ? ` · ETA ${exportProgress.etaSec.toFixed(0)}s`
                        : ''}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                    <div
                      className="h-full bg-emerald-500 transition-all"
                      style={{ width: `${Math.min(100, exportProgress.percent)}%` }}
                    />
                  </div>
                </div>
              ) : null}

              {exportDone && exportDone.status === 'complete' ? (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                  <span>
                    Saved <strong>{exportDone.fileName}</strong> in{' '}
                    {((exportDone.elapsedMs ?? 0) / 1000).toFixed(1)}s via{' '}
                    {exportDone.mode === 'stream'
                      ? 'StreamTarget (disk stream)'
                      : 'BufferTarget (browser download)'}
                    .
                  </span>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
