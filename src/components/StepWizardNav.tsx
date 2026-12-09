export type WizardStep = 1 | 2 | 3 | 4 | 5 | 6;

interface StepWizardNavProps {
  activeStep: WizardStep;
  hasScript: boolean;
  hasSync: boolean;
  hasVoice: boolean;
  exportComplete: boolean;
  onSelect: (step: WizardStep) => void;
}

const WIZARD_STEPS: Array<{
  id: WizardStep;
  title: string;
  shortTitle: string;
}> = [
  { id: 1, title: 'Understand the prompt', shortTitle: 'Prompt' },
  { id: 2, title: 'Copy the prompt', shortTitle: 'Copy' },
  { id: 3, title: 'Script', shortTitle: 'Script' },
  { id: 4, title: 'Voice', shortTitle: 'Voice' },
  { id: 5, title: 'Look & sound', shortTitle: 'Look' },
  { id: 6, title: 'Download', shortTitle: 'Download' },
];

export function StepWizardNav({
  activeStep,
  hasScript,
  hasSync,
  hasVoice,
  exportComplete,
  onSelect,
}: StepWizardNavProps) {
  const isComplete = (step: WizardStep): boolean => {
    switch (step) {
      case 1:
        return activeStep > 1;
      case 2:
        return activeStep > 2;
      case 3:
        return hasScript;
      case 4:
        return hasSync && hasVoice;
      case 5:
        return activeStep === 6;
      case 6:
        return exportComplete;
    }
  };

  const lockReason = (step: WizardStep): string | null => {
    if (step === 4 && !hasScript) {
      return 'Add a script in Step 3 first.';
    }
    if (step === 5 || step === 6) {
      if (!hasSync) {
        return 'Sync a voiceover in Step 4 first.';
      }
      if (!hasVoice) {
        return 'Re-upload the voiceover in Step 4 first (audio is not stored between visits).';
      }
    }
    return null;
  };

  return (
    <nav aria-label="Studio workflow steps" className="w-full overflow-x-auto">
      <ol className="flex items-center gap-2">
        {WIZARD_STEPS.map(({ id, title, shortTitle }, index) => {
          const active = activeStep === id;
          const complete = isComplete(id);
          const reason = lockReason(id);
          const locked = reason !== null;
          return (
            <li key={id} className="flex min-w-0 flex-1 items-center gap-2">
              <button
                type="button"
                onClick={() => onSelect(id)}
                disabled={locked}
                aria-disabled={locked}
                aria-current={active ? 'step' : undefined}
                title={locked ? `${title} — ${reason}` : `Go to ${title}`}
                className={`flex min-w-0 flex-1 items-center gap-2 border px-2 py-1.5 text-left transition-colors sm:px-3 ${
                  active
                    ? 'border-brand bg-brand-soft'
                    : locked
                      ? 'cursor-not-allowed border-line-subtle bg-surface opacity-60'
                      : 'border-line bg-surface-2 hover:bg-surface-3'
                }`}
              >
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center font-mono text-[11px] ${
                    active
                      ? 'bg-brand text-on-brand'
                      : complete
                        ? 'bg-fg text-surface'
                        : 'border border-line text-fg-3'
                  }`}
                >
                  {id}
                </span>
                <span className="min-w-0">
                  <span
                    className={`block truncate text-xs ${
                      active
                        ? 'font-semibold text-brand'
                        : locked
                          ? 'text-fg-3'
                          : 'text-fg-2'
                    }`}
                  >
                    <span className="hidden md:inline">{title}</span>
                    <span className="md:hidden">{shortTitle}</span>
                  </span>
                  <span className="hidden font-mono text-[10px] uppercase tracking-[0.12em] text-fg-3 lg:block">
                    {locked ? 'Locked' : complete ? 'Done' : active ? 'Now' : 'Ready'}
                  </span>
                </span>
              </button>
              {index < WIZARD_STEPS.length - 1 ? (
                <span aria-hidden className="h-px w-3 shrink-0 bg-surface-5 sm:w-5" />
              ) : null}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
