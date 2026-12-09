import { ArrowRight, BrainCircuit, Music } from 'lucide-react';
import type { VisualStyle } from '../types/script';
import { STYLE_CATALOG, STYLE_GROUPS, THEME_LABELS } from '../prompts/styleCatalog';
import { Button, Card, Pill, SectionHeader } from './ui';

interface HomeStudioPickerProps {
  activeStyle: VisualStyle;
  draftSummary: string | null;
  onPickStyle: (style: VisualStyle) => void;
  onResumeDraft: () => void;
  onOpenPuzzle: () => void;
  onOpenLyric: () => void;
}

export function HomeStudioPicker({
  activeStyle,
  draftSummary,
  onPickStyle,
  onResumeDraft,
  onOpenPuzzle,
  onOpenLyric,
}: HomeStudioPickerProps) {
  return (
    <div className="space-y-6">
      <SectionHeader
        eyebrow="OpenGen Studio"
        title="What do you want to build?"
        description="Pick the look first. OpenGen writes the locked prompt for that style, animates every frame in the browser, and exports MP4 with WebCodecs. You can change the look later in Step 5."
      />

      {draftSummary ? (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-accent/50 bg-accent/5">
          <div className="min-w-0">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-accent-ink">
              Unfinished project
            </p>
            <p className="mt-1 truncate text-sm text-ink-2">{draftSummary}</p>
          </div>
          <Button variant="primary" size="sm" onClick={onResumeDraft}>
            Resume where you left off
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </Card>
      ) : null}

      {STYLE_GROUPS.map((group) => (
        <section key={group.id} className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-rule/70 pb-2">
            <h3 className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-3">
              {group.title}
            </h3>
            <p className="text-xs text-ink-3">{group.note}</p>
          </div>

          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {group.styles.map((style, index) => {
              const info = STYLE_CATALOG[style];
              const isCurrent = style === activeStyle;
              return (
                <li key={style} className="flex">
                  <button
                    type="button"
                    onClick={() => onPickStyle(style)}
                    aria-current={isCurrent ? 'true' : undefined}
                    aria-label={`Build in ${info.label}`}
                    className={`flex min-w-0 flex-1 flex-col gap-2 border p-4 text-left transition-colors ${
                      isCurrent
                        ? 'border-accent bg-accent/5'
                        : 'border-rule bg-paper-2 hover:border-ink-3 hover:bg-paper-3'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] tracking-[0.14em] text-ink-3">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <span className="flex items-center gap-1.5">
                        {info.flagship ? <Pill tone="accent">Flagship</Pill> : null}
                        <Pill>{THEME_LABELS[info.theme]}</Pill>
                      </span>
                    </div>

                    <span className="font-display text-base leading-snug tracking-tight text-ink">
                      {info.label}
                    </span>
                    <span className="text-sm leading-snug text-ink-2">{info.blurb}</span>
                    <span className="mt-auto pt-1 font-mono text-[11px] uppercase tracking-[0.08em] text-ink-3">
                      {info.bestFor}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-3">
            Other studios
          </p>
          <p className="mt-1 text-sm text-ink-2">
            Two formats skip the script prompt entirely and build the video from their own panels.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={onOpenPuzzle}>
            <BrainCircuit className="h-4 w-4 text-ink-3" />
            Puzzle / Quiz
          </Button>
          <Button variant="secondary" onClick={onOpenLyric}>
            <Music className="h-4 w-4 text-ink-3" />
            Lyrical Tower
          </Button>
        </div>
      </Card>
    </div>
  );
}
