import { useMemo, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { buildPrompt, type PromptState } from '../prompts/promptState';
import { StickyPreviewStage } from './StickyPreviewStage';
import { StepActionBar } from './StepActionBar';
import { useToast } from './ToastProvider';
import { SectionHeader } from './ui';

interface Step2PromptCopyProps {
  promptState: PromptState;
  onBack: () => void;
  onNext: () => void;
  autoSavedAt: string | null;
}

const AI_LINKS: Array<{ label: string; href: string }> = [
  { label: 'ChatGPT', href: 'https://chatgpt.com' },
  { label: 'Gemini', href: 'https://gemini.google.com' },
  { label: 'Claude', href: 'https://claude.ai' },
];

export function Step2PromptCopy({
  promptState,
  onBack,
  onNext,
  autoSavedAt,
}: Step2PromptCopyProps) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);

  const prompt = useMemo(() => buildPrompt(promptState), [promptState]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      toast.success(
        'Prompt copied',
        'Paste it into ChatGPT, Gemini or Claude, then bring the JSON back in Step 3.',
      );
      window.setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      toast.error(
        'Clipboard copy failed',
        err instanceof Error ? err.message : 'Unable to access the system clipboard.',
      );
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        eyebrow="Step 2 of 6"
        title="Copy the prompt"
        description="This prompt carries the exact JSON schema and scene rules OpenGen needs. Copy it, paste it into your own AI, and keep the JSON it replies with."
      />

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-8">
          <section className="space-y-4 border border-rule bg-paper-2 p-5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-2 border border-accent bg-accent px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-accent-ink"
              >
                {copied ? (
                  <>
                    <Check className="h-4 w-4" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" />
                    Copy prompt
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowPrompt((prev) => !prev)}
                aria-expanded={showPrompt}
                className="border border-rule bg-paper px-4 py-2.5 text-sm font-medium text-ink-2 transition-colors hover:bg-paper-3"
              >
                {showPrompt ? 'Hide prompt' : 'View prompt'}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3 border-t border-rule pt-3">
              <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-3">
                Open in
              </span>
              {AI_LINKS.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  target="_blank"
                  rel="noreferrer"
                  className="border-b border-rule pb-0.5 text-sm text-ink-2 hover:border-accent hover:text-accent-ink"
                >
                  {link.label}
                </a>
              ))}
            </div>

            {showPrompt ? (
              <pre className="max-h-[540px] overflow-auto border border-rule bg-paper p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap text-ink-2">
                {prompt}
              </pre>
            ) : (
              <p className="text-xs text-ink-3">
                {prompt.length.toLocaleString()} characters, generated locally from your
                Step 1 answers.
              </p>
            )}
          </section>

          <section className="border border-rule bg-paper-2 p-5">
            <h3 className="text-sm font-semibold text-ink">What to expect</h3>
            <p className="mt-1 text-sm text-ink-2">
              Your AI replies with a JSON block. Copy the whole block — including the
              outer braces — and paste it into Step 3. If the reply is not valid JSON,
              ask the AI to return only the JSON.
            </p>
          </section>
        </div>

        <aside className="self-start lg:col-span-4 lg:sticky lg:top-24">
          <StickyPreviewStage label="Your video preview appears in Step 5." />
        </aside>
      </div>

      <StepActionBar
        onBack={onBack}
        backLabel="Back to prompt setup"
        onNext={onNext}
        nextLabel="I've pasted it into my AI"
        autoSavedAt={autoSavedAt}
        hint="You can come back and copy the prompt again at any time."
      />
    </div>
  );
}
