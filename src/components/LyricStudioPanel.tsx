import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type MouseEvent,
} from 'react';
import {
  AudioLines,
  Clock,
  Copy,
  Download,
  FileAudio,
  Loader2,
  Mic,
  MoveHorizontal,
  Music,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Upload,
  Wand2,
} from 'lucide-react';
import { decodeAudioFile, mixAudioBufferToMono } from '../audio/audioUtils';
import {
  computeVocalProbabilityCurve,
  detectVocalActivity,
  extractAudioBandsPerFrame,
  findVocalSegments,
  getFrameBands,
  type VocalSegment,
} from '../audio/lyricAudio';
import { buildLyricalTowerPrompt } from '../prompts/masterPrompt';
import { getCanvasDimensions } from '../render/director';
import {
  acquireExportFileHandle,
  exportLyricMp4,
  isWebCodecsSupported,
  sanitizeSuggestedFilename,
  type ExportController,
  type ExportProgressUpdate,
  type ExportResult,
} from '../render/exporter';
import { ensureStudioFontsLoaded } from '../render/fonts';
import {
  LYRIC_RENDER_FPS,
  renderLyricFrame,
} from '../render/lyricRenderer';
import {
  LYRIC_THEMES,
  type LyricLine,
  type LyricProject,
  type LyricTheme,
} from '../types/lyric';
import { ASPECT_RATIOS, type AspectRatio } from '../types/script';
import {
  applySyncOffset,
  formatLyricsToLrc,
  parseLyricText,
} from '../utils/lyricParser';
import { useToast } from './ToastProvider';

const BAND_COUNT = 24;
const MAX_SYNC_OFFSET_UI_SEC = 3;
const SYNC_OFFSET_NUDGE_SEC = 0.1;

function clampSyncOffset(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const clamped = Math.min(
    MAX_SYNC_OFFSET_UI_SEC,
    Math.max(-MAX_SYNC_OFFSET_UI_SEC, value),
  );
  return Math.round(clamped * 100) / 100;
}

function formatSignedSec(value: number): string {
  return `${value >= 0 ? '+' : ''}${value.toFixed(1)}s`;
}

const THEME_LABELS: Record<LyricTheme, string> = {
  neon_night: 'Neon Night',
  golden_sunset: 'Golden Sunset',
  minimal_dark: 'Minimal Dark',
  cyber_pulse: 'Cyber Pulse',
  warm_vinyl: 'Warm Vinyl',
};

const EXPORT_STAGE_LABELS: Record<ExportProgressUpdate['stage'], string> = {
  initializing: 'Initializing encoder',
  rendering: 'Rendering frames',
  encoding_audio: 'Encoding audio',
  finalizing: 'Finalizing MP4',
  complete: 'Complete',
  canceled: 'Canceled',
};

