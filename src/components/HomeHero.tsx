import { ArrowRight } from 'lucide-react';
import { Button, Pill } from './ui';

interface HomeHeroProps {
  draftSummary: string | null;
  onStartFlagship: () => void;
  onResumeDraft: () => void;
}

// Decorative timeline: fixed numbers so the mock renders identically everywhere.
const SCENES = [
  { type: 'HOOK', text: 'Ye galti 90% log karte hain', dur: '2.4s', bar: 'bg-cat-hook' },
  { type: 'STORY', text: 'Pehle 20 rupaye, phir 200', dur: '5.1s', bar: 'bg-cat-story' },
  { type: 'STAT', text: '7 out of 10 quit here', dur: '3.8s', bar: 'bg-cat-stat' },
  { type: 'QUOTE', text: 'Consistency beats luck', dur: '4.6s', bar: 'bg-cat-quote' },
];

const WAVE = [34, 58, 26, 72, 46, 88, 30, 64, 40, 80, 22, 52, 68, 28, 44, 76, 36, 60, 48, 84, 30, 66, 42, 56];

const STEPS = [
  { n: '01', label: 'Brief' },
  { n: '02', label: 'Copy prompt' },
  { n: '03', label: 'Paste script' },
  { n: '04', label: 'Voice + sync' },
  { n: '05', label: 'Look + sound' },
  { n: '06', label: 'Export MP4' },
];

const ANCHOR_CLASS =
  'press inline-flex items-center justify-center gap-2 rounded-md border border-line-strong bg-surface-3 px-3.5 py-2 text-sm font-medium text-fg transition-colors hover:bg-surface-4 max-sm:min-h-11';

