import { describe, expect, it } from 'vitest';
import { SAMPLE_3_SCENE_SCRIPT } from '../prompts/masterPrompt';
import {
  appendScriptPart,
  extractVoiceScript,
  parseMasterScript,
  stripJsonFencesAndNoise,
} from './scriptParser';

describe('stripJsonFencesAndNoise', () => {
  it('strips ```json markdown fences and surrounding prose', () => {
    const raw = `Sure! Here is your viral script:

\`\`\`json
{
  "title": "Test Video",
  "note": "Brace { inside } string"
}
\`\`\`

Let me know if you want Part 2!`;

    expect(stripJsonFencesAndNoise(raw)).toBe(`{
  "title": "Test Video",
  "note": "Brace { inside } string"
}`);
  });

  it('extracts balanced JSON from stray surrounding text without fences', () => {
    const raw = 'Intro chatter... {"a": 1, "b": {"c": 2}} trailing chatter.';
    expect(stripJsonFencesAndNoise(raw)).toBe('{"a": 1, "b": {"c": 2}}');
  });
});

describe('parseMasterScript', () => {
  it('parses fenced valid Master Script JSON and normalizes scene IDs', () => {
    const fenced = `Here is Part 1:\n\`\`\`json\n${JSON.stringify(SAMPLE_3_SCENE_SCRIPT)}\n\`\`\`\nDone.`;
    const res = parseMasterScript(fenced);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.script.title).toBe(SAMPLE_3_SCENE_SCRIPT.title);
      expect(res.script.scenes.map((s) => s.id)).toEqual([1, 2, 3]);
    }
  });

  it('returns clear human-readable schema errors on invalid fields', () => {
    const invalid = JSON.stringify({
      ...SAMPLE_3_SCENE_SCRIPT,
      aspectRatio: '4:3',
      scenes: [
        {
          ...SAMPLE_3_SCENE_SCRIPT.scenes[0],
          narration: '   ',
          camera: 'drone_orbit',
        },
      ],
    });

    const res = parseMasterScript(invalid);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.includes('aspectRatio'))).toBe(true);
      expect(res.errors.some((e) => e.includes('scenes[0].narration'))).toBe(true);
      expect(res.errors.some((e) => e.includes('scenes[0].camera'))).toBe(true);
    }
  });

  it('returns JSON syntax error for malformed input', () => {
    const res = parseMasterScript('```json\n{"title": "Broken"\n```');
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors[0]).toContain('JSON syntax error');
    }
  });

  it('accepts an unsupported layout by remapping it instead of rejecting the script', () => {
    const payload = JSON.stringify({
      ...SAMPLE_3_SCENE_SCRIPT,
      scenes: [
        { ...SAMPLE_3_SCENE_SCRIPT.scenes[0], layout: 'split' },
        { ...SAMPLE_3_SCENE_SCRIPT.scenes[1], layout: 'Duo' },
        { ...SAMPLE_3_SCENE_SCRIPT.scenes[2], layout: 'timeline' },
      ],
    });

    const res = parseMasterScript(payload);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.script.scenes[0].layout).toBe('duo');
      expect(res.script.scenes[1].layout).toBe('duo');
      expect(res.script.scenes[2].layout).toBeUndefined();
      expect(res.warnings).toHaveLength(2);
      expect(res.warnings[0]).toContain('scenes[0].layout');
      expect(res.warnings[1]).toContain('scenes[2].layout');
    }
  });
});

describe('appendScriptPart', () => {
  it('appends Part 2 scenes from fenced { scenes } object and renumbers sequentially', () => {
    const part2 = `Here is Part 2:
\`\`\`json
{
  "scenes": [
    {
      "id": 1,
      "type": "story",
      "narration": "Fourth scene narration.",
      "visualPrompt": "Submarine sonar sweep",
      "camera": "pan_right",
      "transition": "flash_cut",
      "sfx": "pop",
      "overlayText": null
    },
    {
      "id": 99,
      "type": "stat",
      "narration": "Fifth scene narration.",
      "visualPrompt": "Chart overlay",
      "camera": "slow_zoom_in",
      "transition": "cross_dissolve",
      "sfx": "ding",
      "overlayText": "99% CONFIDENCE"
    }
  ]
}
\`\`\``;

    const merged = appendScriptPart(SAMPLE_3_SCENE_SCRIPT, part2);
    expect(merged.ok).toBe(true);
    if (merged.ok) {
      expect(merged.addedCount).toBe(2);
      expect(merged.script.scenes).toHaveLength(5);
      expect(merged.script.scenes.map((s) => s.id)).toEqual([1, 2, 3, 4, 5]);
      expect(merged.script.scenes[3].narration).toBe('Fourth scene narration.');
      expect(merged.script.scenes[4].overlayText).toBe('99% CONFIDENCE');
    }
  });

  it('appends scenes from a raw JSON array of scenes', () => {
    const part3 = JSON.stringify([
      {
        id: 1,
        type: 'quote',
        narration: 'Closing thought.',
        visualPrompt: 'Ocean horizon',
        camera: 'slow_zoom_in',
        transition: 'cross_dissolve',
        sfx: 'none',
        overlayText: null,
      },
    ]);

    const merged = appendScriptPart(SAMPLE_3_SCENE_SCRIPT, part3);
    expect(merged.ok).toBe(true);
    if (merged.ok) {
      expect(merged.script.scenes.map((s) => s.id)).toEqual([1, 2, 3, 4]);
    }
  });

  it('rejects invalid part payloads with readable errors', () => {
    const badPart = JSON.stringify({ scenes: [{ id: 1, type: 'invalid' }] });
    const merged = appendScriptPart(SAMPLE_3_SCENE_SCRIPT, badPart);
    expect(merged.ok).toBe(false);
    if (!merged.ok) {
      expect(merged.errors.length).toBeGreaterThan(0);
    }
  });
});

describe('extractVoiceScript', () => {
  it('extracts narration lines separated by blank lines without voiceDirection', () => {
    const res = extractVoiceScript(SAMPLE_3_SCENE_SCRIPT, {
      includeVoiceDirection: false,
    });
    expect(res.text.startsWith('[Voice Direction:')).toBe(false);
    expect(res.text.split('\n\n')).toHaveLength(3);
    expect(res.wordCount).toBeGreaterThan(30);
    expect(res.estimatedSeconds).toBe(Math.round((res.wordCount / 150) * 60));
  });

  it('prepends voiceDirection when enabled without inflating narration word count', () => {
    const withoutDir = extractVoiceScript(SAMPLE_3_SCENE_SCRIPT, {
      includeVoiceDirection: false,
    });
    const withDir = extractVoiceScript(SAMPLE_3_SCENE_SCRIPT, {
      includeVoiceDirection: true,
    });

    expect(withDir.text.startsWith('[Voice Direction:')).toBe(true);
    expect(withDir.wordCount).toBe(withoutDir.wordCount);
    expect(withDir.formattedDuration).toBe(withoutDir.formattedDuration);
  });
});
