import type { TimedSfxEvent } from '../audio/mixer';
import {
  DEFAULT_REVEAL_SEC,
  MAX_THINKING_SEC,
  MIN_THINKING_SEC,
  PUZZLE_END_CARD_SEC,
  PuzzlePackSchema,
  ROUND_INTRO_SEC,
  type EmojiMathsRound,
  type NumberSequenceRound,
  type OddOneOutRound,
  type PuzzlePack,
  type PuzzleRevealMode,
  type PuzzleRound,
  type PuzzleTimeline,
  type RiddleRound,
  type TimedPuzzleRound,
  type TriviaMcqRound,
} from '../types/puzzle';
import type { AspectRatio, BgmMood, Theme } from '../types/script';
import { formatZodErrors, stripJsonFencesAndNoise } from '../utils/scriptParser';

const EMOJI_MATHS_BANK: Omit<EmojiMathsRound, 'id'>[] = [
  {
    format: 'emoji_maths',
    prompt: 'Solve the Emoji Equation!',
    equations: ['🍎 + 🍎 + 🍎 = 30', '🍎 + 🍌 + 🍌 = 18', '🍌 - 🥥 = 2'],
    challenge: '🍎 + 🍌 × 🥥 = ?',
    answer: '18',
    explanation: '🍎=10, 🍌=4, 🥥=2 → 10 + 4 × 2 = 18',
  },
  {
    format: 'emoji_maths',
    prompt: 'Crack the Diner Code!',
    equations: ['🍕 + 🍕 = 24', '🍕 + 🍔 + 🍔 = 22', '🍔 + 🍟 = 9'],
    challenge: '🍔 × 🍟 + 🍕 = ?',
    answer: '32',
    explanation: '🍕=12, 🍔=5, 🍟=4 → 5 × 4 + 12 = 32',
  },
  {
    format: 'emoji_maths',
    prompt: 'Space Math Challenge!',
    equations: ['🚀 + 🚀 + 🚀 = 27', '🚀 + 🪐 = 16', '🪐 - ⭐ = 3'],
    challenge: '🚀 × ⭐ - 🪐 = ?',
    answer: '29',
    explanation: '🚀=9, 🪐=7, ⭐=4 → 9 × 4 - 7 = 29',
  },
  {
    format: 'emoji_maths',
    prompt: 'Vault Math Puzzle!',
    equations: ['💎 + 💎 = 16', '💎 × 👑 = 40', '👑 + 🔑 + 🔑 = 11'],
    challenge: '💎 + 👑 × 🔑 = ?',
    answer: '23',
    explanation: '💎=8, 👑=5, 🔑=3 → 8 + 5 × 3 = 23',
  },
];

const ODD_ONE_OUT_BANK: Omit<OddOneOutRound, 'id'>[] = [
  {
    format: 'odd_one_out',
    prompt: 'Find the Unlocked Padlock!',
    gridSize: 4,
    normalSymbol: '🔒',
    imposterSymbol: '🔓',
    imposterIndex: 10,
    answerLabel: 'Row 3, Col 3',
  },
  {
    format: 'odd_one_out',
    prompt: 'Spot the Subtle Imposter!',
    gridSize: 5,
    normalSymbol: '😀',
    imposterSymbol: '😃',
    imposterIndex: 18,
    answerLabel: 'Row 4, Col 4',
  },
  {
    format: 'odd_one_out',
    prompt: 'Find the Different Icon!',
    gridSize: 4,
    normalSymbol: '🧭',
    imposterSymbol: '⏰',
    imposterIndex: 6,
    answerLabel: 'Row 2, Col 3',
  },
  {
    format: 'odd_one_out',
    prompt: 'Spot the Waxing Moon!',
    gridSize: 5,
    normalSymbol: '🌕',
    imposterSymbol: '🌖',
    imposterIndex: 11,
    answerLabel: 'Row 3, Col 2',
  },
];

