import { ArrowRight, Clapperboard, Globe, PencilLine, Timer } from 'lucide-react';
import {
  CORE_VISUAL_STYLES,
  type VisualStyle,
} from '../../types/script';
import type { TargetLength } from '../../prompts/masterPrompt';
import { STYLE_LABELS } from '../../prompts/styleCatalog';
import { Button } from '../ui';

export interface HomeComposerValue {
  topic: string;
  targetLength: TargetLength;
  language: string;
  style: VisualStyle;
}

interface HomeComposerProps {
  value: HomeComposerValue;
  onChange: (patch: Partial<HomeComposerValue>) => void;
  onStart: () => void;
}

const TARGET_LENGTHS: TargetLength[] = ['60–90 seconds', '2–3 minutes', '4–5 minutes'];

const COMPAT_STYLES: VisualStyle[] = [
  'story_ai',
  'whiteboard_sketch',
  'stick_figure',
  'neon_cyber',
];

const CONTROL_CLASS =
  'w-full rounded-xl border border-line bg-surface-2 px-3.5 py-3 text-sm text-fg transition-colors hover:border-line-strong focus:border-brand';

export function HomeComposer({ value, onChange, onStart }: HomeComposerProps) {
  return (
    <section
      id="create"
      className="mx-auto w-full max-w-[980px] scroll-mt-24 px-4 py-6 sm:px-6"
    >
      <div className="panel p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="flex items-center gap-2 text-lg font-bold tracking-[-0.01em] text-fg">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-linear-to-b from-brand-hi to-brand text-on-brand">
              <Clapperboard className="h-4 w-4" />
            </span>
            Create your video
          </h3>
          <span className="rounded-full border border-brand/25 bg-brand-soft px-3 py-1 text-xs font-medium text-brand">
            No sign-up
          </span>
        </div>

        <div className="mt-4">
          <label htmlFor="composer-topic" className="eyebrow block text-fg-3">
            Video title
          </label>
          <div className="relative mt-1.5">
            <PencilLine
              aria-hidden
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-4"
            />
            <input
              id="composer-topic"
              type="text"
              value={value.topic}
              onChange={(event) => onChange({ topic: event.target.value })}
              placeholder="e.g. How a ₹10 chai stall earns ₹3 lakh a month"
              className={`${CONTROL_CLASS} pl-10`}
            />
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="composer-length" className="eyebrow block text-fg-3">
              Video length
            </label>
            <div className="relative mt-1.5">
              <Timer
                aria-hidden
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-4"
              />
              <select
                id="composer-length"
                value={value.targetLength}
                onChange={(event) =>
                  onChange({ targetLength: event.target.value as TargetLength })
                }
                className={`${CONTROL_CLASS} pl-10`}
              >
                {TARGET_LENGTHS.map((length) => (
                  <option key={length} value={length}>
                    {length}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="composer-language" className="eyebrow block text-fg-3">
              Language
            </label>
            <div className="relative mt-1.5">
              <Globe
                aria-hidden
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-4"
              />
              <select
                id="composer-language"
                value={value.language}
                onChange={(event) => onChange({ language: event.target.value })}
                className={`${CONTROL_CLASS} pl-10`}
              >
                <option value="en">English</option>
                <option value="hi">Hindi</option>
                <option value="roman_urdu">Roman Urdu</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="composer-style" className="eyebrow block text-fg-3">
              Video style
            </label>
            <select
              id="composer-style"
              value={value.style}
              onChange={(event) => onChange({ style: event.target.value as VisualStyle })}
              className={`${CONTROL_CLASS} mt-1.5`}
            >
              <optgroup label="Core styles">
                {CORE_VISUAL_STYLES.map((style) => (
                  <option key={style} value={style}>
                    {STYLE_LABELS[style]}
                  </option>
                ))}
              </optgroup>
              <optgroup label="AI images & presets">
                {COMPAT_STYLES.map((style) => (
                  <option key={style} value={style}>
                    {STYLE_LABELS[style]}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-fg-3">
          Start now — nothing is uploaded. OpenGen builds the prompt in your browser, you
          paste it into your own AI, and the studio animates the script that comes back.
        </p>

        <Button
          variant="cta"
          size="lg"
          onClick={onStart}
          className="mt-4 w-full rounded-xl py-3.5 text-base font-semibold"
        >
          Start my video
          <ArrowRight className="h-4 w-4" />
        </Button>
      </div>
    </section>
  );
}
