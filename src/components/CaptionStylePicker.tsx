import {
  CAPTION_COLOR_PRESETS,
  type CaptionColorPreset,
  type CaptionPosition,
  type CaptionSettings,
  type CaptionStyle,
  type Theme,
} from '../types/script';
import { resolveCaptionColors } from '../render/themePalettes';

interface CaptionStylePickerProps {
  value: CaptionSettings;
  onChange: (next: CaptionSettings) => void;
  disabled?: boolean;
  theme?: Theme;
}

const COLOR_PRESET_LABELS: Record<CaptionColorPreset, string> = {
  theme: 'Theme',
  ink_on_paper: 'Ink on paper',
  paper_on_ink: 'Paper on ink',
  vermilion_pop: 'Vermilion',
  highlighter: 'Highlighter',
  blueprint: 'Blueprint',
  mono_white: 'Mono white',
};

interface StyleCard {
  id: CaptionStyle;
  label: string;
  blurb: string;
  swatch: 'hormozi' | 'pill' | 'neon' | 'editorial' | 'comic' | 'mono' | 'minimal';
}

const STYLE_CARDS: StyleCard[] = [
  {
    id: 'hormozi_pop',
    label: 'Hormozi Pop',
    blurb: 'Bold uppercase kinetic punch + gold active word',
    swatch: 'hormozi',
  },
  {
    id: 'karaoke_pill',
    label: 'Karaoke Pill',
    blurb: 'Dark translucent pill with highlight badge',
    swatch: 'pill',
  },
  {
    id: 'neon_glow',
    label: 'Neon Glow',
    blurb: 'Cyan / magenta bloom with glowing active word',
    swatch: 'neon',
  },
  {
    id: 'editorial_box',
    label: 'Editorial Box',
    blurb: 'Documentary lower-third banner + accent stripe',
    swatch: 'editorial',
  },
  {
    id: 'comic_burst',
    label: 'Comic Burst',
    blurb: 'Tilted ink badge with comic offset shadow',
    swatch: 'comic',
  },
  {
    id: 'typewriter_mono',
    label: 'Typewriter Mono',
    blurb: 'Monospace storyteller card + blinking caret',
    swatch: 'mono',
  },
  {
    id: 'minimal_sub',
    label: 'Minimal Sub',
    blurb: 'Cinema subtitle with soft radial scrim',
    swatch: 'minimal',
  },
];

const POSITIONS: Array<{ id: CaptionPosition; label: string }> = [
  { id: 'bottom', label: 'Bottom' },
  { id: 'center', label: 'Center' },
  { id: 'top', label: 'Top' },
];

const SIZES: Array<{ label: string; scale: number }> = [
  { label: 'S', scale: 0.8 },
  { label: 'M', scale: 1 },
  { label: 'L', scale: 1.25 },
];

function Swatch({ kind }: { kind: StyleCard['swatch'] }) {
  switch (kind) {
    case 'hormozi':
      return (
        <div className="flex items-center justify-center">
          <span
            className="text-[13px] font-black uppercase tracking-tight text-accent-ink"
            style={{ textShadow: '0 2px 0 #000, 0 0 2px #000, 2px 0 0 #000' }}
          >
            THIS IS
          </span>
          <span
            className="ml-1 text-[15px] font-black uppercase text-lime-300"
            style={{ textShadow: '0 2px 0 #000, 0 0 2px #000' }}
          >
            HUGE
          </span>
        </div>
      );
    case 'pill':
      return (
        <div className="mx-auto inline-flex items-center gap-1 rounded-full bg-black/70 px-2 py-1">
          <span className="text-[11px] font-bold text-white">watch</span>
          <span className="rounded-full bg-accent-ink px-1.5 text-[11px] font-bold text-white">
            this
          </span>
          <span className="text-[11px] font-bold text-white">now</span>
        </div>
      );
    case 'neon':
      return (
        <span
          className="text-[13px] font-black uppercase text-cyan-200"
          style={{
            textShadow:
              '0 0 6px #22d3ee, 0 0 12px #d946ef, 0 0 18px #d946ef',
          }}
        >
          GLOW MODE
        </span>
      );
    case 'editorial':
      return (
        <div className="flex w-full items-stretch">
          <span className="w-1.5 shrink-0 rounded-l bg-sky-400" />
          <div className="flex w-full items-center bg-black/70 px-2 py-1">
            <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-white">
              The story continues
            </span>
          </div>
        </div>
      );
    case 'comic':
      return (
        <div className="-rotate-2 rounded-md border-2 border-black bg-yellow-200 px-2 py-1 shadow-[3px_3px_0_0_#000]">
          <span className="text-[13px] font-black uppercase text-paper-2">
            POW!
          </span>
        </div>
      );
    case 'mono':
      return (
        <div className="rounded border border-ink-3/70 bg-black/80 px-2 py-1 font-mono text-[10px] text-ink">
          &gt; hello wor
          <span className="ml-0.5 inline-block h-3 w-1 align-middle bg-accent-ink" />
        </div>
      );
    case 'minimal':
      return (
        <div
          className="px-3 py-1"
          style={{
            background:
              'radial-gradient(ellipse at center, rgba(0,0,0,0.7) 0%, rgba(0,0,0,0) 75%)',
          }}
        >
          <span
            className="text-[12px] font-medium text-white"
            style={{ textShadow: '0 1px 2px rgba(0,0,0,0.9)' }}
          >
            a quiet moment
          </span>
        </div>
      );
  }
}

