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
            className="text-[13px] font-black uppercase tracking-tight text-brand"
            style={{ textShadow: '0 2px 0 #000, 0 0 2px #000, 2px 0 0 #000' }}
          >
            THIS IS
          </span>
          <span
            className="ml-1 text-[15px] font-black uppercase text-[#c7d17a]"
            style={{ textShadow: '0 2px 0 #000, 0 0 2px #000' }}
          >
            HUGE
          </span>
        </div>
      );
    case 'pill':
      return (
        <div className="mx-auto inline-flex items-center gap-1 rounded-full bg-[#000]/70 px-2 py-1">
          <span className="text-[11px] font-bold text-[#fff]">watch</span>
          <span className="rounded-full bg-brand-hi px-1.5 text-[11px] font-bold text-[#fff]">
            this
          </span>
          <span className="text-[11px] font-bold text-[#fff]">now</span>
        </div>
      );
    case 'neon':
      return (
        <span
          className="text-[13px] font-black uppercase text-[#c3d2e0]"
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
          <span className="w-1.5 shrink-0 rounded-l bg-[#9db6cf]" />
          <div className="flex w-full items-center bg-[#000]/70 px-2 py-1">
            <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#fff]">
              The story continues
            </span>
          </div>
        </div>
      );
    case 'comic':
      return (
        <div className="-rotate-2 rounded-md border-2 border-[#000] bg-[#f2d16b] px-2 py-1 shadow-[3px_3px_0_0_#000]">
          <span className="text-[13px] font-black uppercase text-surface">
            POW!
          </span>
        </div>
      );
    case 'mono':
      return (
        <div className="rounded border border-line-strong bg-[#000]/80 px-2 py-1 font-mono text-[10px] text-fg">
          &gt; hello wor
          <span className="ml-0.5 inline-block h-3 w-1 align-middle bg-brand-hi" />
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
            className="text-[12px] font-medium text-[#fff]"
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
          <span className="text-[11px] font-medium text-fg-3">Captions</span>
          <div className="flex items-center gap-1 rounded-lg border border-line bg-surface p-0.5">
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
                className={`press rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors max-sm:min-h-9 disabled:cursor-not-allowed disabled:opacity-50 ${
                  value.enabled === option.id
                    ? 'bg-brand text-on-brand shadow-glow'
                    : 'text-fg-3 hover:text-fg'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-fg-3">Color</span>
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
                className={`press inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 transition-colors max-sm:min-h-9 disabled:cursor-not-allowed disabled:opacity-40 ${
                  active
                    ? 'border-brand bg-brand-soft'
                    : 'border-line bg-surface hover:border-line-strong'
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
                    active ? 'text-brand' : 'text-fg-3'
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
              className={`press flex flex-col gap-2 rounded-xl border p-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                active
                  ? 'border-brand bg-brand-soft shadow-glow'
                  : 'border-line bg-glass hover:border-line-strong hover:bg-surface-3'
              }`}
            >
              <div className="flex h-12 items-center justify-center overflow-hidden rounded-sm bg-matte px-1.5">
                <Swatch kind={card.swatch} />
              </div>
              <div className="min-w-0">
                <p
                  className={`text-[11px] font-semibold leading-tight ${
                    active ? 'text-brand' : 'text-fg-2'
                  }`}
                >
                  {card.label}
                </p>
                <p className="text-[10px] leading-tight text-fg-3">
                  {card.blurb}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-medium text-fg-3">Position</span>
          <div className="flex items-center gap-1 rounded-lg border border-line bg-surface p-0.5">
            {POSITIONS.map((position) => (
              <button
                key={position.id}
                type="button"
                disabled={disabled}
                onClick={() => onChange({ ...value, position: position.id })}
                className={`press rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors max-sm:min-h-9 disabled:opacity-50 ${
                  value.position === position.id
                    ? 'bg-brand text-on-brand shadow-glow'
                    : 'text-fg-3 hover:text-fg'
                }`}
              >
                {position.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] font-medium text-fg-3">Size</span>
          <div className="flex items-center gap-1 rounded-lg border border-line bg-surface p-0.5">
            {SIZES.map((size) => (
              <button
                key={size.label}
                type="button"
                disabled={disabled}
                onClick={() => onChange({ ...value, scale: size.scale })}
                className={`press h-6 w-7 rounded-md text-[11px] font-semibold transition-colors max-sm:h-9 max-sm:w-9 disabled:opacity-50 ${
                  Math.abs(value.scale - size.scale) < 0.01
                    ? 'bg-brand text-on-brand shadow-glow'
                    : 'text-fg-3 hover:text-fg'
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
