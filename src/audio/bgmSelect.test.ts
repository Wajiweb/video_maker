import { describe, expect, it } from 'vitest';
import { SAMPLE_3_SCENE_SCRIPT } from '../prompts/masterPrompt';
import { BGM_MOODS, KIT_SCENE_SETTINGS, type BgmMood } from '../types/script';
import {
  analyzeBgmForScript,
  buildBgmEnergyCurve,
  sceneEnergyAt,
  BGM_ENERGY_RATE_HZ,
  type BgmSceneInput,
} from './bgmSelect';

const MELODIC_MOODS = BGM_MOODS.filter(
  (mood): mood is Exclude<BgmMood, 'none'> => mood !== 'none',
);

/** Evenly spaced scenes so the pace feature reflects a believable read speed. */
function timed(
  narration: string,
  count: number,
  overrides: Partial<BgmSceneInput> = {},
  secondsPerScene = 2,
): BgmSceneInput[] {
  return Array.from({ length: count }, (_, index) => ({
    narration,
    startSec: index * secondsPerScene,
    endSec: index * secondsPerScene + secondsPerScene,
    ...overrides,
  }));
}

describe('analyzeBgmForScript', () => {
  it('moves the built-in demo script onto a factual bed under its declared suspense hint', () => {
    const analysis = analyzeBgmForScript(SAMPLE_3_SCENE_SCRIPT.scenes, {
      declaredMood: SAMPLE_3_SCENE_SCRIPT.bgmMood,
    });
    expect(['documentary', 'cinematic']).toContain(analysis.mood);
    expect(analysis.scores[0]!.mood).toBe(analysis.mood);
  });

  it('detects a horror hook as suspense', () => {
    const analysis = analyzeBgmForScript([
      {
        type: 'hook',
        scare: true,
        setting: 'night_rooftop',
        narration:
          'Something strange happened that night. Nobody saw the killer disappear. Why did the blood vanish? The truth finally reveals what hid in the dark.',
      },
      {
        type: 'story',
        scare: true,
        narration:
          'The police found a second clue, and the mystery only grew darker. Who was never seen again?',
      },
    ]);
    expect(analysis.mood).toBe('suspense');
  });

  it('detects a numbers-and-methods script as documentary', () => {
    const analysis = analyzeBgmForScript([
      {
        type: 'stat',
        setting: 'office',
        narration:
          'According to a new study, 74 percent of users reported a 12 percent increase. The data shows the ranking clearly.',
      },
      {
        type: 'story',
        narration:
          "Here's how the process works: first you measure, then you compare, because the evidence means the difference.",
      },
    ]);
    expect(analysis.mood).toBe('documentary');
  });

  it('detects a prank-fail script as comic', () => {
    const analysis = analyzeBgmForScript(
      timed(
        'LOL this prank fail was so savage bro 😂😂 wild crazy oops haha!',
        4,
        { type: 'hook' },
        4,
      ),
    );
    expect(analysis.mood).toBe('comic');
  });

  it('detects slow reflective nature narration as calm', () => {
    const analysis = analyzeBgmForScript(
      timed(
        'Take a slow breath and remember the quiet morning by the river, when the wind moved through the trees and nothing else mattered than the peace of being alone with the people you love.',
        3,
        { type: 'quote', setting: 'forest' },
      ),
      { totalDurationSec: 24 },
    );
    expect(analysis.mood).toBe('calm');
  });

  it('detects childhood memory narration as lo-fi', () => {
    const analysis = analyzeBgmForScript(
      timed(
        'Back in college, the monsoon afternoons with chai, tiffin and old cricket in the street with dost we never forget.',
        3,
      ),
      { totalDurationSec: 24 },
    );
    expect(analysis.mood).toBe('lofi');
  });

  it('detects a fast action listicle as upbeat', () => {
    const analysis = analyzeBgmForScript([
      { type: 'hook', startSec: 0, endSec: 3, narration: 'Run fast, dodge the crash, win the race now!' },
      { type: 'story', startSec: 3, endSec: 6, narration: 'Quick rush, boom, jump and escape — go go go!' },
      { type: 'story', startSec: 6, endSec: 9, narration: 'Fast punch, catch the kick, sprint and win again!' },
      { type: 'story', startSec: 9, endSec: 12, narration: 'Race speed, slam and throw — the fastest chase ever!' },
    ]);
    expect(analysis.mood).toBe('upbeat');
  });

  it('detects scale-and-science narration as cinematic', () => {
    const analysis = analyzeBgmForScript(
      timed(
        'Imagine the universe: a billion galaxies, quantum evolution, the deepest and biggest mystery of space and the future of technology.',
        3,
        { setting: 'night_sky' },
      ),
      { totalDurationSec: 24 },
    );
    expect(analysis.mood).toBe('cinematic');
  });

  it('keeps every field inside its declared range', () => {
    const analysis = analyzeBgmForScript([
      { type: 'hook', narration: 'Why did 90 percent of people forget the secret? WOW!' },
      { type: 'stat', narration: 'The study measured a 12 percent increase in crore rupees.' },
    ]);
    expect(BGM_MOODS).toContain(analysis.mood);
    expect(analysis.confidence).toBeGreaterThanOrEqual(0);
    expect(analysis.confidence).toBeLessThanOrEqual(1);
    expect(analysis.energy).toBeGreaterThanOrEqual(0);
    expect(analysis.energy).toBeLessThanOrEqual(1);
    for (const value of Object.values(analysis.features)) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
    expect(analysis.scores).toHaveLength(MELODIC_MOODS.length);
    expect(analysis.scores.map((entry) => entry.mood).sort()).toEqual(
      [...MELODIC_MOODS].sort(),
    );
    for (let i = 1; i < analysis.scores.length; i += 1) {
      expect(analysis.scores[i - 1].score).toBeGreaterThanOrEqual(
        analysis.scores[i].score,
      );
    }
  });

  it('is deterministic for identical input', () => {
    const scenes = timed('Why does the brain forget? The secret is hidden in sleep.', 5);
    const first = analyzeBgmForScript(scenes, { declaredMood: 'calm' });
    const second = analyzeBgmForScript([...scenes], { declaredMood: 'calm' });
    expect(second).toEqual(first);
  });

  it('breaks exact ties in declared mood order', () => {
    const analysis = analyzeBgmForScript([]);
    expect(analysis.scores.every((entry) => entry.score === 0)).toBe(true);
    expect(analysis.mood).toBe('suspense');
    expect(analysis.confidence).toBe(0);
  });

  it('lets the declared mood win when the text carries no evidence', () => {
    const analysis = analyzeBgmForScript(
      [{ narration: 'blah blah blah blah blah' }],
      { declaredMood: 'cinematic' },
    );
    expect(analysis.mood).toBe('cinematic');
    expect(analysis.changed).toBe(false);
  });

  it('reports a conflict with the declared mood instead of hiding it', () => {
    const analysis = analyzeBgmForScript(
      timed('A killer vanished in the dark and nobody knows the hidden truth. Why?', 4, {
        type: 'hook',
        scare: true,
      }),
      { declaredMood: 'comic' },
    );
    expect(analysis.mood).toBe('suspense');
    expect(analysis.changed).toBe(true);
    expect(analysis.declared).toBe('comic');
    expect(analysis.reasons[0]).toContain('weaker evidence');
  });

  it('treats a script declared as none as a neutral prior', () => {
    const analysis = analyzeBgmForScript(
      [{ narration: 'How does a rainbow form? Light bends inside every rain cloud.' }],
      { declaredMood: 'none' },
    );
    expect(analysis.changed).toBe(false);
    expect(analysis.declared).toBe('none');
    expect(analysis.mood).not.toBe('none');
  });

  it('surfaces the strongest features as reasons', () => {
    const analysis = analyzeBgmForScript([
      { type: 'stat', narration: 'According to the study, 40 percent of data shows a record increase.' },
    ]);
    expect(analysis.reasons.length).toBeGreaterThan(0);
    expect(analysis.reasons.length).toBeLessThanOrEqual(3);
    for (const reason of analysis.reasons) {
      expect(reason).toMatch(/ \d+%$/);
    }
  });
});