export function CaptionStylePicker({
  value,
  onChange,
  disabled = false,
  theme = 'dark_gold',
}: CaptionStylePickerProps) {
  const isOff = !value.enabled;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-medium text-ink-3">Captions</span>
          <div className="flex items-center gap-1 rounded-lg border border-rule bg-paper p-0.5">
            {[
              { id: true, label: 'On' },
              { id: false, label: 'Off' },
            ].map((option) => (
              <button
                key={String(option.id)}
                type="button"
                disabled={disabled}
                onClick={() => onChange({ ...value, enabled: option.id })}
                aria-pressed={value.enabled === option.id}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                  value.enabled === option.id
                    ? 'bg-accent text-white'
                    : 'text-ink-3 hover:text-ink'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-ink-3">Color</span>
          {CAPTION_COLOR_PRESETS.map((preset) => {
            const colors = resolveCaptionColors(preset, theme);
            const active = value.colorPreset === preset;
            return (
              <button
                key={preset}
                type="button"
                disabled={disabled || isOff}
                onClick={() => onChange({ ...value, colorPreset: preset })}
                aria-pressed={active}
                title={COLOR_PRESET_LABELS[preset]}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                  active
                    ? 'border-accent bg-accent/10'
                    : 'border-rule bg-paper hover:border-ink-3'
                }`}
              >
                <span
                  className="inline-flex items-center gap-0.5 rounded-sm px-1 py-0.5"
                  style={{ background: colors.stroke }}
                >
                  <span
                    className="text-[9px] font-bold leading-none"
                    style={{ color: colors.text }}
                  >
                    Aa
                  </span>
                  <span
                    className="text-[9px] font-black leading-none"
                    style={{ color: colors.active }}
                  >
                    Aa
                  </span>
                </span>
                <span
                  className={`text-[10px] font-medium ${
                    active ? 'text-accent-ink' : 'text-ink-3'
                  }`}
                >
                  {COLOR_PRESET_LABELS[preset]}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div
        className={`grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4 ${
          isOff ? 'opacity-45' : ''
        }`}
      >
        {STYLE_CARDS.map((card) => {
          const active = value.style === card.id;
          return (
            <button
              key={card.id}
              type="button"
              disabled={disabled}
              onClick={() => onChange({ ...value, style: card.id })}
              aria-pressed={active}
              className={`flex flex-col gap-2 rounded-xl border p-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                active
                  ? 'border-accent bg-accent/10'
                  : 'border-rule bg-paper/70 hover:border-ink-3'
              }`}
            >
              <div className="flex h-12 items-center justify-center overflow-hidden rounded-sm bg-[#14110f] px-1.5">
                <Swatch kind={card.swatch} />
              </div>
              <div className="min-w-0">
                <p
                  className={`truncate text-[11px] font-semibold ${
                    active ? 'text-accent-ink' : 'text-ink-2'
                  }`}
                >
                  {card.label}
                </p>
                <p className="text-[10px] leading-tight text-ink-3">
                  {card.blurb}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-medium text-ink-3">Position</span>
          <div className="flex items-center gap-1 rounded-lg border border-rule bg-paper p-0.5">
            {POSITIONS.map((position) => (
              <button
                key={position.id}
                type="button"
                disabled={disabled}
                onClick={() => onChange({ ...value, position: position.id })}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                  value.position === position.id
                    ? 'bg-accent text-white'
                    : 'text-ink-3 hover:text-ink'
                }`}
              >
                {position.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] font-medium text-ink-3">Size</span>
          <div className="flex items-center gap-1 rounded-lg border border-rule bg-paper p-0.5">
            {SIZES.map((size) => (
              <button
                key={size.label}
                type="button"
                disabled={disabled}
                onClick={() => onChange({ ...value, scale: size.scale })}
                className={`h-6 w-7 rounded-md text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                  Math.abs(value.scale - size.scale) < 0.01
                    ? 'bg-accent text-white'
                    : 'text-ink-3 hover:text-ink'
                }`}
              >
                {size.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
