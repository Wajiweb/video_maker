import { describe, expect, it } from 'vitest';
import { MasterScriptSchema, ScriptLanguageSchema } from '../types/script';
import { PuzzlePackSchema } from '../types/puzzle';
import {
  buildInteractiveDirectorPrompt,
  buildLyricalTowerPrompt,
  buildPuzzleMasterPrompt,
  buildViralMasterPrompt,
  DEFAULT_PROMPT_CONFIG,
  SAMPLE_3_SCENE_SCRIPT,
} from './masterPrompt';
import { generateBuiltInFiveRoundPack } from './puzzleTemplates';

describe('Roman Urdu language support', () => {
  it('normalizes canonical and legacy language values', () => {
    expect(ScriptLanguageSchema.parse('en')).toBe('en');
    expect(ScriptLanguageSchema.parse('English')).toBe('en');
    expect(ScriptLanguageSchema.parse('hi')).toBe('hi');
    expect(ScriptLanguageSchema.parse('Hindi')).toBe('hi');
    expect(ScriptLanguageSchema.parse('roman_urdu')).toBe('roman_urdu');
    expect(ScriptLanguageSchema.parse('ur')).toBe('roman_urdu');
    expect(ScriptLanguageSchema.parse('ur-Latn')).toBe('roman_urdu');
  });

  it('accepts optional language on MasterScript and PuzzlePack schemas', () => {
    const script = MasterScriptSchema.parse({
      ...SAMPLE_3_SCENE_SCRIPT,
      language: 'ur-Latn',
    });
    expect(script.language).toBe('roman_urdu');

    const legacy = MasterScriptSchema.parse({
      ...SAMPLE_3_SCENE_SCRIPT,
      language: 'English',
    });
    expect(legacy.language).toBe('en');

    const pack = PuzzlePackSchema.parse({
      ...generateBuiltInFiveRoundPack(),
      language: 'roman_urdu',
    });
    expect(pack.language).toBe('roman_urdu');
  });

  it('emits Roman Urdu rules in all four prompt builders', () => {
    const config = { ...DEFAULT_PROMPT_CONFIG, language: 'roman_urdu' };

    const viral = buildViralMasterPrompt(config);
    expect(viral).toContain('"language": "roman_urdu"');
    expect(viral).toContain('Latin (a-z) script ONLY');
    expect(viral).toContain('das hazaar');
    expect(viral).toContain('"on": "<word>"');

    const director = buildInteractiveDirectorPrompt(config);
    expect(director).toContain(
      'Should the video be in English, Hindi, or Roman Urdu?',
    );
    expect(director).toContain('ROMAN URDU OUTPUT RULES');

    const puzzle = buildPuzzleMasterPrompt({ language: 'roman_urdu' });
    expect(puzzle).toContain('"language": "roman_urdu"');
    expect(puzzle).toContain('ROMAN URDU PUZZLE RULES');
    expect(puzzle).toContain('Roman Urdu');

    const lyric = buildLyricalTowerPrompt({ language: 'roman_urdu' });
    expect(lyric).toContain('Language Mode — Roman Urdu');
    expect(lyric).toContain('Latin (a-z) letters only');
  });
});
