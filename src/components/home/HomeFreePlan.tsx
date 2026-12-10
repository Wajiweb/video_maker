import { Check, KeyRound, ShieldCheck, Sparkles } from 'lucide-react';
import { Button } from '../ui';

interface HomeFreePlanProps {
  configuredKeys: number;
  onStart: () => void;
  onOpenSettings: () => void;
  onLoadDemo: () => void;
}

const FREE_FEATURES = [
  'Unlimited videos',
  'All 12 styles',
  '1080p MP4 export',
  'No watermark',
];

const KEY_FEATURES = [
  'AI scene images — Cloudflare',
  'Word-level sync — Groq',
  'Built-in voice — Gemini',
];

const NEVER_FEATURES = [
  'No sign-up or login',
  'No server storage',
  'No media upload',
  'No credit card',
];

const INCLUDED = [
  'Research & script prompt',
  'Voice-over word sync',
  'Visuals for every scene',
  'Background music & SFX',
  'Timed captions',
  '1080p and 720p export',
  'Offline word-ratio fallback',
  'Nothing stored on a server',
];

function FeatureList({ items }: { items: string[] }) {
  return (
    <ul className="mt-4 space-y-2">
      {items.map((item) => (
        <li key={item} className="flex items-start gap-2 text-xs leading-snug text-fg-2">
          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" />
          {item}
        </li>
      ))}
    </ul>
  );
}

export function HomeFreePlan({
  configuredKeys,
  onStart,
  onOpenSettings,
  onLoadDemo,
}: HomeFreePlanProps) {
  return (
    <section
      id="pricing"
      className="mx-auto w-full max-w-[1160px] scroll-mt-24 px-4 py-8 sm:px-6"
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-xl font-bold tracking-[-0.01em] text-fg sm:text-2xl">
            Free forever. Bring your own keys.
          </h3>
          <p className="mt-1 text-sm text-fg-2">
            Every feature runs in this browser tab. You only ever pay the AI providers you
            choose to use.
          </p>
        </div>
      </div>

      <div className="panel mt-5 flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand">
            <Sparkles className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-fg">Not sure yet? Try one free video</p>
            <p className="mt-0.5 text-xs leading-relaxed text-fg-2">
              A finished 4-scene project — script, timings and captions — loads in one
              click. No keys needed.
            </p>
          </div>
        </div>
        <Button variant="primary" onClick={onLoadDemo} className="rounded-full px-5">
          Load the demo
        </Button>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <article className="flex flex-col rounded-2xl border border-line bg-surface-2 p-5 shadow-card">
          <h4 className="text-base font-bold text-fg">Free</h4>
          <p className="mt-1 text-xs text-fg-3">For everyone, forever</p>
          <p className="mt-4 flex items-baseline gap-1">
            <span className="text-3xl font-extrabold tracking-[-0.02em] text-fg">₹0</span>
            <span className="text-xs text-fg-3">/ month</span>
          </p>
          <FeatureList items={FREE_FEATURES} />
          <Button
            variant="cta"
            onClick={onStart}
            className="mt-5 w-full rounded-full py-2.5 font-semibold"
          >
            Start creating
          </Button>
        </article>

        <article className="flex flex-col rounded-2xl border-2 border-brand bg-surface-2 p-5 shadow-raised">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-base font-bold text-fg">Optional keys</h4>
            <span className="rounded-full bg-brand px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-on-brand">
              Extras
            </span>
          </div>
          <p className="mt-1 text-xs text-fg-3">Only if you want these upgrades</p>
          <p className="mt-4 flex items-baseline gap-1">
            <span className="text-3xl font-extrabold tracking-[-0.02em] text-fg">
              {configuredKeys}/3
            </span>
            <span className="text-xs text-fg-3">keys added</span>
          </p>
          <FeatureList items={KEY_FEATURES} />
          <Button
            variant="primary"
            onClick={onOpenSettings}
            className="mt-5 w-full rounded-full py-2.5 font-semibold"
          >
            <KeyRound className="h-4 w-4" />
            Add API keys
          </Button>
        </article>

        <article className="flex flex-col rounded-2xl border border-line bg-surface-2 p-5 shadow-card">
          <h4 className="text-base font-bold text-fg">Never needed</h4>
          <p className="mt-1 text-xs text-fg-3">What you never get charged for</p>
          <p className="mt-4 flex items-baseline gap-1">
            <ShieldCheck className="h-7 w-7 text-ok" />
            <span className="text-xs text-fg-3">keys stay in this browser</span>
          </p>
          <FeatureList items={NEVER_FEATURES} />
          <a
            href="#how-it-works"
            className="press mt-5 inline-flex min-h-10 w-full items-center justify-center rounded-full border border-line-strong bg-surface-2 px-4 text-sm font-medium text-fg transition-colors hover:bg-surface-3"
          >
            How it works
          </a>
        </article>
      </div>

      <div className="panel mt-5 p-5">
        <p className="eyebrow text-fg-3">Every video includes</p>
        <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {INCLUDED.map((item) => (
            <li key={item} className="flex items-start gap-2 text-xs leading-snug text-fg-2">
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" />
              {item}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