const NUMBER_SEQUENCE_BANK: Omit<NumberSequenceRound, 'id'>[] = [
  {
    format: 'number_sequence',
    prompt: 'What Number Comes Next?',
    sequence: [2, 6, 12, 20, 30, '?'],
    missingIndex: 5,
    answer: '42',
    hint: 'Differences increase by +2 each step (+4, +6, +8, +10, +12)',
  },
  {
    format: 'number_sequence',
    prompt: 'Fill the Missing Slot!',
    sequence: [3, 9, 27, '?', 243],
    missingIndex: 3,
    answer: '81',
    hint: 'Multiply the previous number by 3',
  },
  {
    format: 'number_sequence',
    prompt: 'Complete the Classic Pattern!',
    sequence: [1, 1, 2, 3, 5, 8, '?'],
    missingIndex: 6,
    answer: '13',
    hint: 'Fibonacci: each term is the sum of the two before it',
  },
  {
    format: 'number_sequence',
    prompt: 'Find the Hidden Number!',
    sequence: [100, 93, 86, 79, '?', 65],
    missingIndex: 4,
    answer: '72',
    hint: 'Subtract 7 at each step',
  },
];

const TRIVIA_MCQ_BANK: Omit<TriviaMcqRound, 'id'>[] = [
  {
    format: 'trivia_mcq',
    category: 'SPACE',
    question: 'Which planet in our solar system has the most moons?',
    options: ['Jupiter', 'Saturn', 'Uranus', 'Neptune'],
    correctIndex: 1,
    explanation: 'Saturn leads with over 140 confirmed moons.',
  },
  {
    format: 'trivia_mcq',
    category: 'SCIENCE',
    question: 'Which gas makes up ~78% of Earth’s atmosphere?',
    options: ['Oxygen', 'Carbon Dioxide', 'Nitrogen', 'Argon'],
    correctIndex: 2,
    explanation: 'Earth’s air is roughly 78% Nitrogen and 21% Oxygen.',
  },
  {
    format: 'trivia_mcq',
    category: 'GEOGRAPHY',
    question: 'Which country has the longest coastline in the world?',
    options: ['Russia', 'Indonesia', 'Australia', 'Canada'],
    correctIndex: 3,
    explanation: 'Canada’s coastline spans over 202,000 kilometers.',
  },
  {
    format: 'trivia_mcq',
    category: 'LOGIC',
    question: 'What is the only even prime number?',
    options: ['0', '2', '4', '6'],
    correctIndex: 1,
    explanation: '2 is only divisible by 1 and itself.',
  },
  {
    format: 'trivia_mcq',
    category: 'TECH',
    question: 'In binary, what decimal number does 1010 represent?',
    options: ['8', '10', '12', '14'],
    correctIndex: 1,
    explanation: '8 + 0 + 2 + 0 = 10.',
  },
  {
    format: 'trivia_mcq',
    category: 'NATURE',
    question: 'Which mammal is capable of true sustained flight?',
    options: ['Flying Squirrel', 'Sugar Glider', 'Bat', 'Colugo'],
    correctIndex: 2,
    explanation: 'Bats are the only mammals capable of true powered flight.',
  },
];

const RIDDLE_BANK: Omit<RiddleRound, 'id'>[] = [
  {
    format: 'riddle',
    category: 'RIDDLE',
    prompt: 'Solve This Viral Riddle!',
    riddle: 'I speak without a mouth and hear without ears. I have nobody, but I come alive with wind. What am I?',
    answer: 'AN ECHO',
    explain: 'An echo bounces sound back on the wind without a body.',
  },
  {
    format: 'riddle',
    category: 'RIDDLE',
    prompt: 'Crack the Lateral Riddle!',
    riddle: 'I have cities, but no houses. I have mountains, but no trees. I have water, but no fish. What am I?',
    answer: 'A MAP',
    explain: 'A map draws cities, mountains, and oceans on paper.',
  },
  {
    format: 'riddle',
    category: 'RIDDLE',
    prompt: 'Can You Guess This One?',
    riddle: 'The more of me there is, the less you can see. What am I?',
    answer: 'DARKNESS',
    explain: 'More darkness hides everything around you.',
  },
  {
    format: 'riddle',
    category: 'RIDDLE',
    prompt: 'Brain Teaser Riddle!',
    riddle: 'What has keys that open no locks, space without a room, and lets you enter yet stay outside?',
    answer: 'A KEYBOARD',
    explain: 'A keyboard has keys, a Space bar, and an Enter key.',
  },
];

export interface GenerateBuiltInPackOptions {
  aspectRatio?: AspectRatio;
  theme?: Theme;
  bgmMood?: BgmMood;
  thinkingSec?: number;
  revealMode?: PuzzleRevealMode;
  variantIndex?: number;
}

export function clampThinkingSec(seconds: number): number {
  if (!Number.isFinite(seconds)) return 5;
  return Math.min(MAX_THINKING_SEC, Math.max(MIN_THINKING_SEC, Math.round(seconds)));
}

