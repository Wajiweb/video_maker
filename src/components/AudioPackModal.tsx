import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import {
  Music,
  Play,
  RotateCcw,
  Square,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {
  clearCustomAudioSlot,
  getAudioPackStatus,
  previewAudioSlot,
  saveCustomAudioSlot,
  type AudioPackSlotId,
  type AudioPackSlotStatus,
  type AudioPreviewController,
  type AudioSlotSource,
} from '../audio/audioPack';
import { useToast } from './ToastProvider';

interface AudioPackModalProps {
  open: boolean;
  onClose: () => void;
  onPackUpdated?: (customCount: number) => void;
}

const SOURCE_BADGE: Record<
  AudioSlotSource,
  { label: string; className: string }
> = {
  custom_upload: {
    label: 'Custom MP3',
    className: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  },
  public_mp3: {
    label: 'Public MP3',
    className: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300',
  },
  synth: {
    label: 'Built-in Synth',
    className: 'border-zinc-700 bg-zinc-800/80 text-zinc-300',
  },
};

export function AudioPackModal({
  open,
  onClose,
  onPackUpdated,
}: AudioPackModalProps) {
  const toast = useToast();
  const [slots, setSlots] = useState<AudioPackSlotStatus[]>([]);
  const [loading, setLoading] = useState(false);
  const [busySlot, setBusySlot] = useState<AudioPackSlotId | null>(null);
  const [playingSlot, setPlayingSlot] = useState<AudioPackSlotId | null>(null);

  const previewRef = useRef<AudioPreviewController | null>(null);

  const stopActivePreview = useCallback(() => {
    if (previewRef.current) {
      previewRef.current.stop();
      previewRef.current = null;
    }
    setPlayingSlot(null);
  }, []);

  const refreshStatus = useCallback(
    async (notifyParent = false) => {
      setLoading(true);
      try {
        const next = await getAudioPackStatus();
        setSlots(next);
        if (notifyParent) {
          const customCount = next.filter(
            (s) => s.source === 'custom_upload',
          ).length;
          onPackUpdated?.(customCount);
        }
      } catch (err) {
        toast.error(
          'Sound Pack status error',
          err instanceof Error
            ? err.message
            : 'Unable to inspect IndexedDB or /audio assets.',
        );
      } finally {
        setLoading(false);
      }
    },
    [onPackUpdated, toast],
  );

  useEffect(() => {
    if (open) {
      void refreshStatus(false);
    } else {
      stopActivePreview();
    }
  }, [open, refreshStatus, stopActivePreview]);

  useEffect(() => {
    return () => {
      stopActivePreview();
    };
  }, [stopActivePreview]);

  if (!open) {
    return null;
  }

  const handleTogglePreview = async (slot: AudioPackSlotId) => {
    if (playingSlot === slot) {
      stopActivePreview();
      return;
    }

    stopActivePreview();
    try {
      setPlayingSlot(slot);
      const controller = await previewAudioSlot(slot, {
        onEnded: () => {
          previewRef.current = null;
          setPlayingSlot((curr) => (curr === slot ? null : curr));
        },
      });
      previewRef.current = controller;
    } catch (err) {
      stopActivePreview();
      toast.error(
        'Audio Preview Failed',
        err instanceof Error ? err.message : 'Unable to preview audio slot.',
      );
    }
  };

  const handleFileUpload = async (
    slot: AudioPackSlotId,
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    stopActivePreview();
    setBusySlot(slot);
    try {
      await saveCustomAudioSlot(slot, file);
      await refreshStatus(true);
      toast.success(
        'Custom Audio Saved',
        `"${file.name}" saved locally to ${slot} (IndexedDB).`,
      );
    } catch (err) {
      toast.error(
        'Audio Upload Rejected',
        err instanceof Error
          ? err.message
          : 'Failed to decode or save uploaded audio file.',
      );
    } finally {
      setBusySlot(null);
    }
  };

  const handleResetSlot = async (slot: AudioPackSlotId) => {
    stopActivePreview();
    setBusySlot(slot);
    try {
      await clearCustomAudioSlot(slot);
      await refreshStatus(true);
      toast.info(
        'Slot Reset to Default',
        `${slot} now resolves via /audio/${slot}.mp3 or Built-in Synth.`,
      );
    } catch (err) {
      toast.error(
        'Reset Failed',
        err instanceof Error ? err.message : 'Unable to clear custom audio slot.',
      );
    } finally {
      setBusySlot(null);
    }
  };

  const bgmSlots = slots.filter((s) => s.kind === 'bgm');
  const sfxSlots = slots.filter((s) => s.kind === 'sfx');

  const renderSlotRow = (item: AudioPackSlotStatus) => {
    const badge = SOURCE_BADGE[item.source];
    const isBusy = busySlot === item.slot;
    const isPlaying = playingSlot === item.slot;

    return (
      <div
        key={item.slot}
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/75 px-3.5 py-2.5"
      >
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-zinc-100">
              {item.label}
            </span>
            <span
              className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-semibold ${badge.className}`}
            >
              {badge.label}
            </span>
          </div>
          <p className="truncate font-mono text-[11px] text-zinc-400">
            {item.source === 'custom_upload' && item.customFileName
              ? `${item.filename} ← ${item.customFileName}`
              : `/audio/${item.filename}`}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => handleTogglePreview(item.slot)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
              isPlaying
                ? 'border-amber-500/50 bg-amber-500/20 text-amber-200'
                : 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800'
            }`}
            title={
              item.kind === 'bgm'
                ? 'Play 3-second BGM snippet'
                : 'Play full SFX clip'
            }
          >
            {isPlaying ? (
              <>
                <Square className="h-3 w-3" />
                <span>Stop</span>
              </>
            ) : (
              <>
                <Play className="h-3 w-3" />
                <span>Play</span>
              </>
            )}
          </button>

          <label
            className={`inline-flex cursor-pointer items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800 transition-colors ${
              isBusy ? 'opacity-50 pointer-events-none' : ''
            }`}
          >
            <Upload className="h-3 w-3 text-emerald-400" />
            <span>{isBusy ? 'Saving...' : 'Upload MP3'}</span>
            <input
              type="file"
              accept=".mp3,.wav,.m4a,.ogg,audio/*"
              disabled={isBusy}
              onChange={(ev) => handleFileUpload(item.slot, ev)}
              className="hidden"
            />
          </label>

          <button
            type="button"
            disabled={isBusy || item.source !== 'custom_upload'}
            onClick={() => handleResetSlot(item.slot)}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900/70 px-2.5 py-1.5 text-[11px] text-zinc-300 hover:bg-zinc-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            title="Clear custom browser upload and revert to Public MP3 or Built-in Synth"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Reset to Default</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="audio-pack-modal-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
              <Volume2 className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="audio-pack-modal-title"
                className="text-sm font-semibold text-zinc-100"
              >
                Sound Pack Manager (BGM &amp; SFX)
              </h2>
              <p className="text-[11px] text-zinc-400">
                Priority: Browser Upload (IndexedDB) →{' '}
                <code className="text-zinc-300">public/audio/*.mp3</code> → Built-in Synth
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              stopActivePreview();
              onClose();
            }}
            aria-label="Close Sound Pack Manager"
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-4">
          {loading && slots.length === 0 ? (
            <p className="text-xs text-zinc-400">Checking audio slots...</p>
          ) : (
            <>
              <div className="space-y-2">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  <Music className="h-3.5 w-3.5 text-amber-400" />
                  Background Music (3-Second Preview)
                </h3>
                <div className="space-y-2">{bgmSlots.map(renderSlotRow)}</div>
              </div>

              <div className="space-y-2">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  <Volume2 className="h-3.5 w-3.5 text-cyan-400" />
                  Sound Effects
                </h3>
                <div className="space-y-2">{sfxSlots.map(renderSlotRow)}</div>
              </div>
            </>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-zinc-800 px-6 py-3 text-[11px] text-zinc-400">
          <span>
            Stored locally in IndexedDB (<code className="text-zinc-300">zedking_audio_pack_v1</code>). Works offline on Cloudflare Pages.
          </span>
          <button
            type="button"
            onClick={() => {
              stopActivePreview();
              onClose();
            }}
            className="rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-100 hover:bg-zinc-700"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