function formatTimecode(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const minutes = Math.floor(safe / 60);
  const seconds = Math.floor(safe % 60);
  const centis = Math.floor((safe % 1) * 100);
  return `${minutes}:${String(seconds).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

function clampDuration(durationSec: number): number {
  return Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 180;
}

function recomputeEndSecs(
  lines: LyricLine[],
  durationSec: number,
): LyricLine[] {
  const duration = clampDuration(durationSec);
  return lines.map((line, index) => {
    const next = lines[index + 1];
    const endSec = next
      ? Math.max(line.startSec + 0.05, next.startSec)
      : Math.max(line.startSec + 0.05, duration);
    return { ...line, endSec };
  });
}

function sortAndRenumber(
  lines: LyricLine[],
  durationSec: number,
): LyricLine[] {
  const sorted = [...lines].sort(
    (a, b) => a.startSec - b.startSec || a.id - b.id,
  );
  return recomputeEndSecs(sorted, durationSec).map((line, index) => ({
    ...line,
    id: index + 1,
  }));
}

function Waveform({ buffer }: { buffer: AudioBuffer | null }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = Math.max(320, canvas.clientWidth || 640);
    const height = 72;
    canvas.width = width;
    canvas.height = height;
    ctx.clearRect(0, 0, width, height);
    if (!buffer) return;

    const data = buffer.getChannelData(0);
    const step = Math.max(1, Math.floor(data.length / width));
    const stride = Math.max(1, Math.floor(step / 24));
    ctx.fillStyle = 'rgba(56, 189, 248, 0.55)';
    for (let x = 0; x < width; x += 1) {
      let peak = 0;
      const start = x * step;
      for (let i = 0; i < step; i += stride) {
        const value = Math.abs(data[start + i] ?? 0);
        if (value > peak) peak = value;
      }
      const barHeight = Math.max(1, peak * height * 0.9);
      ctx.fillRect(x, (height - barHeight) / 2, 1, barHeight);
    }
  }, [buffer]);

  return (
    <canvas
      ref={canvasRef}
      className="h-[72px] w-full rounded-lg bg-zinc-950/80"
      aria-label="Uploaded song waveform"
    />
  );
}

interface VocalTimelineProps {
  buffer: AudioBuffer;
  packedBands: Float32Array | null;
  vocalProb: Float32Array | null;
  vocalSegments: VocalSegment[];
  lines: LyricLine[];
  durationSec: number;
  currentTimeSec: number;
  syncOffsetSec: number;
  onSeek: (sec: number) => void;
}

function VocalTimeline({
  buffer,
  packedBands,
  vocalProb,
  vocalSegments,
  lines,
  durationSec,
  currentTimeSec,
  syncOffsetSec,
  onSeek,
}: VocalTimelineProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const presence = useMemo(
    () =>
      vocalProb && vocalProb.length > 0
        ? vocalProb
        : packedBands
          ? detectVocalActivity(packedBands, LYRIC_RENDER_FPS, BAND_COUNT)
          : null,
    [packedBands, vocalProb],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = Math.max(280, Math.floor(canvas.clientWidth || 640));
    const height = 96;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;

    const duration = Math.max(0.1, durationSec);
    const toX = (sec: number) => (sec / duration) * width;
    const clampX = (sec: number) => Math.max(0, Math.min(width, toX(sec)));

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#09090b';
    ctx.fillRect(0, 0, width, height);

    // Music-only breaks stay grey while detected vocals get a blue wash.
    ctx.fillStyle = 'rgba(63, 63, 70, 0.5)';
    let breakCursor = 0;
    for (const segment of vocalSegments) {
      const startX = clampX(segment.startSec);
      if (startX > breakCursor) {
        ctx.fillRect(breakCursor, 0, startX - breakCursor, height);
      }
      breakCursor = Math.max(breakCursor, clampX(segment.endSec));
    }
    if (breakCursor < width) {
      ctx.fillRect(breakCursor, 0, width - breakCursor, height);
    }

    for (const segment of vocalSegments) {
      const startX = clampX(segment.startSec);
      const endX = clampX(segment.endSec);
      if (endX <= startX) continue;
      const gradient = ctx.createLinearGradient(0, 0, 0, height);
      gradient.addColorStop(0, 'rgba(56, 189, 248, 0.3)');
      gradient.addColorStop(1, 'rgba(56, 189, 248, 0.06)');
      ctx.fillStyle = gradient;
      ctx.fillRect(startX, 0, endX - startX, height);
    }

    const data = buffer.getChannelData(0);
    const step = Math.max(1, Math.floor(data.length / width));
    const stride = Math.max(1, Math.floor(step / 24));
    const centerY = height * 0.6;
    ctx.fillStyle = 'rgba(56, 189, 248, 0.6)';
    for (let x = 0; x < width; x += 1) {
      let peak = 0;
      const start = x * step;
      for (let i = 0; i < step; i += stride) {
        const value = Math.abs(data[start + i] ?? 0);
        if (value > peak) peak = value;
      }
      const barHeight = Math.max(1, peak * height * 0.4);
      ctx.fillRect(x, centerY - barHeight, 1, barHeight * 2);
    }

    if (presence && presence.length > 0) {
      const stripHeight = height * 0.16;
      ctx.fillStyle = 'rgba(244, 114, 182, 0.8)';
      for (let x = 0; x < width; x += 1) {
        const frame = Math.min(
          presence.length - 1,
          Math.floor((x / width) * presence.length),
        );
        const barHeight = Math.max(1, (presence[frame] ?? 0) * stripHeight);
        ctx.fillRect(x, stripHeight - barHeight, 1, barHeight);
      }
    }

    ctx.strokeStyle = 'rgba(248, 250, 252, 0.4)';
    ctx.lineWidth = 1;
    for (const line of lines) {
      const markerSec = line.startSec + syncOffsetSec;
      if (markerSec < 0 || markerSec > duration) continue;
      const x = Math.round(toX(markerSec)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, height * 0.82);
      ctx.lineTo(x, height);
      ctx.stroke();
    }

    const playheadX = Math.max(0.5, Math.min(width - 0.5, toX(currentTimeSec)));
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(playheadX, 0);
    ctx.lineTo(playheadX, height);
    ctx.stroke();
  }, [
    buffer,
    presence,
    vocalSegments,
    lines,
    durationSec,
    currentTimeSec,
    syncOffsetSec,
  ]);

  const handleClick = (event: MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || durationSec <= 0) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = (event.clientX - rect.left) / Math.max(1, rect.width);
    onSeek(Math.min(1, Math.max(0, ratio)) * durationSec);
  };

  return (
    <canvas
      ref={canvasRef}
      onClick={handleClick}
      className="h-24 w-full cursor-pointer rounded-lg border border-zinc-800 bg-zinc-950"
      aria-label="Waveform timeline: vocal regions highlighted, click to seek"
    />
  );
}

export function LyricStudioPanel() {
  const toast = useToast();

  const [songBuffer, setSongBuffer] = useState<AudioBuffer | null>(null);
  const [songFileName, setSongFileName] = useState<string | null>(null);
  const [songUrl, setSongUrl] = useState<string | null>(null);
  const [packedBands, setPackedBands] = useState<Float32Array | null>(null);
  const [vocalProb, setVocalProb] = useState<Float32Array | null>(null);
  const [vocalSegments, setVocalSegments] = useState<VocalSegment[]>([]);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [syncOffsetSec, setSyncOffsetSec] = useState(0);

  const [lyricsText, setLyricsText] = useState('');
  const [lines, setLines] = useState<LyricLine[]>([]);
  const [title, setTitle] = useState('My Lyric Video');
  const [artist, setArtist] = useState('');
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('9:16');
  const [theme, setTheme] = useState<LyricTheme>('neon_night');

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [tapIndex, setTapIndex] = useState(0);

  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] =
    useState<ExportProgressUpdate | null>(null);
  const [exportDone, setExportDone] = useState<ExportResult | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const songUrlRef = useRef<string | null>(null);
  const tapIndexRef = useRef(0);
  const currentTimeRef = useRef(0);
  const exportControllerRef = useRef<ExportController | null>(null);

  const songDurationSec = songBuffer?.duration ?? 0;
  const project = useMemo<LyricProject | null>(() => {
    if (!songBuffer || lines.length === 0) {
      return null;
    }
    return {
      title: title.trim() || 'Untitled Lyric Video',
      artist: artist.trim() || undefined,
      aspectRatio,
      theme,
      songDurationSec: songBuffer.duration,
      fps: 30,
      syncOffsetSec,
      lines,
    };
  }, [songBuffer, lines, title, artist, aspectRatio, theme, syncOffsetSec]);

  const previewDims = useMemo(
    () => getCanvasDimensions(aspectRatio, '1080p'),
    [aspectRatio],
  );

  const vocalSummary = useMemo(() => {
    if (vocalSegments.length === 0) return null;
    let breakCount = 0;
    for (let index = 1; index < vocalSegments.length; index += 1) {
      if (
        vocalSegments[index].startSec - vocalSegments[index - 1].endSec >=
        2.5
      ) {
        breakCount += 1;
      }
    }
    return {
      firstVocalSec: vocalSegments[0].startSec,
      lastVocalSec: vocalSegments[vocalSegments.length - 1].endSec,
      breakCount,
    };
  }, [vocalSegments]);

  currentTimeRef.current = currentTimeSec;

  const stopPlayback = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    audioRef.current?.pause();
    setIsPlaying(false);
  }, []);

  const drawAtTime = useCallback(
    (timeSec: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      if (!project) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        return;
      }

      const bands = packedBands
        ? getFrameBands(
            packedBands,
            Math.floor(timeSec * LYRIC_RENDER_FPS),
            BAND_COUNT,
          )
        : new Float32Array(BAND_COUNT);
      renderLyricFrame(
        ctx,
        project,
        timeSec,
        bands,
        canvas.width,
        canvas.height,
      );
    },
    [project, packedBands],
  );

  const seekTo = useCallback(
    (next: number) => {
      if (!Number.isFinite(next)) return;
      const bound = songDurationSec > 0 ? songDurationSec : Number.POSITIVE_INFINITY;
      const clamped = Math.min(Math.max(0, next), bound);
      setCurrentTimeSec(clamped);
      if (audioRef.current) {
        audioRef.current.currentTime = clamped;
      }
      drawAtTime(clamped);
    },
    [drawAtTime, songDurationSec],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dims = getCanvasDimensions(aspectRatio, '1080p');
    canvas.width = dims.width;
    canvas.height = dims.height;
  }, [aspectRatio]);

  useEffect(() => {
    drawAtTime(currentTimeSec);
  }, [drawAtTime, currentTimeSec]);

  useEffect(() => {
    let mounted = true;
    void ensureStudioFontsLoaded()
      .then(() => {
        if (mounted) drawAtTime(currentTimeRef.current);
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

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      audioRef.current?.pause();
      exportControllerRef.current?.cancel();
      if (songUrlRef.current) URL.revokeObjectURL(songUrlRef.current);
    };
  }, []);

  const handleSongFile = async (file: File) => {
    try {
      setIsAnalyzing(true);
      stopPlayback();
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 20);
      });

      const decoded = await decodeAudioFile(file);
      if (songUrlRef.current) {
        URL.revokeObjectURL(songUrlRef.current);
      }
      const url = URL.createObjectURL(file);
      songUrlRef.current = url;

      setSongBuffer(decoded);
      setSongFileName(file.name);
      setSongUrl(url);
      setCurrentTimeSec(0);
      setExportDone(null);

      const mono = mixAudioBufferToMono(decoded);
      const bands = extractAudioBandsPerFrame(
        mono,
        decoded.sampleRate,
        LYRIC_RENDER_FPS,
        BAND_COUNT,
      );
      // Mid-Side + HPSS detector: feed both channels so wide-panned
      // accompaniment is cancelled and only centred vocals survive.
      const channels: Float32Array[] = [decoded.getChannelData(0)];
      if (decoded.numberOfChannels >= 2) {
        channels.push(decoded.getChannelData(1));
      }
      const probability = computeVocalProbabilityCurve(
        channels,
        decoded.sampleRate,
        LYRIC_RENDER_FPS,
      );
      const segments = findVocalSegments(
        bands,
        LYRIC_RENDER_FPS,
        BAND_COUNT,
        probability,
      );
      setPackedBands(bands);
      setVocalProb(probability);
      setVocalSegments(segments);

      if (lyricsText.trim()) {
        const parsed = parseLyricText(
          lyricsText,
          decoded.duration,
          segments,
          probability,
          LYRIC_RENDER_FPS,
        );
        setLines(parsed);
        tapIndexRef.current = 0;
        setTapIndex(0);
      }

      toast.success(
        'Song Loaded',
        `${file.name} · ${decoded.duration.toFixed(1)}s · ${segments.length} vocal regions detected.`,
      );
    } catch (err) {
      toast.error(
        'Audio Decode Failed',
        err instanceof Error ? err.message : 'Unable to read the audio file.',
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleFileInput = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void handleSongFile(file);
  };

  const handleDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void handleSongFile(file);
  };

  const handleTogglePlay = async () => {
    const audio = audioRef.current;
    if (!audio || !songBuffer || !songUrl) {
      toast.error(
        'Upload a song first',
        'Playback and tap-to-sync need an uploaded track.',
      );
      return;
    }

    if (isPlaying) {
      stopPlayback();
      return;
    }

    if (audio.currentTime >= songBuffer.duration - 0.05) {
      audio.currentTime = 0;
    }

    try {
      await audio.play();
      setIsPlaying(true);
      const tick = () => {
        const element = audioRef.current;
        if (!element) return;
        const time = element.currentTime;
        setCurrentTimeSec(time);
        drawAtTime(time);
        if (!element.paused && !element.ended) {
          rafRef.current = requestAnimationFrame(tick);
        }
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch (err) {
      toast.error(
        'Playback Failed',
        err instanceof Error ? err.message : 'Unable to play the song.',
      );
    }
  };

  const handleScrub = (event: ChangeEvent<HTMLInputElement>) => {
    seekTo(Number(event.target.value));
  };

  const handleParseLyrics = () => {
    if (!lyricsText.trim()) {
      toast.error('Paste lyrics first', 'Add LRC or plain lyrics to parse.');
      return;
    }

    const parsed = parseLyricText(
      lyricsText,
      songBuffer?.duration ?? 180,
      vocalSegments,
      vocalProb,
      LYRIC_RENDER_FPS,
    );
    if (parsed.length === 0) {
      toast.error(
        'No lyric lines found',
        'Remove section headers or paste at least one lyric line.',
      );
      return;
    }

    stopPlayback();
    setLines(parsed);
    setCurrentTimeSec(0);
    setExportDone(null);
    tapIndexRef.current = 0;
    setTapIndex(0);
    toast.success(
      'Lyrics Parsed',
      `${parsed.length} lines ready${songBuffer ? '' : ' (estimated timings — upload a song to refine)'}.`,
    );
  };

  const handleReAlignToVocals = () => {
    if (!songBuffer || !packedBands) {
      toast.error('Upload a song first', 'Vocal alignment needs a decoded track.');
      return;
    }
    if (!lyricsText.trim()) {
      toast.error('Paste lyrics first', 'Add LRC or plain lyrics to align.');
      return;
    }

    const segments = findVocalSegments(
      packedBands,
      LYRIC_RENDER_FPS,
      BAND_COUNT,
      vocalProb,
    );
    setVocalSegments(segments);
    if (segments.length === 0) {
      toast.error(
        'No Vocals Detected',
        'The track looks fully instrumental, so the timings were left unchanged.',
      );
      return;
    }

    const parsed = parseLyricText(
      lyricsText,
      songBuffer.duration,
      segments,
      vocalProb,
      LYRIC_RENDER_FPS,
    );
    if (parsed.length === 0) {
      toast.error(
        'No lyric lines found',
        'Remove section headers or paste at least one lyric line.',
      );
      return;
    }

    stopPlayback();
    setLines(parsed);
    setExportDone(null);
    tapIndexRef.current = 0;
    setTapIndex(0);
    seekTo(segments[0].startSec);
    toast.success(
      'Re-Aligned to Vocals',
      `${parsed.length} lines snapped to ${segments.length} vocal regions from ${formatTimecode(segments[0].startSec)}.`,
    );
  };

  const stampNextLine = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !songBuffer) {
      toast.error(
        'Upload a song first',
        'Tap-to-sync needs a decoded song for timing.',
      );
      return;
    }
    if (lines.length === 0) {
      toast.error('No lyrics loaded', 'Parse lyrics before tap-to-sync.');
      return;
    }
    if (tapIndexRef.current >= lines.length) {
      toast.info(
        'All lines stamped',
        'Fine-tune timestamps or copy the LRC when ready.',
      );
      return;
    }

    const index = tapIndexRef.current;
    const nextLines = lines.map((line, lineIndex) =>
      lineIndex === index
        ? { ...line, startSec: Math.max(0, audio.currentTime) }
        : line,
    );
    setLines(recomputeEndSecs(nextLines, songBuffer.duration));
    const nextIndex = index + 1;
    tapIndexRef.current = nextIndex;
    setTapIndex(nextIndex);
  }, [lines, songBuffer, toast]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'Space') return;
      const target = event.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target.isContentEditable
        ) {
          return;
        }
      }
      event.preventDefault();
      if (isPlaying) {
        stampNextLine();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPlaying, stampNextLine]);

  const handleStartChange = (id: number, value: number) => {
    if (!Number.isFinite(value)) return;
    const updated = lines.map((line) =>
      line.id === id ? { ...line, startSec: Math.max(0, value) } : line,
    );
    setLines(sortAndRenumber(updated, songDurationSec || 180));
  };

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(buildLyricalTowerPrompt());
      toast.success(
        'AI Formatter Prompt Copied',
        'Paste it into your LLM, then bring the formatted LRC back here.',
      );
    } catch {
      toast.error(
        'Clipboard Blocked',
        'Clipboard permissions are unavailable in this browser.',
      );
    }
  };

  const handleCopyLrc = async () => {
    if (lines.length === 0) return;
    try {
      const timedLines = applySyncOffset(
        lines,
        syncOffsetSec,
        songDurationSec || 180,
      );
      await navigator.clipboard.writeText(formatLyricsToLrc(timedLines));
      toast.success(
        'LRC Copied',
        `${lines.length} timestamped lyric lines${syncOffsetSec !== 0 ? ` (offset ${formatSignedSec(syncOffsetSec)})` : ''}.`,
      );
    } catch {
      toast.error(
        'Clipboard Blocked',
        'Clipboard permissions are unavailable in this browser.',
      );
    }
  };

  const handleExport = async () => {
    if (!project || !songBuffer || !packedBands) {
      toast.error(
        'Not ready to export',
        'Upload a song and apply at least one lyric line first.',
      );
      return;
    }
    if (!isWebCodecsSupported()) {
      toast.error(
        'WebCodecs Unavailable',
        'Use a modern Chrome/Edge browser with VideoEncoder & AudioEncoder support.',
      );
      return;
    }

    stopPlayback();
    const suggestedFileName = sanitizeSuggestedFilename(project.title);

    let fileHandle: Awaited<
      ReturnType<typeof acquireExportFileHandle>
    >['handle'] = null;
    try {
      const picked = await acquireExportFileHandle(suggestedFileName);
      if (picked.canceledByUser) return;
      fileHandle = picked.handle;
    } catch (err) {
      toast.error(
        'Save File Picker Error',
        err instanceof Error ? err.message : 'Unable to open the save dialog.',
      );
      return;
    }

    setIsExporting(true);
    setExportDone(null);
    setExportProgress({
      stage: 'initializing',
      renderedFrames: 0,
      totalFrames: Math.ceil(project.songDurationSec * LYRIC_RENDER_FPS),
      percent: 0,
      fps: 0,
      etaSec: null,
    });

    try {
      await ensureStudioFontsLoaded();
      const controller = await exportLyricMp4({
        project,
        songBuffer,
        packedBands,
        bandCount: BAND_COUNT,
        quality: '1080p',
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
        'Lyric Video Exported!',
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

  const nextLineNumber = Math.min(tapIndex + 1, lines.length);

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-sky-500/25 bg-gradient-to-br from-sky-500/10 via-zinc-900/60 to-fuchsia-500/10 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 rounded-full border border-sky-500/30 bg-sky-500/10 px-3 py-1 text-[11px] font-semibold text-sky-300">
              <Sparkles className="h-3.5 w-3.5" />
              100% Zero-API Kinetic Lyric Studio
            </div>
            <h2 className="text-lg font-semibold text-zinc-100">
              Lyrical Tower Studio
            </h2>
            <p className="text-xs text-zinc-400">
              Upload a song, paste LRC or plain lyrics, tap-sync with Space, and
              export a 1080p MP4 with kinetic typography and audio-reactive
              spectrum bars.
            </p>
          </div>
          <div className="inline-flex items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-950/70 px-3 py-2 text-xs text-zinc-300">
            <AudioLines className="h-4 w-4 text-sky-400" />
            30 FPS · 1080p · WebCodecs
          </div>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          <section className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
            <div className="flex items-center gap-2">
              <Music className="h-4 w-4 text-sky-400" />
              <h3 className="text-sm font-semibold text-zinc-100">
                1. Song Upload
              </h3>
            </div>

            <label
              onDragOver={(event) => {
                event.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors ${
                isDragging
                  ? 'border-sky-400 bg-sky-500/10'
                  : 'border-zinc-700 bg-zinc-950/60 hover:border-zinc-600'
              }`}
            >
              {isAnalyzing ? (
                <Loader2 className="h-6 w-6 animate-spin text-sky-400" />
              ) : (
                <Upload className="h-6 w-6 text-sky-400" />
              )}
              <span className="text-sm font-medium text-zinc-100">
                {isAnalyzing ? 'Decoding & analyzing spectrum…' : 'Drop your song here'}
              </span>
              <span className="text-[11px] text-zinc-500">
                {songFileName ?? '.mp3 · .wav · .m4a · .ogg'}
              </span>
              <input
                type="file"
                accept=".mp3,.wav,.m4a,.ogg,audio/*"
                className="hidden"
                onChange={handleFileInput}
              />
            </label>

            {songBuffer ? (
              <>
                <Waveform buffer={songBuffer} />
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
                  <span className="inline-flex items-center gap-1.5">
                    <FileAudio className="h-3.5 w-3.5 text-sky-400" />
                    {songFileName}
                  </span>
                  <span>
                    {songBuffer.duration.toFixed(1)}s ·{' '}
                    {songBuffer.sampleRate} Hz
                  </span>
                </div>
              </>
            ) : null}
          </section>

          <section className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
            <div className="flex items-center gap-2">
              <Wand2 className="h-4 w-4 text-sky-400" />
              <h3 className="text-sm font-semibold text-zinc-100">
                2. Lyrics & LRC
              </h3>
            </div>

            <textarea
              value={lyricsText}
              onChange={(event) => setLyricsText(event.target.value)}
              rows={7}
              spellCheck={false}
              placeholder={
                '[00:12.50] First line\n[00:16.00] दूसरी पंक्ति\n[00:20.00] دل کی بات'
              }
              className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-sky-500 focus:outline-none"
            />

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleParseLyrics}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-sky-400"
              >
                <Wand2 className="h-3.5 w-3.5" />
                Parse & Apply Lyrics
              </button>
              <button
                type="button"
                disabled={!packedBands || !lyricsText.trim()}
                onClick={handleReAlignToVocals}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/20 disabled:opacity-45"
              >
                <Mic className="h-3.5 w-3.5" />
                Re-Align to Vocals
              </button>
              <button
                type="button"
                onClick={() => void handleCopyPrompt()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
              >
                <Sparkles className="h-3.5 w-3.5 text-sky-400" />
                Copy AI Lyric Formatter Prompt
              </button>
              <button
                type="button"
                disabled={lines.length === 0}
                onClick={() => void handleCopyLrc()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-45"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy LRC
              </button>
            </div>

            <p className="text-[11px] text-zinc-500">
              {lines.length} lines loaded ·{' '}
              {vocalSummary
                ? `vocals ${formatTimecode(vocalSummary.firstVocalSec)}–${formatTimecode(vocalSummary.lastVocalSec)}, ${vocalSummary.breakCount} instrumental break${vocalSummary.breakCount === 1 ? '' : 's'}.`
                : 'timings follow the next line and the song duration until a song is analyzed.'}
            </p>
          </section>

          <section className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-sky-400" />
              <h3 className="text-sm font-semibold text-zinc-100">
                3. Space-Bar Tap-to-Sync
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!songUrl}
                onClick={() => void handleTogglePlay()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-100 hover:bg-zinc-700 disabled:opacity-45"
              >
                {isPlaying ? (
                  <Pause className="h-3.5 w-3.5" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                {isPlaying ? 'Pause' : 'Play Song'}
              </button>
              <button
                type="button"
                disabled={!songBuffer || lines.length === 0}
                onClick={stampNextLine}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-sky-400 disabled:opacity-45"
              >
                <Clock className="h-3.5 w-3.5" />
                Tap Line
              </button>
              <span className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono text-[11px] text-sky-300">
                {formatTimecode(currentTimeSec)} / {formatTimecode(songDurationSec)}
              </span>
            </div>

            <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-300">
                  <MoveHorizontal className="h-3.5 w-3.5 text-sky-400" />
                  Global Timing Offset
                </span>
                <span className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] text-sky-300">
                  {formatSignedSec(syncOffsetSec)}
                </span>
              </div>
              <input
                type="range"
                min={-MAX_SYNC_OFFSET_UI_SEC}
                max={MAX_SYNC_OFFSET_UI_SEC}
                step={0.05}
                value={syncOffsetSec}
                onChange={(event) =>
                  setSyncOffsetSec(clampSyncOffset(event.target.valueAsNumber))
                }
                disabled={lines.length === 0}
                aria-label="Global lyric timing offset in seconds"
                className="w-full accent-sky-500 disabled:opacity-40"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={lines.length === 0}
                  onClick={() =>
                    setSyncOffsetSec((value) =>
                      clampSyncOffset(value - SYNC_OFFSET_NUDGE_SEC),
                    )
                  }
                  className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 font-mono text-[11px] text-zinc-200 hover:bg-zinc-800 disabled:opacity-45"
                >
                  -0.1s
                </button>
                <button
                  type="button"
                  disabled={lines.length === 0}
                  onClick={() =>
                    setSyncOffsetSec((value) =>
                      clampSyncOffset(value + SYNC_OFFSET_NUDGE_SEC),
                    )
                  }
                  className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 font-mono text-[11px] text-zinc-200 hover:bg-zinc-800 disabled:opacity-45"
                >
                  +0.1s
                </button>
                <button
                  type="button"
                  disabled={lines.length === 0 || syncOffsetSec === 0}
                  onClick={() => setSyncOffsetSec(0)}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800 disabled:opacity-45"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset
                </button>
                <span className="text-[10px] text-zinc-500">
                  Positive shifts lyrics later · applies to preview and MP4
                  export.
                </span>
              </div>
            </div>

            <p className="text-[11px] text-zinc-500">
              Play the song, then press Space (or Tap Line) as each lyric line
              begins.{' '}
              {lines.length > 0
                ? tapIndex < lines.length
                  ? `Next: line ${nextLineNumber} of ${lines.length}.`
                  : 'All lines stamped.'
                : 'Parse lyrics to enable tap-to-sync.'}
            </p>

            {lines.length > 0 ? (
              <div className="max-h-[260px] space-y-1.5 overflow-y-auto pr-1">
                {lines.map((line, index) => (
                  <div
                    key={`${line.id}-${index}`}
                    className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950/70 px-2 py-1.5"
                  >
                    <span className="w-6 shrink-0 text-right text-[10px] text-zinc-500">
                      {index + 1}
                    </span>
                    <input
                      type="number"
                      min={0}
                      step={0.01}
                      value={Number(line.startSec.toFixed(2))}
                      onChange={(event) =>
                        handleStartChange(
                          line.id,
                          event.target.valueAsNumber,
                        )
                      }
                      aria-label={`Start time for lyric line ${index + 1}`}
                      className="w-20 shrink-0 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-1 font-mono text-[11px] text-sky-200 focus:border-sky-500 focus:outline-none"
                    />
                    <span
                      dir="auto"
                      className="truncate text-xs text-zinc-300"
                    >
                      {line.text}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
          </section>

          <section className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
            <div className="flex items-center gap-2">
              <AudioLines className="h-4 w-4 text-sky-400" />
              <h3 className="text-sm font-semibold text-zinc-100">
                4. Style & Frame
              </h3>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="lyric-title"
                  className="mb-1 block text-xs font-medium text-zinc-300"
                >
                  Title
                </label>
                <input
                  id="lyric-title"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="lyric-artist"
                  className="mb-1 block text-xs font-medium text-zinc-300"
                >
                  Artist (optional)
                </label>
                <input
                  id="lyric-artist"
                  value={artist}
                  onChange={(event) => setArtist(event.target.value)}
                  placeholder="Artist name"
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-sky-500 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="lyric-aspect"
                  className="mb-1 block text-xs font-medium text-zinc-300"
                >
                  Aspect Ratio
                </label>
                <select
                  id="lyric-aspect"
                  value={aspectRatio}
                  onChange={(event) =>
                    setAspectRatio(event.target.value as AspectRatio)
                  }
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
                >
                  {ASPECT_RATIOS.map((ratio) => (
                    <option key={ratio} value={ratio}>
                      {ratio}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="lyric-theme"
                  className="mb-1 block text-xs font-medium text-zinc-300"
                >
                  Theme
                </label>
                <select
                  id="lyric-theme"
                  value={theme}
                  onChange={(event) =>
                    setTheme(event.target.value as LyricTheme)
                  }
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
                >
                  {LYRIC_THEMES.map((value) => (
                    <option key={value} value={value}>
                      {THEME_LABELS[value]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>
        </div>

        <div className="space-y-6 lg:col-span-5">
          <section className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 lg:sticky lg:top-24">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">
                  Live Kinetic Preview
                </h3>
                <p className="text-[11px] text-zinc-500">
                  {previewDims.width}×{previewDims.height} · {aspectRatio} ·{' '}
                  {THEME_LABELS[theme]}
                </p>
              </div>
              <span className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono text-[11px] text-sky-300">
                {formatTimecode(currentTimeSec)}
              </span>
            </div>

            <div className="relative flex items-center justify-center overflow-hidden rounded-xl border border-zinc-800 bg-black">
              <canvas
                ref={canvasRef}
                className="h-auto max-h-[520px] w-auto max-w-full"
              />
              {!project ? (
                <div className="absolute inset-0 flex items-center justify-center bg-zinc-950/80 p-6 text-center text-xs text-zinc-400">
                  Upload a song and apply lyrics to see the kinetic lyric tower.
                </div>
              ) : null}
            </div>

            {songBuffer ? (
              <div className="space-y-1">
                <VocalTimeline
                  buffer={songBuffer}
                  packedBands={packedBands}
                  vocalProb={vocalProb}
                  vocalSegments={vocalSegments}
                  lines={lines}
                  durationSec={songDurationSec}
                  currentTimeSec={currentTimeSec}
                  syncOffsetSec={syncOffsetSec}
                  onSeek={seekTo}
                />
                <p className="text-[10px] text-zinc-500">
                  Click to seek · blue bands are detected vocals, grey is
                  instrumental, ticks mark lyric starts.
                </p>
              </div>
            ) : null}

            <div className="space-y-1">
              <input
                type="range"
                min={0}
                max={Math.max(0.1, songDurationSec)}
                step={0.01}
                value={Math.min(currentTimeSec, Math.max(0.1, songDurationSec))}
                onChange={handleScrub}
                disabled={!songBuffer}
                aria-label="Preview time"
                className="w-full accent-sky-500 disabled:opacity-40"
              />
              <div className="flex justify-between text-[11px] text-zinc-500">
                <span>{formatTimecode(currentTimeSec)}</span>
                <span>{formatTimecode(songDurationSec)}</span>
              </div>
            </div>

            <button
              type="button"
              disabled={!project || !packedBands || isExporting}
              onClick={() => void handleExport()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-sky-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-sky-400 disabled:opacity-45"
            >
              {isExporting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              {isExporting ? 'Exporting…' : 'Export 1080p MP4'}
            </button>

            {isExporting && exportProgress ? (
              <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
                <div className="flex items-center justify-between text-[11px] text-zinc-300">
                  <span>{EXPORT_STAGE_LABELS[exportProgress.stage]}</span>
                  <span>{exportProgress.percent}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className="h-2 rounded-full bg-sky-500 transition-[width]"
                    style={{ width: `${exportProgress.percent}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] text-zinc-500">
                  <span>
                    {exportProgress.renderedFrames}/{exportProgress.totalFrames}{' '}
                    frames
                  </span>
                  <span>
                    {exportProgress.fps} fps
                    {exportProgress.etaSec != null
                      ? ` · ETA ${exportProgress.etaSec}s`
                      : ''}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => exportControllerRef.current?.cancel()}
                  className="w-full rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] font-medium text-rose-300 hover:bg-rose-500/20"
                >
                  Cancel Export
                </button>
              </div>
            ) : null}

            {exportDone?.status === 'complete' ? (
              <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-300">
                Saved {exportDone.fileName} in{' '}
                {((exportDone.elapsedMs ?? 0) / 1000).toFixed(1)}s
              </p>
            ) : null}
          </section>
        </div>
      </div>

      <audio
        ref={audioRef}
        src={songUrl ?? undefined}
        preload="auto"
        className="hidden"
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          setIsPlaying(false);
          if (rafRef.current !== null) {
            cancelAnimationFrame(rafRef.current);
            rafRef.current = null;
          }
        }}
      />
    </div>
  );
}