/**
 * Generates a ready-to-render 5-round viral puzzle pack (zero LLM/API calls)
 * covering all 5 supported puzzle formats (odd_one_out, emoji_maths, trivia_mcq, number_sequence, riddle).
 */
export function generateBuiltInFiveRoundPack(
  options: GenerateBuiltInPackOptions = {},
): PuzzlePack {
  const {
    aspectRatio = '9:16',
    theme = 'neon',
    bgmMood = 'upbeat',
    thinkingSec = 5,
    revealMode = 'show_answer',
    variantIndex = 0,
  } = options;

  const v = Math.abs(Math.floor(variantIndex));
  const emojiRound = EMOJI_MATHS_BANK[v % EMOJI_MATHS_BANK.length];
  const oddRound = ODD_ONE_OUT_BANK[v % ODD_ONE_OUT_BANK.length];
  const seqRound = NUMBER_SEQUENCE_BANK[v % NUMBER_SEQUENCE_BANK.length];
  const triviaRound = TRIVIA_MCQ_BANK[v % TRIVIA_MCQ_BANK.length];
  const riddleRound = RIDDLE_BANK[v % RIDDLE_BANK.length];

  const rounds: PuzzleRound[] = [
    { ...oddRound, id: 1 },
    { ...emojiRound, id: 2 },
    { ...triviaRound, id: 3 },
    { ...seqRound, id: 4 },
    { ...riddleRound, id: 5 },
  ];

  const titles = [
    'Can You Beat All 5 Brain Teasers?',
    '97% Fail Round 4 — Test Your IQ!',
    '5-Round Viral Quiz & Logic Challenge',
    'Genius Check: 5 Puzzles in 45 Seconds',
  ];

  return {
    title: titles[v % titles.length],
    aspectRatio,
    theme,
    bgmMood,
    thinkingSec: clampThinkingSec(thinkingSec),
    revealSec: DEFAULT_REVEAL_SEC,
    revealMode,
    endCardText: 'Drop your score in the comments!',
    rounds,
  };
}

/**
 * Computes deterministic round timestamps and total duration (rounds + end card).
 */
export function computePuzzleTimeline(
  pack: PuzzlePack,
  minTotalDurationSec = 0,
): PuzzleTimeline {
  const thinkingSec = clampThinkingSec(pack.thinkingSec);
  const revealSec = Math.max(1.5, pack.revealSec ?? DEFAULT_REVEAL_SEC);
  const introSec = ROUND_INTRO_SEC;

  const timedRounds: TimedPuzzleRound[] = [];
  let cursor = 0;

  pack.rounds.forEach((round, idx) => {
    const startSec = cursor;
    const thinkingStartSec = startSec + introSec;
    const revealStartSec = thinkingStartSec + thinkingSec;
    const endSec = revealStartSec + revealSec;

    timedRounds.push({
      round,
      roundIndex: idx,
      startSec,
      introSec,
      thinkingStartSec,
      thinkingSec,
      revealStartSec,
      revealSec,
      endSec,
    });

    cursor = endSec;
  });

  const roundsEndSec = cursor;
  const naturalTotal = roundsEndSec + PUZZLE_END_CARD_SEC;
  const totalDurationSec = Math.max(naturalTotal, minTotalDurationSec);

  return {
    rounds: timedRounds,
    roundsEndSec,
    endCardStartSec: roundsEndSec,
    endCardDurationSec: Math.max(
      PUZZLE_END_CARD_SEC,
      totalDurationSec - roundsEndSec,
    ),
    totalDurationSec,
  };
}

/**
 * Builds deterministic SFX trigger timestamps for a puzzle pack timeline.
 */
export function buildPuzzleSfxEvents(
  timeline: PuzzleTimeline,
  revealMode: PuzzleRevealMode,
): TimedSfxEvent[] {
  const events: TimedSfxEvent[] = [];

  for (const r of timeline.rounds) {
    if (r.roundIndex === 0) {
      events.push({ sfx: 'pop', startSec: 0.04 });
    } else {
      events.push({ sfx: 'whoosh', startSec: r.startSec });
    }

    const totalTicks = Math.floor(r.thinkingSec);
    for (let sec = 0; sec < totalTicks; sec += 1) {
      events.push({
        sfx: 'tick',
        startSec: r.thinkingStartSec + sec,
      });
    }

    events.push({
      sfx: revealMode === 'show_answer' ? 'ding' : 'pop',
      startSec: r.revealStartSec,
    });
  }

  if (timeline.rounds.length > 0) {
    events.push({
      sfx: 'ding',
      startSec: timeline.endCardStartSec,
    });
  }

  return events;
}