export function HomeHero({ draftSummary, onStartFlagship, onResumeDraft }: HomeHeroProps) {
  return (
    <section className="relative overflow-hidden rounded-3xl border border-line bg-glass shadow-raised backdrop-blur-xl">
      {/* Ambient brand glow behind the copy; purely decorative. */}
      <span
        aria-hidden
        className="pointer-events-none absolute -top-24 left-1/2 h-72 w-[36rem] -translate-x-1/2 rounded-full bg-brand/20 blur-3xl"
      />
      {/* Two columns only from xl: at lg the mock column would shrink to ~260px and
          squeeze the scene rows, so the hero stacks and the panel runs full width. */}
      <div className="relative grid grid-cols-1 gap-6 p-5 sm:p-6 lg:gap-8 lg:p-8 xl:grid-cols-12">
        <div className="min-w-0 xl:col-span-7">
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone="accent">Browser-native video studio</Pill>
            <Pill>9:16 first</Pill>
            <Pill tone="ok">Nothing uploaded</Pill>
          </div>

          <h2 className="mt-5 text-3xl font-semibold leading-[1.08] tracking-[-0.03em] text-fg sm:text-4xl lg:text-[46px]">
            Faceless Shorts,
            <br className="hidden sm:block" />{' '}
            <span className="bg-linear-to-r from-fg via-fg to-brand bg-clip-text text-transparent">
              cut in the browser.
            </span>
          </h2>

          <p className="mt-4 max-w-[54ch] text-sm leading-relaxed text-fg-2 sm:text-base">
            One topic in, a finished 1080p MP4 out. OpenGen locks the prompt for the look you
            pick, syncs your voiceover word by word, animates every frame on this machine, and
            streams the file straight to your disk.
          </p>

          {draftSummary ? (
            <button
              type="button"
              onClick={onResumeDraft}
              className="press mt-5 flex w-full max-w-md items-center gap-3 rounded-xl border border-brand/50 bg-brand-soft/70 px-3 py-2.5 text-left transition-colors hover:bg-brand/20 max-sm:min-h-11"
            >
              <span className="min-w-0 flex-1">
                <span className="eyebrow block text-brand">Unfinished project</span>
                <span className="mt-0.5 block truncate text-sm text-fg-2">{draftSummary}</span>
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 text-brand" />
            </button>
          ) : null}

          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            <Button variant="primary" size="lg" onClick={onStartFlagship}>
              Build with Stickman
              <ArrowRight className="h-4 w-4" />
            </Button>
            <a href="#opengen-looks" className={ANCHOR_CLASS}>
              Compare all 12 looks
            </a>
          </div>

          <p className="mt-4 font-mono text-[11px] leading-relaxed tracking-[0.04em] text-fg-4">
            1080 × 1920 · 30 FPS · WEBCODECS · BYOK
          </p>
        </div>

        <div className="min-w-0 xl:col-span-5">
          <div
            aria-hidden
            className="panel-solid p-3 sm:p-4 xl:sticky xl:top-24"
          >
            <div className="flex items-center justify-between gap-2 border-b border-line pb-2.5">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-sm bg-surface-5" />
                <span className="h-2 w-2 rounded-sm bg-surface-5" />
                <span className="h-2 w-2 rounded-sm bg-brand" />
              </span>
              <span className="font-mono text-[10px] tracking-[0.14em] text-fg-4">STICKMAN</span>
              <span className="eyebrow text-ok">Synced</span>
            </div>

            <div className="mt-3 grid grid-cols-[minmax(0,112px)_minmax(0,1fr)] gap-3 sm:grid-cols-[minmax(0,132px)_minmax(0,1fr)]">
              <div className="relative aspect-[9/16] overflow-hidden rounded-sm border border-line bg-matte">
                <span className="absolute inset-x-0 top-[78%] h-px bg-line" />
                <span className="absolute left-[18%] top-[78%] h-[22%] w-px bg-line-subtle" />
                <span className="absolute left-[82%] top-[78%] h-[22%] w-px bg-line-subtle" />
                <span className="absolute left-1/2 top-[20%] h-[16%] w-[28%] -translate-x-1/2 rounded-full border-2 border-fg-3" />
                <span className="absolute left-1/2 top-[37%] h-[24%] w-[2px] -translate-x-1/2 bg-fg-3" />
                <span className="absolute left-1/2 top-[42%] h-[2px] w-[54%] -translate-x-1/2 bg-fg-3" />
                <span className="absolute left-[42%] top-[61%] h-[17%] w-[2px] -rotate-[14deg] bg-fg-3" />
                <span className="absolute left-[54%] top-[61%] h-[17%] w-[2px] rotate-[14deg] bg-fg-3" />
                <span className="absolute bottom-[12%] left-1.5 right-1.5 rounded-sm bg-scrim px-1 py-1 text-center text-[8px] font-semibold leading-tight text-fg sm:text-[9px]">
                  YE GALTI 90% LOG
                </span>
                <span className="absolute left-1.5 top-1.5 font-mono text-[8px] text-fg-4">
                  00:07.4
                </span>
              </div>

              <ul className="space-y-1.5">
                {SCENES.map((scene) => (
                  <li
                    key={scene.type}
                    className="flex items-center gap-2 rounded-md border border-line bg-surface-3/60 px-2 py-1.5"
                  >
                    <span className={`h-7 w-[3px] shrink-0 rounded-full ${scene.bar}`} />
                    <span className="min-w-0 flex-1">
                      <span className="eyebrow block text-fg-3">{scene.type}</span>
                      <span className="block truncate text-[11px] leading-snug text-fg-2">
                        {scene.text}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-fg-4">{scene.dur}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-3 border-t border-line pt-3">
              <div className="flex h-8 items-end gap-[3px]">
                {WAVE.map((height, index) => (
                  <span
                    key={index}
                    className="flex-1 rounded-sm bg-surface-5"
                    style={{ height: `${height}%` }}
                  />
                ))}
              </div>

              <div className="relative mt-2.5 h-1.5 w-full overflow-hidden rounded-sm bg-surface-3">
                <span className="absolute inset-y-0 left-0 w-[38%] bg-brand" />
              </div>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-1 font-mono text-[10px] text-fg-4">
                <span>00:07.4</span>
                <span className="truncate text-fg-3">VOICE · WORD SYNC</span>
                <span>00:15.9</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="relative grid grid-cols-2 gap-x-4 gap-y-2.5 border-t border-line bg-surface-2/40 px-5 py-4 sm:grid-cols-3 sm:px-6 xl:grid-cols-6 lg:px-8">
        {STEPS.map((step) => (
          <div key={step.n} className="flex min-w-0 items-center gap-2">
            <span className="font-mono text-[11px] text-brand">{step.n}</span>
            <span className="truncate text-xs text-fg-2">{step.label}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
