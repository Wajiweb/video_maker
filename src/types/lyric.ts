import { z } from 'zod';
import { ASPECT_RATIOS } from './script';

export const LYRIC_THEMES = [
  'neon_night',
  'golden_sunset',
  'minimal_dark',
  'cyber_pulse',
  'warm_vinyl',
] as const;

export const LyricThemeSchema = z.enum(LYRIC_THEMES, {
  errorMap: () => ({
    message: `theme must be one of: ${LYRIC_THEMES.join(', ')}.`,
  }),
});

export const LyricLineSchema = z.object({
  id: z.number().int().positive(),
  text: z.string().trim().min(1, 'Lyric line text cannot be empty.'),
  startSec: z.number().finite().nonnegative(),
  endSec: z.number().finite().nonnegative(),
  isHighlight: z.boolean().optional(),
});

export const LyricProjectSchema = z.object({
  title: z.string().trim().min(1, 'Lyric project title cannot be empty.'),
  artist: z.string().trim().optional(),
  aspectRatio: z.enum(ASPECT_RATIOS, {
    errorMap: () => ({
      message: `aspectRatio must be one of: ${ASPECT_RATIOS.join(', ')}.`,
    }),
  }),
  theme: LyricThemeSchema,
  songDurationSec: z.number().finite().positive(),
  fps: z.literal(30),
  syncOffsetSec: z.number().finite().min(-10).max(10).optional(),
  lines: z
    .array(LyricLineSchema)
    .min(1, 'Lyric project must include at least 1 line.'),
});

export type LyricTheme = (typeof LYRIC_THEMES)[number];
export type LyricLine = z.infer<typeof LyricLineSchema>;
export type LyricProject = z.infer<typeof LyricProjectSchema>;
