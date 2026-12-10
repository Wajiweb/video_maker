import { ArrowRight, Check, Sparkles } from 'lucide-react';
import { Button } from '../ui';

interface HomeHeroProps {
  draftSummary: string | null;
  onResumeDraft: () => void;
  onStart: () => void;
}

const PROMISES = ['No editing skills', 'Runs in your browser', '1080p MP4 out'];

export function HomeHero({ draftSummary, onResumeDraft, onStart }: HomeHeroProps) {
  return (
    <section className="mx-auto w-full max-w-[1160px] px-4 pb-4 pt-6 sm:px-6 lg:pb-8 lg:pt-12">
      <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-10">
        <div className="min-w-0 lg:col-span-6">
          <p className="eyebrow inline-flex items-center gap-1.5 rounded-full border border-brand/25 bg-brand-soft px-3 py-1 text-brand">
            <Sparkles className="h-3.5 w-3.5" />
            Browser AI video maker
          </p>

          <h2 className="mt-4 text-4xl font-extrabold leading-[1.06] tracking-[-0.03em] text-fg sm:text-5xl lg:text-[54px]">
            Give one topic.
            <span className="mt-1 block bg-linear-to-r from-brand via-brand-hi to-cta-hi bg-clip-text text-transparent">
              Get a finished Short.
            </span>
          </h2>

          <p className="mt-4 max-w-[52ch] text-base leading-relaxed text-fg-2">
            OpenGen locks the prompt for the look you pick, syncs your voiceover word by
            word, animates every frame on this machine, and streams the MP4 straight to
            your disk.
          </p>

          <ul className="mt-5 flex flex-wrap items-center gap-2">
            {PROMISES.map((promise) => (
              <li
                key={promise}
                className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2 px-3 py-1.5 text-xs font-medium text-fg-2 shadow-card"
              >
                <Check className="h-3.5 w-3.5 text-ok" />
                {promise}
              </li>
            ))}
          </ul>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Button
              variant="cta"
              size="lg"
              onClick={onStart}
              className="rounded-full px-6 text-base font-semibold"
            >
              Create my first video
              <ArrowRight className="h-4 w-4" />
            </Button>
            <a
              href="#how-it-works"
              className="press inline-flex min-h-11 items-center justify-center rounded-full border border-line-strong bg-surface-2 px-5 text-sm font-medium text-fg transition-colors hover:bg-surface-3"
            >
              How it works
            </a>
          </div>

          {draftSummary ? (
            <button
              type="button"
              onClick={onResumeDraft}
              className="press mt-5 flex w-full max-w-md items-center gap-3 rounded-2xl border border-brand/35 bg-surface-2 px-3.5 py-3 text-left shadow-card transition-colors hover:border-brand max-sm:min-h-11"
            >
              <span className="min-w-0 flex-1">
                <span className="eyebrow block text-brand">Unfinished project</span>
                <span className="mt-0.5 block truncate text-sm text-fg-2">
                  {draftSummary}
                </span>
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 text-brand" />
            </button>
          ) : null}
        </div>

        <div className="min-w-0 lg:col-span-6">
          <img
            src="/images/hero-robot.webp"
            alt="A friendly robot waving next to a laptop playing a finished video"
            width={900}
            height={900}
            className="mx-auto w-full max-w-[520px] rounded-3xl"
          />
        </div>
      </div>
    </section>
  );
}
