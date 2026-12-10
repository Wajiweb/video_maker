import { ArrowRight, BrainCircuit, Music } from 'lucide-react';
import type { VisualStyle } from '../../types/script';
import { STYLE_CATALOG, THEME_LABELS } from '../../prompts/styleCatalog';
import { Button, Pill } from '../ui';

const STYLE_ORDER: VisualStyle[] = [
  'stick_figure',
  'flat_vector',
  'comic',
  'paper_cutout',
  'horror',
  'chalkboard',
  'glow_sketch',
  'pixel_art',
  'mythology',
  'story_ai',
  'whiteboard_sketch',
  'neon_cyber',
];

const STYLE_IMAGES: Record<VisualStyle, string> = {
  stick_figure: '/images/style-stick-figure.webp',
  flat_vector: '/images/style-flat-vector.webp',
  comic: '/images/style-comic.webp',
  paper_cutout: '/images/style-paper-cutout.webp',
  horror: '/images/style-horror.webp',
  chalkboard: '/images/style-chalkboard.webp',
  glow_sketch: '/images/style-glow-sketch.webp',
  pixel_art: '/images/style-pixel-art.webp',
  mythology: '/images/style-mythology.webp',
  story_ai: '/images/style-story-ai.webp',
  whiteboard_sketch: '/images/style-whiteboard-sketch.webp',
  neon_cyber: '/images/style-neon-cyber.webp',
};

interface HomeStylesProps {
  activeStyle: VisualStyle;
  onPickStyle: (style: VisualStyle) => void;
  onOpenPuzzle: () => void;
  onOpenLyric: () => void;
}

export function HomeStyles({
  activeStyle,
  onPickStyle,
  onOpenPuzzle,
  onOpenLyric,
}: HomeStylesProps) {
  return (
    <section
      id="styles"
      className="mx-auto w-full max-w-[1160px] scroll-mt-24 px-4 py-8 sm:px-6"
    >
      <div>
        <h3 className="text-xl font-bold tracking-[-0.01em] text-fg sm:text-2xl">
          Popular styles
        </h3>
        <p className="mt-1 text-sm text-fg-2">
          Every look carries its own locked prompt, palette and motion physics. Choosing
          one opens the studio with it already set.
        </p>
      </div>

      <ul className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {STYLE_ORDER.map((style) => {
          const info = STYLE_CATALOG[style];
          const isCurrent = style === activeStyle;
          return (
            <li key={style} className="flex">
              <button
                type="button"
                onClick={() => onPickStyle(style)}
                aria-current={isCurrent ? 'true' : undefined}
                aria-label={`Build in ${info.label}`}
                className={`press group flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border bg-surface-2 text-left shadow-card transition-all duration-150 hover:-translate-y-0.5 hover:shadow-raised ${
                  isCurrent ? 'border-brand ring-1 ring-brand/40' : 'border-line'
                }`}
              >
                <img
                  src={STYLE_IMAGES[style]}
                  alt=""
                  loading="lazy"
                  width={640}
                  height={427}
                  className="aspect-[3/2] w-full object-cover"
                />
                <span className="flex min-w-0 flex-1 flex-col gap-1 p-3">
                  <span className="text-xs font-semibold leading-snug text-fg">
                    {info.label}
                  </span>
                  <span className="mt-auto flex flex-wrap items-center gap-1">
                    {info.flagship ? <Pill tone="accent">Flagship</Pill> : null}
                    <Pill>{THEME_LABELS[info.theme]}</Pill>
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <div className="panel mt-5 flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
        <div className="min-w-0">
          <p className="eyebrow text-fg-3">Other studios</p>
          <p className="mt-1 text-sm text-fg-2">
            Two formats skip the script prompt entirely and build the video from their
            own panels.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={onOpenPuzzle}>
            <BrainCircuit className="h-4 w-4 text-brand" />
            Puzzle / Quiz
            <ArrowRight className="h-3.5 w-3.5 text-fg-4" />
          </Button>
          <Button variant="secondary" onClick={onOpenLyric}>
            <Music className="h-4 w-4 text-brand" />
            Lyrical Tower
            <ArrowRight className="h-3.5 w-3.5 text-fg-4" />
          </Button>
        </div>
      </div>
    </section>
  );
}
