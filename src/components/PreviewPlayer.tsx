import { useEffect, useMemo, useState, type RefObject } from 'react';
import {
  Eye,
  EyeOff,
  Keyboard,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import type { AspectRatio } from '../types/script';
import type { SyncedScene } from '../types/timeline';

interface PreviewPlayerProps {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  width: number;
  height: number;
  aspectRatio: AspectRatio;
  currentTimeSec: number;
  totalDurationSec: number;
  isPlaying: boolean;
  scenes: SyncedScene[];
  audioLabel: string;
  onTogglePlay: () => void;
  onScrub: (timeSec: number) => void;
}

function formatTimecode(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(2).padStart(5, '0')}`;
}

export function PreviewPlayer({
  canvasRef,
  width,
  height,
  aspectRatio,
  currentTimeSec,
  totalDurationSec,
  isPlaying,
  scenes,
  audioLabel,
  onTogglePlay,
  onScrub,
}: PreviewPlayerProps) {
  const [showSafeZones, setShowSafeZones] = useState(false);

  const activeSceneId = useMemo(() => {
    if (scenes.length === 0) return null;
    for (let i = 0; i < scenes.length; i += 1) {
      if (currentTimeSec < scenes[i].endSec || i === scenes.length - 1) {
        return scenes[i].id;
      }
    }
    return scenes[scenes.length - 1]?.id ?? null;
  }, [currentTimeSec, scenes]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (event.code === 'Space') {
        event.preventDefault();
        onTogglePlay();
        return;
      }

      if (event.key === 'ArrowRight') {
        event.preventDefault();
        const next = scenes.find((scene) => scene.startSec > currentTimeSec + 0.05);
        onScrub(next ? next.startSec : totalDurationSec);
        return;
      }

      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        const previous = [...scenes]
          .reverse()
          .find((scene) => scene.startSec < currentTimeSec - 0.25);
        onScrub(previous ? previous.startSec : 0);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentTimeSec, onScrub, onTogglePlay, scenes, totalDurationSec]);

  const timelineTotal = Math.max(0.001, totalDurationSec);

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-zinc-100">
            Real-Time Canvas Preview
          </h2>
          <p className="text-xs text-zinc-400">
            {aspectRatio} · {width}×{height} · {audioLabel}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSafeZones((prev) => !prev)}
            aria-pressed={showSafeZones}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
              showSafeZones
                ? 'border-sky-500/60 bg-sky-500/15 text-sky-200'
                : 'border-zinc-700 bg-zinc-950 text-zinc-300 hover:bg-zinc-800'
            }`}
          >
            {showSafeZones ? (
              <Eye className="h-3.5 w-3.5" />
            ) : (
              <EyeOff className="h-3.5 w-3.5" />
            )}
            Social Safe Zones
          </button>
          <span className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 text-[11px] font-mono text-amber-300">
            {formatTimecode(currentTimeSec)} / {formatTimecode(totalDurationSec)}
          </span>
        </div>
      </div>

      <div className="flex items-center justify-center rounded-xl border border-zinc-800 bg-black p-3">
        <div className="relative inline-flex max-h-[480px] max-w-full">
          <canvas
            ref={canvasRef}
            width={width}
            height={height}
            className="w-auto h-auto max-h-[480px] max-w-full rounded-lg border border-zinc-800/80 shadow-2xl"
          />

          {showSafeZones ? (
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 overflow-hidden rounded-lg"
            >
              <div className="absolute right-[3%] top-[42%] bottom-[16%] w-[18%] rounded-lg border border-dashed border-sky-400/70 bg-sky-400/5">
                <div className="flex h-full flex-col items-center justify-center gap-2">
                  <span className="text-[8px] font-semibold uppercase tracking-wider text-sky-300/80">
                    Actions
                  </span>
                  {[0, 1, 2].map((dot) => (
                    <span
                      key={dot}
                      className="h-2.5 w-2.5 rounded-full border border-sky-300/70 bg-sky-400/20"
                    />
                  ))}
                </div>
              </div>

              <div className="absolute inset-x-0 bottom-0 h-[15%] border-t border-dashed border-rose-400/70 bg-rose-400/5">
                <span className="absolute left-2 top-1 text-[8px] font-semibold uppercase tracking-wider text-rose-300/80">
                  Description / Platform UI
                </span>
              </div>

              <div className="absolute left-[3%] top-[2%] h-[7%] w-[34%] rounded border border-dashed border-zinc-300/40 bg-zinc-100/5">
                <span className="absolute left-1.5 top-0.5 text-[8px] font-semibold uppercase tracking-wider text-zinc-300/70">
                  Top UI
                </span>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {/* Proportional scene timeline scrubber */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px] text-zinc-400">
          <span>Scene Timeline</span>
          <span className="inline-flex items-center gap-1 text-zinc-500">
            <Keyboard className="h-3 w-3" />
            Space play · ←/→ step scene
          </span>
        </div>
        <div className="flex h-8 w-full overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950">
          {scenes.map((scene) => {
            const sceneDuration = Math.max(0, scene.endSec - scene.startSec);
            const widthPct = (sceneDuration / timelineTotal) * 100;
            const isActive = activeSceneId === scene.id;
            return (
              <button
                key={scene.id}
                type="button"
                onClick={() => onScrub(scene.startSec)}
                title={`Scene ${scene.id} · ${formatTimecode(scene.startSec)} – ${formatTimecode(scene.endSec)}`}
                style={{ width: `${Math.max(widthPct, 0.5)}%` }}
                className={`relative flex items-center justify-center border-r border-zinc-950/80 text-[10px] font-semibold transition-colors last:border-r-0 ${
                  isActive
                    ? 'bg-amber-500 text-zinc-950'
                    : 'bg-zinc-800/80 text-zinc-400 hover:bg-zinc-700'
                }`}
              >
                {widthPct >= 7 ? `Scene ${scene.id}` : ''}
              </button>
            );
          })}
        </div>
      </div>

      <input
        type="range"
        aria-label="Preview timeline scrubber"
        min={0}
        max={totalDurationSec || 1}
        step={0.02}
        value={currentTimeSec}
        onChange={(event) => onScrub(Number(event.target.value))}
        className="w-full accent-amber-500"
      />

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onTogglePlay}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition-colors hover:bg-amber-400"
          >
            {isPlaying ? (
              <>
                <Pause className="h-3.5 w-3.5" />
                Pause
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" />
                Play Preview
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => onScrub(0)}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-200 hover:bg-zinc-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
        </div>

        <span className="text-[11px] text-zinc-400">{audioLabel}</span>
      </div>
    </section>
  );
}
