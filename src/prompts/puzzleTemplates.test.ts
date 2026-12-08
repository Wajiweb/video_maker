import { describe, expect, it } from 'vitest';
import {
  buildPuzzleSfxEvents,
  computePuzzleTimeline,
  generateBuiltInFiveRoundPack,
  parsePuzzlePackJson,
} from './puzzleTemplates';
import {
  DEFAULT_REVEAL_SEC,
  PUZZLE_END_CARD_SEC,
  PuzzlePackSchema,
  ROUND_INTRO_SEC,
} from '../types/puzzle';

describe('puzzleTemplates', () => {
  it('generates a valid 5-round built-in puzzle pack covering all 5 formats including riddle', () => {
    const pack = generateBuiltInFiveRoundPack({
      thinkingSec: 6,
      revealMode: 'show_answer',
      variantIndex: 0,
    });

    const parsed = PuzzlePackSchema.safeParse(pack);
    expect(parsed.success).toBe(true);
    expect(pack.rounds).toHaveLength(5);

    const formats = new Set(pack.rounds.map((r) => r.format));
    expect(formats).toEqual(
      new Set([
        'emoji_maths',
        'odd_one_out',
        'number_sequence',
        'trivia_mcq',
        'riddle',
      ]),
    );
  });

  it('cycles across variants when generating subsequent 5-round packs', () => {
    const p0 = generateBuiltInFiveRoundPack({ variantIndex: 0 });
    const p1 = generateBuiltInFiveRoundPack({ variantIndex: 1 });

    expect(p0.title).not.toBe(p1.title);
    expect(p0.rounds[0]).not.toEqual(p1.rounds[0]);
    expect(p0.rounds[1]).not.toEqual(p1.rounds[1]);
  });

  it('computes exact puzzle round durations and respects optional longer voiceover duration', () => {
    const pack = generateBuiltInFiveRoundPack({ thinkingSec: 5 });
    const timeline = computePuzzleTimeline(pack);

    const singleRoundDur = ROUND_INTRO_SEC + 5 + DEFAULT_REVEAL_SEC;
    const expectedRoundsEnd = singleRoundDur * 5;
    expect(timeline.rounds).toHaveLength(5);
    expect(timeline.rounds[0].startSec).toBe(0);
    expect(timeline.rounds[0].thinkingStartSec).toBeCloseTo(ROUND_INTRO_SEC, 5);
    expect(timeline.rounds[0].revealStartSec).toBeCloseTo(ROUND_INTRO_SEC + 5, 5);
    expect(timeline.roundsEndSec).toBeCloseTo(expectedRoundsEnd, 5);
    expect(timeline.totalDurationSec).toBeCloseTo(
      expectedRoundsEnd + PUZZLE_END_CARD_SEC,
      5,
    );

    const extendedTimeline = computePuzzleTimeline(pack, 65);
    expect(extendedTimeline.totalDurationSec).toBe(65);
    expect(extendedTimeline.endCardDurationSec).toBeCloseTo(
      65 - expectedRoundsEnd,
      5,
    );
  });

  it('schedules per-second countdown ticks and reveal SFX events cleanly', () => {
    const pack = generateBuiltInFiveRoundPack({
      thinkingSec: 4,
      revealMode: 'show_answer',
    });
    const timeline = computePuzzleTimeline(pack);
    const eventsShow = buildPuzzleSfxEvents(timeline, 'show_answer');

    const tickEvents = eventsShow.filter((e) => e.sfx === 'tick');
    // 5 rounds * 4 ticks per round = 20 tick events
    expect(tickEvents).toHaveLength(20);
    // 4 between-round transitions use whoosh
    expect(eventsShow.filter((e) => e.sfx === 'whoosh')).toHaveLength(4);
    // 5 round reveals + 1 end card = 6 dings in show_answer mode
    expect(eventsShow.filter((e) => e.sfx === 'ding')).toHaveLength(6);

    const eventsComment = buildPuzzleSfxEvents(timeline, 'comment_answer');
    // 1 intro pop + 5 comment-prompt pops = 6 pops; 1 end-card ding
    expect(eventsComment.filter((e) => e.sfx === 'pop')).toHaveLength(6);
    expect(eventsComment.filter((e) => e.sfx === 'ding')).toHaveLength(1);
  });

  it('parses markdown-fenced puzzle JSON and rejects invalid grid/sequence bounds', () => {
    const valid = generateBuiltInFiveRoundPack({ variantIndex: 2 });
    const fenced = `Here is your puzzle:\n\`\`\`json\n${JSON.stringify(valid)}\n\`\`\``;
    const okResult = parsePuzzlePackJson(fenced);
    expect(okResult.ok).toBe(true);

    const bad = {
      ...valid,
      rounds: [
        {
          id: 1,
          format: 'odd_one_out',
          prompt: 'Find it',
          gridSize: 4,
          normalSymbol: '🔒',
          imposterSymbol: '🔓',
          imposterIndex: 25,
        },
      ],
    };
    const badResult = parsePuzzlePackJson(JSON.stringify(bad));
    expect(badResult.ok).toBe(false);
    if (!badResult.ok) {
      expect(badResult.errors[0]).toContain('imposterIndex');
    }
  });

  it('normalizes hyphenated types (emoji-math, odd-one-out 8x7, pattern, mcq, riddle), explain, and reveal aliases', () => {
    const raw = JSON.stringify({
      title: 'Hyphenated LLM Pack',
      aspectRatio: '4:5',
      theme: 'dark_gold',
      bgmMood: 'suspense',
      thinkingSec: 5,
      reveal: 'comment',
      rounds: [
        {
          id: 1,
          type: 'emoji-math',
          prompt: 'Solve BODMAS!',
          equations: ['🍎 + 🍎 = 20', '🍎 + 🍌 = 14', '🍌 - 🥥 = 2'],
          challenge: '🍎 + 🍌 × 🥥 = ?',
          answer: '18',
          explain: '10 + 4 × 2 = 18',
        },
        {
          id: 2,
          type: 'odd-one-out',
          prompt: '8x7 Grid!',
          cols: 8,
          rows: 7,
          normalSymbol: '😀',
          imposterSymbol: '😃',
          imposterIndex: 55,
          explain: 'Bottom right corner!',
        },
        {
          id: 3,
          type: 'pattern',
          prompt: 'Next?',
          sequence: [1, 2, 4, 8, '?'],
          missingIndex: 4,
          answer: '16',
          explain: 'Double each term.',
        },
        {
          id: 4,
          type: 'mcq',
          question: 'Capital of Japan?',
          options: ['Osaka', 'Kyoto', 'Tokyo', 'Sapporo'],
          correctIndex: 2,
          explain: 'Tokyo is the capital.',
        },
        {
          id: 5,
          type: 'riddle',
          riddle: 'What has hands but cannot clap?',
          answer: 'A CLOCK',
          explain: 'Clock hands tell time.',
        },
      ],
    });

    const parsed = parsePuzzlePackJson(raw);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.pack.revealMode).toBe('comment_answer');
      expect(parsed.pack.aspectRatio).toBe('4:5');
      expect(parsed.pack.rounds.map((r) => r.format)).toEqual([
        'emoji_maths',
        'odd_one_out',
        'number_sequence',
        'trivia_mcq',
        'riddle',
      ]);
      expect(parsed.pack.rounds[0].explain).toBe('10 + 4 × 2 = 18');
      expect(parsed.pack.rounds[4].format).toBe('riddle');
    }
  });
});
