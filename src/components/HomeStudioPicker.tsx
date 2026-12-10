import { ArrowRight, BrainCircuit, Music } from 'lucide-react';
import { cn } from 'cn';
import type { Theme, VisualStyle } from '../types/script';
import { STYLE_CATALOG, STYLE_GROUPS, THEME_LABELS } from '../prompts/styleCatalog';
import { HomeHero } from './HomeHero';
import { Button, Card, Pill, SectionHeader } from './ui';

const THEME_SWATCH: Record<Theme, string> = {
  dark_gold: 'bg-cat-stat',
  neon: 'bg-cat-hook',
  clean_light: 'bg-cat-story',
};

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
    <div className="space-y-8">
      <HomeHero
        draftSummary={draftSummary}
        onStartFlagship={() => onPickStyle('stick_figure')}
        onResumeDraft={onResumeDraft}
      />

      <section id="opengen-looks" className="scroll-mt-24 space-y-6">
        <SectionHeader
          eyebrow="Step 1"
          title="Pick an art direction"
          description="Every look carries its own locked prompt, palette and motion physics. Choosing one opens Step 1 with it already set — you can switch later in Step 5."
        />

        {STYLE_GROUPS.map((group) => (
          <div key={group.id} className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold tracking-[-0.01em] text-fg">
                {group.title}
              </h3>
              <p className="text-xs text-fg-3">{group.note}</p>
            </div>

            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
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
                      className={cn(
                        'group press flex min-w-0 flex-1 flex-col gap-2 rounded-xl border p-4 text-left transition-all duration-150',
                        isCurrent
                          ? 'border-brand/60 bg-brand-soft/60 shadow-glow'
                          : 'border-line bg-glass shadow-card backdrop-blur-md hover:-translate-y-0.5 hover:border-line-strong hover:shadow-raised',
                      )}
                    >
                      <span
                        aria-hidden
                        className={`h-[3px] w-10 rounded-full ${THEME_SWATCH[info.theme]}`}
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-[11px] tracking-[0.14em] text-fg-4 group-hover:text-brand">
                          {String(index + 1).padStart(2, '0')}
                        </span>
                        <span className="flex flex-wrap items-center gap-1.5">
                          {info.flagship ? <Pill tone="accent">Flagship</Pill> : null}
                          <Pill>{THEME_LABELS[info.theme]}</Pill>
                        </span>
                      </div>

                      <div className="flex items-start justify-between gap-2">
                        <span className="text-sm font-semibold leading-snug tracking-[-0.01em] text-fg">
                          {info.label}
                        </span>
                        <ArrowRight
                          aria-hidden
                          className="mt-0.5 h-4 w-4 shrink-0 text-fg-4 transition-colors group-hover:text-brand"
                        />
                      </div>
                      <span className="text-sm leading-snug text-fg-2">{info.blurb}</span>
                      <span className="mt-auto pt-1 text-xs leading-snug text-fg-3">
                        {info.bestFor}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </section>

      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="eyebrow text-fg-3">
            Other studios
          </p>
          <p className="mt-1 text-sm text-fg-2">
            Two formats skip the script prompt entirely and build the video from their own panels.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={onOpenPuzzle}>
            <BrainCircuit className="h-4 w-4 text-fg-3" />
            Puzzle / Quiz
          </Button>
          <Button variant="secondary" onClick={onOpenLyric}>
            <Music className="h-4 w-4 text-fg-3" />
            Lyrical Tower
          </Button>
        </div>
      </Card>
    </div>
  );
}