describe('analyzeBgmForScript — the eight newer genres', () => {
  it('detects occult narration as dread', () => {
    const analysis = analyzeBgmForScript(
      timed(
        'The curse began with a whisper in the graveyard. Every ritual summons the same demon, and the ghost still haunts the witch\'s grave.',
        3,
        { setting: 'graveyard' },
      ),
      { totalDurationSec: 24 },
    );
    expect(analysis.mood).toBe('dread');
  });

  it('detects war-and-legend narration as epic', () => {
    const analysis = analyzeBgmForScript(
      timed(
        'The army of the empire marched into battle. A legend rose to defend the kingdom, and the warrior became a hero.',
        3,
        { setting: 'battlefield' },
      ),
      { totalDurationSec: 24 },
    );
    expect(analysis.mood).toBe('epic');
  });

  it('detects a hip-hop script as trap', () => {
    const analysis = analyzeBgmForScript(
      timed(
        'We stack money and flex the grind. The whole crew is rich, the gang runs the hood, and every beat is lit.',
        3,
        { setting: 'alley' },
      ),
      { totalDurationSec: 24 },
    );
    expect(analysis.mood).toBe('trap');
  });

  it('detects a business explainer as corporate', () => {
    const analysis = analyzeBgmForScript(
      timed(
        'Our startup grew revenue fast. The product strategy won new clients, and the brand now scales profit for every investor.',
        3,
        { setting: 'office' },
      ),
      { totalDurationSec: 24 },
    );
    expect(analysis.mood).toBe('corporate');
  });

  it('detects a prayer script as devotional', () => {
    const analysis = analyzeBgmForScript(
      timed(
        'Every morning we pray at the temple. The mantra brings a blessing, and the guru teaches devotion to the divine.',
        3,
        { setting: 'temple' },
      ),
      { totalDurationSec: 24 },
    );
    expect(analysis.mood).toBe('devotional');
  });

  it('detects breaking-news wording as news', () => {
    const analysis = analyzeBgmForScript(
      timed(
        'Breaking news: officials confirm the urgent alert. This live update is the latest statement from the press.',
        3,
        { setting: 'courtroom' },
      ),
      { totalDurationSec: 24 },
    );
    expect(analysis.mood).toBe('news');
  });

  it('detects neon and retro wording as synthwave', () => {
    const analysis = analyzeBgmForScript(
      timed(
        'Neon lights over the cyber city. The synth arpeggio and the laser grid made it feel like an 80s arcade.',
        3,
        { setting: 'cyber_city' },
      ),
      { totalDurationSec: 24 },
    );
    expect(analysis.mood).toBe('synthwave');
  });

  it('detects village and harvest narration as folk', () => {
    const analysis = analyzeBgmForScript(
      timed(
        'The village harvest is home. Grandmother sings a folk ballad while we play the acoustic guitar by the barn.',
        3,
        { setting: 'village' },
      ),
      { totalDurationSec: 24 },
    );
    expect(analysis.mood).toBe('folk');
  });

  it('gives every environment-kit setting a bias', () => {
    // Deliberately vocabulary-free so no mood is clamped at 0 and every
    // setting bias is visible in the resulting score table.
    const narration = 'Blah blah blah blah blah.';
    const baseline = analyzeBgmForScript([{ narration }]);
    for (const setting of KIT_SCENE_SETTINGS) {
      const biased = analyzeBgmForScript([{ narration, setting }]);
      expect(biased.scores, setting).not.toEqual(baseline.scores);
    }
  });

  it('still scores every mood for a kit-setting script', () => {
    const narration = 'Blah blah blah blah blah.';
    const baseline = analyzeBgmForScript([{ narration }]);
    const analysis = analyzeBgmForScript([{ narration, setting: 'temple' }]);
    expect(analysis.scores).toHaveLength(MELODIC_MOODS.length);
    expect(analysis.scores[0]!.mood).toBe(analysis.mood);
    const scoreOf = (
      result: typeof analysis,
      mood: Exclude<BgmMood, 'none'>,
    ): number => result.scores.find((entry) => entry.mood === mood)?.score ?? 0;
    expect(scoreOf(analysis, 'devotional')).toBeGreaterThan(
      scoreOf(baseline, 'devotional'),
    );
    expect(scoreOf(analysis, 'suspense')).toBe(scoreOf(baseline, 'suspense'));
  });
});

