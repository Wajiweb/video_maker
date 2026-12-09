import type { CaptionPosition, CaptionSettings, CaptionStyle } from '../types/script';

interface CaptionStylePickerProps {
  value: CaptionSettings;
  onChange: (next: CaptionSettings) => void;
  disabled?: boolean;
}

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
            className="text-[13px] font-black uppercase tracking-tight text-amber-300"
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
          <span className="rounded-full bg-amber-400 px-1.5 text-[11px] font-bold text-zinc-950">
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
          <span className="text-[13px] font-black uppercase text-zinc-900">
            POW!
          </span>
        </div>
      );
    case 'mono':
      return (
        <div className="rounded border border-zinc-600/70 bg-black/80 px-2 py-1 font-mono text-[10px] text-zinc-100">
          &gt; hello wor
          <span className="ml-0.5 inline-block h-3 w-1 align-middle bg-amber-400" />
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
}: CaptionStylePickerProps) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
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
                  ? 'border-amber-500 bg-amber-500/10'
                  : 'border-zinc-800 bg-zinc-950/70 hover:border-zinc-600'
              }`}
            >
              <div className="flex h-12 items-center justify-center overflow-hidden rounded-lg bg-gradient-to-br from-zinc-800 to-zinc-950 px-1.5">
                <Swatch kind={card.swatch} />
              </div>
              <div className="min-w-0">
                <p
                  className={`truncate text-[11px] font-semibold ${
                    active ? 'text-amber-200' : 'text-zinc-200'
                  }`}
                >
                  {card.label}
                </p>
                <p className="text-[10px] leading-tight text-zinc-500">
                  {card.blurb}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-medium text-zinc-400">Position</span>
          <div className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 p-0.5">
            {POSITIONS.map((position) => (
              <button
                key={position.id}
                type="button"
                disabled={disabled}
                onClick={() => onChange({ ...value, position: position.id })}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                  value.position === position.id
                    ? 'bg-amber-500 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {position.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] font-medium text-zinc-400">Size</span>
          <div className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 p-0.5">
            {SIZES.map((size) => (
              <button
                key={size.label}
                type="button"
                disabled={disabled}
                onClick={() => onChange({ ...value, scale: size.scale })}
                className={`h-6 w-7 rounded-md text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                  Math.abs(value.scale - size.scale) < 0.01
                    ? 'bg-amber-500 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-100'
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
