import type { ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Check, Clock, Download, Loader2 } from 'lucide-react';

interface StepActionBarProps {
  onBack?: () => void;
  backLabel?: string;
  onNext?: () => void;
  nextLabel?: string;
  nextDisabled?: boolean;
  nextIcon?: ReactNode;
  autoSavedAt?: string | null;
  hint?: string;
  /** Renders an export CTA (Step 4) instead of a Next Step CTA. */
  exportMode?: boolean;
  onExport?: () => void;
  exportLabel?: string;
  exportDisabled?: boolean;
  isExporting?: boolean;
  hidePrimary?: boolean;
}

function formatSavedAt(iso: string | null | undefined): string {
  if (!iso) return 'Not saved yet';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Auto-saved';
  return `Auto-saved ${date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })}`;
}

/**
 * Consistent sticky footer rendered inside every wizard step so there is
 * always an explicit, high-contrast "Next Step" path forward.
 */
export function StepActionBar({
  onBack,
  backLabel = 'Back',
  onNext,
  nextLabel = 'Next Step',
  nextDisabled = false,
  nextIcon,
  autoSavedAt,
  hint,
  exportMode = false,
  onExport,
  exportLabel = 'Export 1080p MP4',
  exportDisabled = false,
  isExporting = false,
  hidePrimary = false,
}: StepActionBarProps) {
  return (
    <div className="sticky bottom-0 z-20 -mx-4 mt-6 border-t border-zinc-800/90 bg-zinc-950/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-800"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {backLabel}
            </button>
          ) : null}

          <span className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/60 px-2.5 py-1 text-[11px] text-zinc-400">
            <Clock className="h-3 w-3 text-emerald-400" />
            {formatSavedAt(autoSavedAt)}
          </span>

          {hint ? (
            <span className="hidden text-[11px] text-zinc-500 md:inline">
              {hint}
            </span>
          ) : null}
        </div>

        {hidePrimary ? null : exportMode ? (
          <button
            type="button"
            onClick={onExport}
            disabled={exportDisabled || isExporting}
            className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-bold text-zinc-950 shadow-lg shadow-amber-500/20 transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isExporting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Exporting…
              </>
            ) : (
              <>
                <Download className="h-4 w-4" />
                {exportLabel}
              </>
            )}
          </button>
        ) : (
          <button
            type="button"
            onClick={onNext}
            disabled={nextDisabled}
            className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-bold text-zinc-950 shadow-lg shadow-amber-500/20 transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {nextIcon ?? null}
            {nextLabel}
            <ArrowRight className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}

/** Small helper badge for a synced/ready status pill. */
export function StatusPill({
  state,
  label,
}: {
  state: 'ready' | 'pending';
  label: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
        state === 'ready'
          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
          : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
      }`}
    >
      {state === 'ready' ? (
        <Check className="h-3 w-3" />
      ) : (
        <Clock className="h-3 w-3" />
      )}
      {label}
    </span>
  );
}