export type ParsePuzzlePackResult =
  | { ok: true; pack: PuzzlePack }
  | { ok: false; errors: string[] };

const FORMAT_ALIASES: Record<string, PuzzleRound['format']> = {
  emoji_maths: 'emoji_maths',
  emoji_math: 'emoji_maths',
  'emoji-math': 'emoji_maths',
  'emoji-maths': 'emoji_maths',
  odd_one_out: 'odd_one_out',
  'odd-one-out': 'odd_one_out',
  number_sequence: 'number_sequence',
  'number-sequence': 'number_sequence',
  pattern: 'number_sequence',
  trivia_mcq: 'trivia_mcq',
  'trivia-mcq': 'trivia_mcq',
  mcq: 'trivia_mcq',
  riddle: 'riddle',
};

function normalizeRawPuzzleRound(rawRound: unknown, idx: number): unknown {
  if (!rawRound || typeof rawRound !== 'object') {
    return rawRound;
  }
  const src = { ...(rawRound as Record<string, unknown>) };

  const rawFormat =
    typeof src.format === 'string'
      ? src.format
      : typeof src.type === 'string'
        ? src.type
        : '';
  const mappedFormat = FORMAT_ALIASES[rawFormat.trim().toLowerCase()];
  if (mappedFormat) {
    src.format = mappedFormat;
  }

  if (typeof src.id !== 'number') {
    src.id = idx + 1;
  }

  // Normalize optional `grid: [cols, rows]` on odd_one_out
  if (src.format === 'odd_one_out') {
    if (Array.isArray(src.grid) && src.grid.length >= 2) {
      const c = Number(src.grid[0]);
      const r = Number(src.grid[1]);
      if (Number.isFinite(c) && src.cols === undefined) src.cols = c;
      if (Number.isFinite(r) && src.rows === undefined) src.rows = r;
      if (Number.isFinite(c) && src.gridSize === undefined) src.gridSize = c;
    }
    if (src.imposterIndex === undefined && typeof src.answer === 'number') {
      src.imposterIndex = src.answer;
    }
  }

  // Normalize `question` alias onto `riddle` for riddle format
  if (
    src.format === 'riddle' &&
    src.riddle === undefined &&
    typeof src.question === 'string'
  ) {
    src.riddle = src.question;
  }

  return src;
}

function normalizeRawPuzzlePayload(rawData: unknown): unknown {
  if (!rawData || typeof rawData !== 'object' || Array.isArray(rawData)) {
    return rawData;
  }
  const obj = { ...(rawData as Record<string, unknown>) };

  // Map short `"reveal": "show" | "comment"` alias -> `revealMode`
  if (obj.revealMode === undefined && typeof obj.reveal === 'string') {
    const rev = obj.reveal.trim().toLowerCase();
    if (rev === 'show' || rev === 'show_answer') {
      obj.revealMode = 'show_answer';
    } else if (rev === 'comment' || rev === 'comment_answer') {
      obj.revealMode = 'comment_answer';
    }
  }

  const rawList = Array.isArray(obj.rounds)
    ? obj.rounds
    : Array.isArray(obj.puzzles)
      ? obj.puzzles
      : null;

  if (rawList) {
    obj.rounds = rawList.map((item, idx) => normalizeRawPuzzleRound(item, idx));
  }

  return obj;
}

