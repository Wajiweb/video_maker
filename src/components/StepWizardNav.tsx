import {
  AudioWaveform,
  Check,
  Clapperboard,
  Layers,
  Lightbulb,
  Lock,
} from 'lucide-react';

export type WizardStep = 1 | 2 | 3 | 4;

interface StepWizardNavProps {
  activeStep: WizardStep;
  hasScript: boolean;
  hasSync: boolean;
  exportComplete: boolean;
  onSelect: (step: WizardStep) => void;
}

const WIZARD_STEPS: Array<{
  id: WizardStep;
  title: string;
  shortTitle: string;
  Icon: typeof Lightbulb;
}> = [
  { id: 1, title: 'Idea & Setup', shortTitle: 'Ideas', Icon: Lightbulb },
  { id: 2, title: 'Script & Scenes', shortTitle: 'Script', Icon: Layers },
  {
    id: 3,
    title: 'Voice & Audio Sync',
    shortTitle: 'Audio',
    Icon: AudioWaveform,
  },
  {
    id: 4,
    title: 'Captions, Preview & Export',
    shortTitle: 'Export',
    Icon: Clapperboard,
  },
];

export function StepWizardNav({
  activeStep,
  hasScript,
  hasSync,
  exportComplete,
  onSelect,
}: StepWizardNavProps) {
  const isComplete = (step: WizardStep): boolean => {
    if (step === 1) return true;
    if (step === 2) return hasScript;
    if (step === 3) return hasSync;
    return exportComplete;
  };

  const isLocked = (step: WizardStep): boolean => {
    if (step <= 2) return false;
    if (step === 3) return !hasScript;
    return !hasSync;
  };

  return (
    <nav
      aria-label="Studio workflow steps"
      className="w-full overflow-x-auto border-t border-zinc-800/70 bg-zinc-950/80"
    >
      <ol className="mx-auto flex max-w-7xl items-center gap-1.5 px-3 py-2 sm:px-6">
        {WIZARD_STEPS.map(({ id, title, shortTitle, Icon }, index) => {
          const active = activeStep === id;
          const complete = isComplete(id);
          const locked = isLocked(id);
          return (
            <li key={id} className="flex min-w-0 flex-1 items-center gap-1.5">
              <button
                type="button"
                onClick={() => onSelect(id)}
                aria-current={active ? 'step' : undefined}
                title={
                  locked
                    ? `${title} — complete earlier steps first`
                    : `Go to ${title}`
                }
                className={`group flex min-w-0 flex-1 items-center gap-2 rounded-xl border px-2 py-1.5 text-left transition-colors sm:px-3 ${
                  active
                    ? 'border-amber-500 bg-amber-500/15'
                    : locked
                      ? 'border-zinc-800 bg-zinc-900/40'
                      : 'border-zinc-800 bg-zinc-900/70 hover:bg-zinc-800/80'
                }`}
              >
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                    complete
                      ? 'bg-emerald-500 text-zinc-950'
                      : active
                        ? 'bg-amber-500 text-zinc-950'
                        : locked
                          ? 'bg-zinc-800 text-zinc-500'
                          : 'bg-zinc-700 text-zinc-100'
                  }`}
                >
                  {complete ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : locked ? (
                    <Lock className="h-3 w-3" />
                  ) : (
                    id
                  )}
                </span>
                <span className="min-w-0">
                  <span
                    className={`block truncate text-[11px] font-semibold sm:text-xs ${
                      active
                        ? 'text-amber-100'
                        : locked
                          ? 'text-zinc-500'
                          : 'text-zinc-200'
                    }`}
                  >
                    <span className="hidden md:inline">
                      Step {id}: {title}
                    </span>
                    <span className="md:hidden">{shortTitle}</span>
                  </span>
                  <span className="hidden items-center gap-1 text-[10px] text-zinc-500 lg:flex">
                    {complete ? (
                      <span className="text-emerald-400">Complete</span>
                    ) : locked ? (
                      <span>Locked</span>
                    ) : active ? (
                      <span className="text-amber-300">In progress</span>
                    ) : (
                      <span className="inline-flex items-center gap-1">
                        <Icon className="h-2.5 w-2.5" /> Ready
                      </span>
                    )}
                  </span>
                </span>
              </button>
              {index < WIZARD_STEPS.length - 1 ? (
                <span
                  aria-hidden
                  className={`h-px w-3 shrink-0 sm:w-5 ${
                    complete ? 'bg-emerald-500/60' : 'bg-zinc-800'
                  }`}
                />
              ) : null}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
