import type { CaptionColorPreset, Theme } from '../types/script';

export interface ThemePalette {
  bg: string;
  accent: string;
  accentSecondary: string;
  cardBg: string;
  cardBorder: string;
  captionText: string;
  captionActive: string;
  captionStroke: string;
  hookBadgeText: string;
}

export const THEME_PALETTES: Record<Theme, ThemePalette> = {
  dark_gold: {
    bg: '#09090b',
    accent: '#f59e0b',
    accentSecondary: '#fef3c7',
    cardBg: 'rgba(12, 12, 16, 0.84)',
    cardBorder: 'rgba(245, 158, 11, 0.65)',
    captionText: '#ffffff',
    captionActive: '#fbbf24',
    captionStroke: '#09090b',
    hookBadgeText: '#09090b',
  },
  neon: {
    bg: '#050816',
    accent: '#22d3ee',
    accentSecondary: '#f472b6',
    cardBg: 'rgba(9, 13, 32, 0.84)',
    cardBorder: 'rgba(34, 211, 238, 0.72)',
    captionText: '#f8fafc',
    captionActive: '#22d3ee',
    captionStroke: '#030712',
    hookBadgeText: '#030712',
  },
  clean_light: {
    bg: '#f4f4f5',
    accent: '#2563eb',
    accentSecondary: '#f59e0b',
    cardBg: 'rgba(255, 255, 255, 0.90)',
    cardBorder: 'rgba(37, 99, 235, 0.55)',
    captionText: '#ffffff',
    captionActive: '#fde047',
    captionStroke: '#18181b',
    hookBadgeText: '#ffffff',
  },
};

export interface CaptionColorSet {
  text: string;
  active: string;
  stroke: string;
  accent: string;
}

const PRESET_COLORS: Record<Exclude<CaptionColorPreset, 'theme'>, CaptionColorSet> = {
  ink_on_paper: {
    text: '#14110f',
    active: '#d9480f',
    stroke: '#faf8f5',
    accent: '#d9480f',
  },
  paper_on_ink: {
    text: '#faf8f5',
    active: '#d9480f',
    stroke: '#14110f',
    accent: '#d9480f',
  },
  vermilion_pop: {
    text: '#ffffff',
    active: '#d9480f',
    stroke: '#14110f',
    accent: '#fbe9e1',
  },
  highlighter: {
    text: '#ffffff',
    active: '#fde047',
    stroke: '#14110f',
    accent: '#fde047',
  },
  blueprint: {
    text: '#e0f2fe',
    active: '#38bdf8',
    stroke: '#0c4a6e',
    accent: '#38bdf8',
  },
  mono_white: {
    text: '#ffffff',
    active: '#ffffff',
    stroke: '#000000',
    accent: '#ffffff',
  },
};

/**
 * Resolves the four caption colors for a preset. The `theme` preset is
 * byte-identical to the theme palette so existing projects keep their look.
 */
export function resolveCaptionColors(
  preset: CaptionColorPreset,
  theme: Theme,
): CaptionColorSet {
  const palette = THEME_PALETTES[theme];
  if (preset === 'theme') {
    return {
      text: palette.captionText,
      active: palette.captionActive,
      stroke: palette.captionStroke,
      accent: palette.accent,
    };
  }
  return { ...PRESET_COLORS[preset] };
}