export function parsePuzzlePackJson(raw: string): ParsePuzzlePackResult {
  const cleaned = stripJsonFencesAndNoise(raw);
  if (!cleaned) {
    return {
      ok: false,
      errors: ['Input is empty. Paste a Puzzle Pack JSON payload.'],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    return {
      ok: false,
      errors: [
        `JSON syntax error: ${err instanceof Error ? err.message : 'Invalid JSON'}`,
      ],
    };
  }

  const normalized = normalizeRawPuzzlePayload(parsed);
  const validated = PuzzlePackSchema.safeParse(normalized);
  if (!validated.success) {
    return {
      ok: false,
      errors: formatZodErrors(validated.error),
    };
  }

  return { ok: true, pack: validated.data };
}

export interface CustomPuzzlePromptInput {
  topic: string;
  aspectRatio: AspectRatio;
  theme: Theme;
  bgmMood: BgmMood;
  thinkingSec: number;
  revealMode: PuzzleRevealMode;
  roundCount?: number;
}

export function buildCustomPuzzlePrompt(input: CustomPuzzlePromptInput): string {
  const topic = input.topic.trim() || 'Brain Teasers, Visual Logic, and Fun Trivia';
  const count = Math.max(3, Math.min(10, Math.round(input.roundCount ?? 5)));
  const thinkingSec = clampThinkingSec(input.thinkingSec);

  return [
    `Create a ${count}-round viral quiz/puzzle JSON pack for a short-form video about: "${topic}".`,
    '',
    'REQUIREMENTS:',
    '- Output ONLY valid JSON (no markdown commentary outside the JSON).',
    '- Use a fast-paced mix of all 5 formats: "emoji_maths" (or "emoji-math"), "odd_one_out" (or "odd-one-out"), "number_sequence" (or "pattern"), "trivia_mcq" (or "mcq"), and "riddle".',
    '- Double-check all math answers using BODMAS/PEMDAS (multiply/divide before add/subtract).',
    '- For "odd_one_out", use gridSize 4..8 (or "cols": 3..8 and "rows": 3..7 up to 8x7 = 56 cells) with zero-based "imposterIndex".',
    '- For "number_sequence" / "pattern", include "?" in "sequence" at exact zero-based index "missingIndex".',
    '- For "trivia_mcq" / "mcq", keep questions punchy (< 110 chars) and options concise (< 28 chars each).',
    '- For "riddle", write a 1-2 line clever riddle and concise uppercase answer, plus optional "explain" line.',
    '- Include a crisp 1-line "explain" string on every round for the reveal card.',
    '',
    'EXACT JSON SCHEMA:',
    '{',
    `  "title": "Short Viral Quiz Title",`,
    `  "aspectRatio": "${input.aspectRatio}",`,
    `  "theme": "${input.theme}",`,
    `  "bgmMood": "${input.bgmMood}",`,
    `  "thinkingSec": ${thinkingSec},`,
    `  "revealSec": 2.5,`,
    `  "revealMode": "${input.revealMode}",`,
    `  "endCardText": "Drop your score in the comments!",`,
    '  "rounds": [',
    '    {',
    '      "id": 1,',
    '      "format": "odd_one_out",',
    '      "prompt": "Find the Different Icon!",',
    '      "cols": 8,',
    '      "rows": 7,',
    '      "normalSymbol": "🔒",',
    '      "imposterSymbol": "🔓",',
    '      "imposterIndex": 27,',
    '      "explain": "Row 4, Col 4 is unlocked!"',
    '    },',
    '    {',
    '      "id": 2,',
    '      "format": "emoji_maths",',
    '      "prompt": "Solve the Emoji Equation!",',
    '      "equations": ["🍎 + 🍎 + 🍎 = 30", "🍎 + 🍌 + 🍌 = 18", "🍌 - 🥥 = 2"],',
    '      "challenge": "🍎 + 🍌 × 🥥 = ?",',
    '      "answer": "18",',
    '      "explain": "🍎=10, 🍌=4, 🥥=2 → 10 + 4 × 2 = 18 (BODMAS)"',
    '    },',
    '    {',
    '      "id": 3,',
    '      "format": "number_sequence",',
    '      "prompt": "What Number Comes Next?",',
    '      "sequence": [2, 6, 12, 20, 30, "?"],',
    '      "missingIndex": 5,',
    '      "answer": "42",',
    '      "explain": "+4, +6, +8, +10, +12 pattern"',
    '    },',
    '    {',
    '      "id": 4,',
    '      "format": "trivia_mcq",',
    '      "category": "TOPIC",',
    '      "question": "Short punchy trivia question?",',
    '      "options": ["Option A", "Option B", "Option C", "Option D"],',
    '      "correctIndex": 1,',
    '      "explain": "One-line fun fact explanation."',
    '    },',
    '    {',
    '      "id": 5,',
    '      "format": "riddle",',
    '      "prompt": "Solve This Riddle!",',
    '      "riddle": "I have cities, but no houses; mountains, but no trees; water, but no fish. What am I?",',
    '      "answer": "A MAP",',
    '      "explain": "A map shows cities, mountains, and oceans on paper."',
    '    }',
    '  ]',
    '}',
  ].join('\n');
}
