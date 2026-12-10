import { Bot, Download, Mic, PencilLine } from 'lucide-react';

const STEPS = [
  {
    icon: PencilLine,
    title: 'Enter a title',
    note: 'Pick a look, a language and a length.',
  },
  {
    icon: Bot,
    title: 'AI writes the script',
    note: 'Paste the locked prompt into ChatGPT, Gemini or Claude.',
  },
  {
    icon: Mic,
    title: 'Add your voice',
    note: 'Upload a voiceover and the words sync automatically.',
  },
  {
    icon: Download,
    title: 'Download & publish',
    note: 'A 1080p MP4, rendered on this machine.',
  },
];

export function HomeHowItWorks() {
  return (
    <section
      id="how-it-works"
      className="mx-auto w-full max-w-[1160px] scroll-mt-24 px-4 py-8 sm:px-6"
    >
      <div className="panel p-5 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-xl font-bold tracking-[-0.01em] text-fg sm:text-2xl">
            How it works
          </h3>
          <span className="rounded-full border border-brand/25 bg-brand-soft px-3 py-1 text-xs font-medium text-brand">
            In just 4 steps
          </span>
        </div>

        <ol className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((step, index) => {
            const Icon = step.icon;
            return (
              <li key={step.title} className="flex flex-col items-center text-center">
                <span className="relative flex h-20 w-20 items-center justify-center rounded-full border border-brand/20 bg-brand-soft text-brand shadow-card">
                  <Icon className="h-8 w-8" />
                  <span className="absolute -bottom-1 flex h-6 w-6 items-center justify-center rounded-full bg-brand font-mono text-[11px] font-semibold text-on-brand">
                    {index + 1}
                  </span>
                </span>
                <h4 className="mt-4 text-sm font-semibold text-fg">{step.title}</h4>
                <p className="mt-1 max-w-[24ch] text-xs leading-relaxed text-fg-3">
                  {step.note}
                </p>
              </li>
            );
          })}
        </ol>

        <p className="mt-6 rounded-xl border border-line bg-surface-3 px-4 py-3 text-xs leading-relaxed text-fg-2">
          You give the title. OpenGen researches the structure, locks the scene schema,
          records the voiceover, generates visuals for every scene, adds music and
          captions, and renders it into an MP4 — all inside this browser tab.
        </p>
      </div>
    </section>
  );
}
