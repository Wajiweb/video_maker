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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from './shadcn/dialog';
import { Button } from './ui';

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
    className: 'border-ok/40 bg-ok/15 text-ok',
  },
  public_mp3: {
    label: 'Public MP3',
    className: 'border-info/40 bg-info/15 text-info',
  },
  synth: {
    label: 'Built-in Synth',
    className: 'border-line bg-surface-5 text-fg-2',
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
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 px-3.5 py-2.5"
      >
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-fg">
              {item.label}
            </span>
            <span
              className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-semibold ${badge.className}`}
            >
              {badge.label}
            </span>
          </div>
          <p className="truncate font-mono text-[11px] text-fg-3">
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
                ? 'border-brand/50 bg-brand-soft text-brand'
                : 'border-line bg-surface-2 text-fg-2 hover:bg-surface-5'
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
            className={`inline-flex cursor-pointer items-center gap-1 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-[11px] font-medium text-fg-2 hover:bg-surface-5 transition-colors ${
              isBusy ? 'opacity-50 pointer-events-none' : ''
            }`}
          >
            <Upload className="h-3 w-3 text-ok" />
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
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-[11px] text-fg-2 hover:bg-surface-5 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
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
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          stopActivePreview();
          onClose();
        }
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[90vh] w-full max-w-2xl flex-col gap-0 overflow-hidden border-line bg-surface-2 p-0 shadow-raised sm:max-w-2xl"
      >
        <div className="flex items-center justify-between border-b border-line px-4 sm:px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-ok/15 text-ok">
              <Volume2 className="h-4 w-4" />
            </div>
            <div>
              <DialogTitle className="text-sm font-semibold text-fg">
                Sound Pack Manager (BGM &amp; SFX)
              </DialogTitle>
              <DialogDescription className="text-[11px] text-fg-3">
                Priority: Browser Upload (IndexedDB) →{' '}
                <code className="text-fg-2">public/audio/*.mp3</code> → Built-in Synth
              </DialogDescription>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              stopActivePreview();
              onClose();
            }}
            aria-label="Close Sound Pack Manager"
            className="press rounded-lg p-1.5 text-fg-3 hover:bg-surface-5 hover:text-fg-2"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-4 sm:px-6 py-4">
          {loading && slots.length === 0 ? (
            <p className="text-xs text-fg-3">Checking audio slots...</p>
          ) : (
            <>
              <div className="space-y-2">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-fg-3">
                  <Music className="h-3.5 w-3.5 text-brand" />
                  Background Music (3-Second Preview)
                </h3>
                <div className="space-y-2">{bgmSlots.map(renderSlotRow)}</div>
              </div>

              <div className="space-y-2">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-fg-3">
                  <Volume2 className="h-3.5 w-3.5 text-info" />
                  Sound Effects
                </h3>
                <div className="space-y-2">{sfxSlots.map(renderSlotRow)}</div>
              </div>
            </>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-line px-4 sm:px-6 py-3 text-[11px] text-fg-3">
          <span>
            Stored locally in this browser (IndexedDB). Works offline on Cloudflare Pages.
          </span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              stopActivePreview();
              onClose();
            }}
          >
            Done
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
