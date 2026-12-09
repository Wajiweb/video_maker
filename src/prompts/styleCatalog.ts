import {
  CORE_VISUAL_STYLES,
  VISUAL_STYLES,
  type Theme,
  type VisualStyle,
} from '../types/script';

export interface StyleCardInfo {
  label: string;
  blurb: string;
  bestFor: string;
  theme: Theme;
  flagship?: boolean;
}

export const STYLE_LABELS: Record<VisualStyle, string> = {
  flat_vector: 'Flat Vector (Explainer)',
  comic: 'Comic / 2-Char Twist',
  paper_cutout: 'Paper Cutout (7-Beat Truth)',
  horror: 'Horror / Thriller (Story / Rules / POV)',
  chalkboard: 'Chalkboard (Teacher Slate)',
  glow_sketch: 'Glow Sketch (Dark Gold Neon)',
  pixel_art: 'Pixel Art (8-Bit / 16-Bit RPG)',
  mythology: 'Mythology (Puranic / Epic)',
  story_ai: 'Story AI (Cloudflare Flux Images)',
  whiteboard_sketch: 'Whiteboard Sketch (Marker)',
  stick_figure: 'Stickman Animation (Viral Flagship)',
  neon_cyber: 'Neon Cyber (Synthwave)',
};

export const THEME_LABELS: Record<Theme, string> = {
  dark_gold: 'Dark Gold',
  neon: 'Neon Cyber',
  clean_light: 'Clean Light',
};

export const STYLE_CATALOG: Record<VisualStyle, StyleCardInfo> = {
  flat_vector: {
    label: STYLE_LABELS.flat_vector,
    blurb: 'Bold geometric shapes, one subject per frame, no faces to animate.',
    bestFor: 'Product, finance and how-it-works explainers.',
    theme: 'clean_light',
  },
  comic: {
    label: STYLE_LABELS.comic,
    blurb: 'Inked panels, halftone shading and a two-character punchline.',
    bestFor: 'Dialogue-driven twists and moral stories.',
    theme: 'dark_gold',
  },
  paper_cutout: {
    label: STYLE_LABELS.paper_cutout,
    blurb: 'Layered cut-paper shapes stacked on a lit board.',
    bestFor: 'Quiet, tactile truth-bomb and motivation pieces.',
    theme: 'clean_light',
  },
  horror: {
    label: STYLE_LABELS.horror,
    blurb: 'Low-key lighting and grain, with a palette that drains as tension rises.',
    bestFor: 'Scary stories, rules creepypastas and POV dread.',
    theme: 'dark_gold',
  },
  chalkboard: {
    label: STYLE_LABELS.chalkboard,
    blurb: 'Dust-chalk strokes and diagrams drawn onto slate frame by frame.',
    bestFor: 'Lessons, formulas and classroom authority.',
    theme: 'dark_gold',
  },
  glow_sketch: {
    label: STYLE_LABELS.glow_sketch,
    blurb: 'Hand-drawn lines with a neon bloom on a black field.',
    bestFor: 'Late-night tech, money and mystery hooks.',
    theme: 'neon',
  },
  pixel_art: {
    label: STYLE_LABELS.pixel_art,
    blurb: 'Chunky pixels, a limited palette and sprite-style walk cycles.',
    bestFor: 'Gaming, retro nostalgia and quest framing.',
    theme: 'neon',
  },
  mythology: {
    label: STYLE_LABELS.mythology,
    blurb: 'Gilded temple ornament, large silhouettes and epic scale.',
    bestFor: 'Epics, legends and divine-consequence stories.',
    theme: 'dark_gold',
  },
  story_ai: {
    label: STYLE_LABELS.story_ai,
    blurb: 'One generated still per scene instead of procedural drawing; needs an AI key.',
    bestFor: 'Cinematic realism when you want painted imagery.',
    theme: 'dark_gold',
  },
  whiteboard_sketch: {
    label: STYLE_LABELS.whiteboard_sketch,
    blurb: 'Marker-on-white line drawing with a time-lapse, hand-free feel.',
    bestFor: 'Idea teardowns read under a steady voiceover.',
    theme: 'clean_light',
  },
  stick_figure: {
    label: STYLE_LABELS.stick_figure,
    blurb: '12fps ink boil, expressive faces, fight / dodge / shrug poses, Comic Burst captions.',
    bestFor: 'High-retention viral hooks; the default for Shorts.',
    theme: 'dark_gold',
    flagship: true,
  },
  neon_cyber: {
    label: STYLE_LABELS.neon_cyber,
    blurb: 'Grid horizons, chrome type and saturated magenta-cyan light.',
    bestFor: 'Tech, AI-future and synthwave energy.',
    theme: 'neon',
  },
};

export type StyleGroupId = 'core' | 'compat';

export interface StyleGroup {
  id: StyleGroupId;
  title: string;
  note: string;
  styles: VisualStyle[];
}

const COMPAT_STYLES: VisualStyle[] = VISUAL_STYLES.filter(
  (style) => !(CORE_VISUAL_STYLES as readonly VisualStyle[]).includes(style),
);

export const STYLE_GROUPS: StyleGroup[] = [
  {
    id: 'core',
    title: '8 core OpenGen styles',
    note: 'Drawn 100% in the browser, no image key needed.',
    styles: [...CORE_VISUAL_STYLES],
  },
  {
    id: 'compat',
    title: 'AI images & legacy presets',
    note: 'Older preset names, plus the generated-still mode.',
    styles: COMPAT_STYLES,
  },
];