describe('sceneEnergyAt', () => {
  const scenes: BgmSceneInput[] = [
    { type: 'hook', startSec: 0, endSec: 3 },
    { type: 'quote', startSec: 3, endSec: 6 },
  ];

  it('lifts at a hook and dips at a quote', () => {
    const base = 0.4;
    expect(sceneEnergyAt(0, scenes, base)).toBeCloseTo(base + 0.3, 6);
    expect(sceneEnergyAt(3, scenes, base)).toBeLessThan(base);
    expect(sceneEnergyAt(20, scenes, base)).toBeCloseTo(base, 6);
  });

  it('stays inside [0, 1] and follows base level', () => {
    for (const base of [0, 0.5, 1]) {
      for (let t = 0; t < 12; t += 0.37) {
        const value = sceneEnergyAt(t, scenes, base);
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
      }
    }
  });

  it('decays smoothly instead of snapping back', () => {
    let previous = Infinity;
    for (let t = 0; t <= 3; t += 0.25) {
      const value = sceneEnergyAt(t, [{ type: 'hook', startSec: 0, endSec: 1 }], 0.3);
      expect(value).toBeLessThanOrEqual(previous + 1e-9);
      previous = value;
    }
  });
});

describe('buildBgmEnergyCurve', () => {
  it('samples the timeline at a fixed rate', () => {
    const curve = buildBgmEnergyCurve([{ type: 'hook', startSec: 0, endSec: 2 }], 3, 0.5);
    expect(curve.times).toHaveLength(curve.values.length);
    expect(curve.times).toHaveLength(Math.floor(3 * BGM_ENERGY_RATE_HZ) + 1);
    expect(curve.times[1]).toBeCloseTo(1 / BGM_ENERGY_RATE_HZ, 8);
    expect(curve.values.every((value) => value >= 0 && value <= 1)).toBe(true);
  });

  it('is empty-safe for a zero-length timeline', () => {
    const curve = buildBgmEnergyCurve([], 0, 0.4);
    expect(curve.times).toHaveLength(1);
    expect(curve.values[0]).toBe(0.4);
  });

  it('ignores nonsense sample rates', () => {
    const curve = buildBgmEnergyCurve([], 1, 0.5, 0);
    expect(curve.times).toHaveLength(BGM_ENERGY_RATE_HZ + 1);
  });
});
