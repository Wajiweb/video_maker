import bangersUrl from '@fontsource/bangers/files/bangers-latin-400-normal.woff2?url';
import creepsterUrl from '@fontsource/creepster/files/creepster-latin-400-normal.woff2?url';
import montserrat800Url from '@fontsource/montserrat/files/montserrat-latin-800-normal.woff2?url';
import montserrat900Url from '@fontsource/montserrat/files/montserrat-latin-900-normal.woff2?url';
import patrickHandUrl from '@fontsource/patrick-hand/files/patrick-hand-latin-400-normal.woff2?url';
import type { VisualStyle } from '../types/script';

export const STUDIO_FONT_FAMILIES = {
  montserrat: '"StudioMontserrat"',
  bangers: '"StudioBangers"',
  creepster: '"StudioCreepster"',
  patrickHand: '"StudioPatrickHand"',
} as const;

const FONT_FALLBACK_STACK =
  'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

interface FontFaceSetLike {
  add(fontFace: FontFace): void;
}

const BUNDLED_FONT_SPECS: Array<{
  family: string;
  url: string;
  descriptors?: FontFaceDescriptors;
}> = [
  {
    family: 'StudioMontserrat',
    url: montserrat800Url,
    descriptors: { weight: '800', style: 'normal' },
  },
  {
    family: 'StudioMontserrat',
    url: montserrat900Url,
    descriptors: { weight: '900', style: 'normal' },
  },
  {
    family: 'StudioBangers',
    url: bangersUrl,
    descriptors: { weight: '400', style: 'normal' },
  },
  {
    family: 'StudioCreepster',
    url: creepsterUrl,
    descriptors: { weight: '400', style: 'normal' },
  },
  {
    family: 'StudioPatrickHand',
    url: patrickHandUrl,
    descriptors: { weight: '400', style: 'normal' },
  },
];

let fontsLoadPromise: Promise<void> | null = null;

function resolveTargetFontSet(): FontFaceSetLike | null {
  if (typeof document !== 'undefined' && document.fonts) {
    return document.fonts as unknown as FontFaceSetLike;
  }
  if (typeof self !== 'undefined' && 'fonts' in self) {
    return (self as unknown as { fonts?: FontFaceSetLike }).fonts ?? null;
  }
  return null;
}

/**
 * Loads bundled .woff2 studio fonts into `document.fonts` (main thread)
 * or `self.fonts` (Web Worker) prior to rendering frame 0.
 */
export function ensureStudioFontsLoaded(): Promise<void> {
  if (fontsLoadPromise) {
    return fontsLoadPromise;
  }

  if (typeof FontFace === 'undefined') {
    fontsLoadPromise = Promise.resolve();
    return fontsLoadPromise;
  }

  const targetFontSet = resolveTargetFontSet();
  if (!targetFontSet) {
    fontsLoadPromise = Promise.resolve();
    return fontsLoadPromise;
  }

  fontsLoadPromise = Promise.all(
    BUNDLED_FONT_SPECS.map(async (spec) => {
      const face = new FontFace(
        spec.family,
        `url(${spec.url})`,
        spec.descriptors,
      );
      const loaded = await face.load();
      targetFontSet.add(loaded);
    }),
  )
    .then(() => undefined)
    .catch((err) => {
      // Allow retry if transient font fetch failed
      fontsLoadPromise = null;
      throw err;
    });

  return fontsLoadPromise;
}

export function getStyleHeadingFont(
  style: VisualStyle,
  sizePx: number,
): string {
  switch (style) {
    case 'comic':
      return `${sizePx}px ${STUDIO_FONT_FAMILIES.bangers}, ${STUDIO_FONT_FAMILIES.montserrat}, ${FONT_FALLBACK_STACK}`;
    case 'horror':
      return `${sizePx}px ${STUDIO_FONT_FAMILIES.creepster}, ${STUDIO_FONT_FAMILIES.montserrat}, ${FONT_FALLBACK_STACK}`;
    case 'whiteboard_sketch':
    case 'stick_figure':
    case 'chalkboard':
      return `700 ${sizePx}px ${STUDIO_FONT_FAMILIES.patrickHand}, ${STUDIO_FONT_FAMILIES.montserrat}, ${FONT_FALLBACK_STACK}`;
    case 'pixel_art':
      return `900 ${sizePx}px "Courier New", ui-monospace, ${STUDIO_FONT_FAMILIES.montserrat}, ${FONT_FALLBACK_STACK}`;
    default:
      return `900 ${sizePx}px ${STUDIO_FONT_FAMILIES.montserrat}, ${FONT_FALLBACK_STACK}`;
  }
}

export function getStyleCaptionFont(
  style: VisualStyle,
  sizePx: number,
): string {
  if (
    style === 'whiteboard_sketch' ||
    style === 'stick_figure' ||
    style === 'chalkboard'
  ) {
    return `900 ${sizePx}px ${STUDIO_FONT_FAMILIES.montserrat}, ${STUDIO_FONT_FAMILIES.patrickHand}, ${FONT_FALLBACK_STACK}`;
  }
  if (style === 'pixel_art') {
    return `900 ${sizePx}px "Courier New", ui-monospace, ${STUDIO_FONT_FAMILIES.montserrat}, ${FONT_FALLBACK_STACK}`;
  }
  return `900 ${sizePx}px ${STUDIO_FONT_FAMILIES.montserrat}, ${FONT_FALLBACK_STACK}`;
}

export function getStyleSpeechBubbleFont(
  style: VisualStyle,
  sizePx: number,
): string {
  if (style === 'comic') {
    return `${sizePx}px ${STUDIO_FONT_FAMILIES.bangers}, ${FONT_FALLBACK_STACK}`;
  }
  if (style === 'horror') {
    return `${sizePx}px ${STUDIO_FONT_FAMILIES.creepster}, ${FONT_FALLBACK_STACK}`;
  }
  if (style === 'pixel_art') {
    return `800 ${sizePx}px "Courier New", ui-monospace, ${STUDIO_FONT_FAMILIES.montserrat}, ${FONT_FALLBACK_STACK}`;
  }
  return `700 ${sizePx}px ${STUDIO_FONT_FAMILIES.patrickHand}, ${STUDIO_FONT_FAMILIES.montserrat}, ${FONT_FALLBACK_STACK}`;
}

const EMOJI_FONT_STACK =
  '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji"';

export function getPuzzleTextFont(
  sizePx: number,
  weight: 700 | 800 | 900 = 800,
): string {
  return `${weight} ${sizePx}px ${STUDIO_FONT_FAMILIES.montserrat}, ${EMOJI_FONT_STACK}, ${FONT_FALLBACK_STACK}`;
}

const SCRIPT_FALLBACK_STACK =
  '"Noto Sans Devanagari", "Noto Sans Arabic", "Noto Nastaliq Urdu", "Segoe UI", "Arial Unicode MS", ' +
  FONT_FALLBACK_STACK;

/**
 * Lyric typography stack: bundled Montserrat for Latin, with Devanagari and
 * Perso-Arabic fallbacks so Hindi and Urdu glyphs shape cleanly.
 */
export function getLyricFont(
  sizePx: number,
  weight: 700 | 800 | 900 = 800,
): string {
  return `${weight} ${sizePx}px ${STUDIO_FONT_FAMILIES.montserrat}, ${SCRIPT_FALLBACK_STACK}`;
}
