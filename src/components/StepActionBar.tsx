import type { ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Check, Clock, Download, Loader2 } from 'lucide-react';

interface StepActionBarProps {
  onBack?: () => void;
  backLabel?: string;
  onNext?: () => void;
  nextLabel?: string;
  nextDisabled?: boolean;
  /** Shown next to a disabled Next button so the user knows what is missing. */
  nextDisabledReason?: string;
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
  nextDisabledReason,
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
    <div className="sticky bottom-0 z-20 -mx-4 mt-6 border-t border-rule bg-paper px-4 py-3 sm:-mx-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rule bg-paper-2 px-3.5 py-2 text-xs font-medium text-ink-2 transition-colors hover:bg-rule"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {backLabel}
            </button>
          ) : null}

          <span className="inline-flex items-center gap-1.5 rounded-lg border border-rule bg-paper-2/60 px-2.5 py-1 text-[11px] text-ink-3">
            <Clock className="h-3 w-3 text-emerald-400" />
            {formatSavedAt(autoSavedAt)}
          </span>

          {hint ? (
            <span className="hidden text-[11px] text-ink-3 md:inline">
              {hint}
            </span>
          ) : null}
        </div>

        {hidePrimary ? null : exportMode ? (
          <button
            type="button"
            onClick={onExport}
            disabled={exportDisabled || isExporting}
            className="inline-flex items-center gap-2 rounded-sm border border-accent bg-accent px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-accent-ink disabled:cursor-not-allowed disabled:opacity-50"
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
          <div className="flex flex-wrap items-center gap-3">
            {nextDisabled && nextDisabledReason ? (
              <span className="text-[11px] text-ink-3">{nextDisabledReason}</span>
            ) : null}
            <button
              type="button"
              onClick={onNext}
              disabled={nextDisabled}
              title={nextDisabled ? nextDisabledReason : undefined}
              className="inline-flex items-center gap-2 rounded-sm border border-accent bg-accent px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-accent-ink disabled:cursor-not-allowed disabled:opacity-50"
            >
              {nextIcon ?? null}
              {nextLabel}
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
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
          : 'border-accent/40 bg-accent/10 text-accent-ink'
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
