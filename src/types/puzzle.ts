import { z } from 'zod';
import {
  ASPECT_RATIOS,
  BGM_MOODS,
  ScriptLanguageSchema,
  THEMES,
  type AspectRatio,
  type BgmMood,
  type Theme,
} from './script';

export const PUZZLE_FORMATS = [
  'emoji_maths',
  'odd_one_out',
  'number_sequence',
  'trivia_mcq',
  'riddle',
] as const;

export const PUZZLE_REVEAL_MODES = ['show_answer', 'comment_answer'] as const;

export type PuzzleFormat = (typeof PUZZLE_FORMATS)[number];
export type PuzzleRevealMode = (typeof PUZZLE_REVEAL_MODES)[number];

export const MIN_THINKING_SEC = 3;
export const MAX_THINKING_SEC = 10;
export const DEFAULT_REVEAL_SEC = 2.5;
export const ROUND_INTRO_SEC = 0.8;
export const PUZZLE_END_CARD_SEC = 2.8;

export const EmojiMathsRoundSchema = z.object({
  id: z.number().int().positive(),
  format: z.literal('emoji_maths'),
  prompt: z.string().trim().min(1).default('Solve the Emoji Equation!'),
  equations: z.array(z.string().trim().min(1)).min(2).max(4),
  challenge: z.string().trim().min(1),
  answer: z.string().trim().min(1),
  explanation: z.string().trim().optional(),
  explain: z.string().trim().optional(),
});

const OddOneOutRoundBaseSchema = z.object({
  id: z.number().int().positive(),
  format: z.literal('odd_one_out'),
  prompt: z.string().trim().min(1).default('Spot the Odd One Out!'),
  gridSize: z.number().int().min(3).max(8).default(4),
  cols: z.number().int().min(3).max(8).optional(),
  rows: z.number().int().min(3).max(7).optional(),
  normalSymbol: z.string().trim().min(1),
  imposterSymbol: z.string().trim().min(1),
  imposterIndex: z.number().int().nonnegative(),
  answerLabel: z.string().trim().optional(),
  explain: z.string().trim().optional(),
});

export function getOddOneOutDimensions(round: {
  gridSize: number;
  cols?: number;
  rows?: number;
}): { cols: number; rows: number } {
  const cols = round.cols ?? round.gridSize;
  const rows = round.rows ?? Math.min(7, round.gridSize);
  return { cols, rows };
}

function validateOddOneOutBounds(
  round: {
    gridSize: number;
    cols?: number;
    rows?: number;
    imposterIndex: number;
  },
  ctx: z.RefinementCtx,
): void {
  const { cols, rows } = getOddOneOutDimensions(round);
  const totalCells = cols * rows;
  if (round.imposterIndex >= totalCells) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['imposterIndex'],
      message: `imposterIndex (${round.imposterIndex}) must be < ${totalCells} for a ${cols}x${rows} grid.`,
    });
  }
}

function validateNumberSequenceBounds(
  round: { sequence: Array<number | string>; missingIndex: number },
  ctx: z.RefinementCtx,
): void {
  if (round.missingIndex >= round.sequence.length) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['missingIndex'],
      message: `missingIndex (${round.missingIndex}) must be < sequence length (${round.sequence.length}).`,
    });
  }
}

export const OddOneOutRoundSchema = OddOneOutRoundBaseSchema.superRefine(
  validateOddOneOutBounds,
);

const NumberSequenceRoundBaseSchema = z.object({
  id: z.number().int().positive(),
  format: z.literal('number_sequence'),
  prompt: z.string().trim().min(1).default('Find the Missing Number!'),
  sequence: z.array(z.union([z.number(), z.string().trim().min(1)])).min(4).max(8),
  missingIndex: z.number().int().nonnegative(),
  answer: z.string().trim().min(1),
  hint: z.string().trim().optional(),
  explain: z.string().trim().optional(),
});

export const NumberSequenceRoundSchema = NumberSequenceRoundBaseSchema.superRefine(
  validateNumberSequenceBounds,
);

export const TriviaMcqRoundSchema = z.object({
  id: z.number().int().positive(),
  format: z.literal('trivia_mcq'),
  category: z.string().trim().min(1).optional(),
  question: z.string().trim().min(3),
  options: z.tuple([
    z.string().trim().min(1),
    z.string().trim().min(1),
    z.string().trim().min(1),
    z.string().trim().min(1),
  ]),
  correctIndex: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  explanation: z.string().trim().optional(),
  explain: z.string().trim().optional(),
});

export const RiddleRoundSchema = z.object({
  id: z.number().int().positive(),
  format: z.literal('riddle'),
  category: z.string().trim().min(1).optional(),
  prompt: z.string().trim().min(1).default('Solve the Riddle!'),
  riddle: z.string().trim().min(3),
  answer: z.string().trim().min(1),
  explain: z.string().trim().optional(),
});

export const PuzzleRoundSchema = z
  .discriminatedUnion('format', [
    EmojiMathsRoundSchema,
    OddOneOutRoundBaseSchema,
    NumberSequenceRoundBaseSchema,
    TriviaMcqRoundSchema,
    RiddleRoundSchema,
  ])
  .superRefine((round, ctx) => {
    if (round.format === 'odd_one_out') {
      validateOddOneOutBounds(round, ctx);
    } else if (round.format === 'number_sequence') {
      validateNumberSequenceBounds(round, ctx);
    }
  });

export const PuzzlePackSchema = z.object({
  language: ScriptLanguageSchema.optional(),
  title: z.string().trim().min(1).default('5-Round Brain Teaser Challenge'),
  aspectRatio: z.enum(ASPECT_RATIOS).default('9:16'),
  theme: z.enum(THEMES).default('neon'),
  bgmMood: z.enum(BGM_MOODS).default('upbeat'),
  thinkingSec: z
    .number()
    .min(MIN_THINKING_SEC)
    .max(MAX_THINKING_SEC)
    .default(5),
  revealSec: z.number().min(1.5).max(6).default(DEFAULT_REVEAL_SEC),
  revealMode: z.enum(PUZZLE_REVEAL_MODES).default('show_answer'),
  endCardText: z
    .string()
    .trim()
    .min(1)
    .default('Drop your score in the comments!'),
  rounds: z.array(PuzzleRoundSchema).min(1).max(20),
});

export type EmojiMathsRound = z.infer<typeof EmojiMathsRoundSchema>;
export type OddOneOutRound = z.infer<typeof OddOneOutRoundSchema>;
export type NumberSequenceRound = z.infer<typeof NumberSequenceRoundSchema>;
export type TriviaMcqRound = z.infer<typeof TriviaMcqRoundSchema>;
export type RiddleRound = z.infer<typeof RiddleRoundSchema>;
export type PuzzleRound = z.infer<typeof PuzzleRoundSchema>;
export type PuzzlePack = z.infer<typeof PuzzlePackSchema>;

export interface TimedPuzzleRound {
  round: PuzzleRound;
  roundIndex: number;
  startSec: number;
  introSec: number;
  thinkingStartSec: number;
  thinkingSec: number;
  revealStartSec: number;
  revealSec: number;
  endSec: number;
}

export interface PuzzleTimeline {
  rounds: TimedPuzzleRound[];
  roundsEndSec: number;
  endCardStartSec: number;
  endCardDurationSec: number;
  totalDurationSec: number;
}

export type PuzzleSettingsPatch = {
  aspectRatio?: AspectRatio;
  theme?: Theme;
  bgmMood?: BgmMood;
  thinkingSec?: number;
  revealMode?: PuzzleRevealMode;
};
