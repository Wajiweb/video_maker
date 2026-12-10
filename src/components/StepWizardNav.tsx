export type WizardStep = 1 | 2 | 3 | 4 | 5 | 6;

type RailLayout = 'rail' | 'bar';

interface StepWizardNavProps {
  activeStep: WizardStep;
  hasScript: boolean;
  hasSync: boolean;
  hasVoice: boolean;
  exportComplete: boolean;
  onSelect: (step: WizardStep) => void;
  layout?: RailLayout;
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
  layout = 'rail',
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

  const stateOf = (step: WizardStep) => {
    const active = activeStep === step;
    const complete = isComplete(step);
    const locked = lockReason(step) !== null;
    return { active, complete, locked };
  };

  const tipFor = (title: string, state: ReturnType<typeof stateOf>, reason: string | null) =>
    state.locked && reason ? `${title} — ${reason}` : `Go to ${title}`;

  if (layout === 'bar') {
    return (
      <nav aria-label="Studio workflow steps" className="w-full overflow-x-auto">
        <ol className="flex items-center gap-1 py-1">
          {WIZARD_STEPS.map(({ id, title, shortTitle }) => {
            const state = stateOf(id);
            return (
              <li key={id} className="shrink-0">
                <button
                  type="button"
                  onClick={() => onSelect(id)}
                  disabled={state.locked}
                  aria-disabled={state.locked}
                  aria-current={state.active ? 'step' : undefined}
                  title={tipFor(title, state, lockReason(id))}
                  className={`press flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs max-sm:min-h-10 ${
                    state.active
                      ? 'bg-brand-soft/70 font-semibold text-fg ring-1 ring-brand/30'
                      : state.locked
                        ? 'cursor-not-allowed text-fg-4'
                        : 'text-fg-2 hover:bg-surface-3 hover:text-fg'
                  }`}
                >
                  <span
                    className={`font-mono text-[11px] ${
                      state.active ? 'text-brand' : 'text-fg-4'
                    }`}
                  >
                    {String(id).padStart(2, '0')}
                  </span>
                  <span className="hidden sm:inline">{title}</span>
                  <span className="sm:hidden">{shortTitle}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
    );
  }

  return (
    <nav aria-label="Studio workflow steps" className="w-full">
      <p className="eyebrow px-3 pb-2 pt-1 text-fg-4">Steps</p>
      <ol className="flex flex-col gap-px">
        {WIZARD_STEPS.map(({ id, title }) => {
          const state = stateOf(id);
          return (
            <li key={id}>
              <button
                type="button"
                onClick={() => onSelect(id)}
                disabled={state.locked}
                aria-disabled={state.locked}
                aria-current={state.active ? 'step' : undefined}
                title={tipFor(title, state, lockReason(id))}
                className={`press relative flex h-9 w-full items-center gap-2.5 rounded-md pl-3.5 pr-3 text-left text-sm ${
                  state.active
                    ? 'bg-brand-soft/70 font-medium text-fg ring-1 ring-brand/30'
                    : state.locked
                      ? 'cursor-not-allowed text-fg-4'
                      : 'text-fg-2 hover:bg-surface-3 hover:text-fg'
                }`}
              >
                {state.active ? (
                  <span
                    aria-hidden
                    className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-brand"
                  />
                ) : null}
                <span
                  className={`font-mono text-[11px] ${
                    state.active ? 'text-brand' : 'text-fg-4'
                  }`}
                >
                  {String(id).padStart(2, '0')}
                </span>
                <span className="min-w-0 flex-1 truncate">{title}</span>
                <span
                  aria-hidden
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    state.locked
                      ? 'bg-line-strong'
                      : state.active
                        ? 'bg-brand'
                        : state.complete
                          ? 'bg-ok'
                          : 'bg-fg-4'
                  }`}
                />
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
