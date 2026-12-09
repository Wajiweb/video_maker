import { describe, expect, it } from 'vitest';
import { CORE_VISUAL_STYLES, THEMES, VISUAL_STYLES } from '../types/script';
import { STYLE_CATALOG, STYLE_GROUPS, THEME_LABELS } from './styleCatalog';

describe('styleCatalog', () => {
  it('describes every visual style with a usable card', () => {
    for (const style of VISUAL_STYLES) {
      const info = STYLE_CATALOG[style];
      expect(info.label).toBeTruthy();
      expect(info.blurb.length).toBeGreaterThan(20);
      expect(info.bestFor.length).toBeGreaterThan(10);
      expect(THEMES).toContain(info.theme);
    }
  });

  it('labels every output theme', () => {
    for (const theme of THEMES) {
      expect(THEME_LABELS[theme]).toBeTruthy();
    }
  });

  it('partitions the styles into groups with no repeats or omissions', () => {
    const grouped = STYLE_GROUPS.flatMap((group) => group.styles);
    expect([...grouped].sort()).toEqual([...VISUAL_STYLES].sort());
    expect(new Set(grouped).size).toBe(grouped.length);
    expect(STYLE_GROUPS[0].styles).toEqual([...CORE_VISUAL_STYLES]);
  });

  it('marks only the stickman preset as flagship', () => {
    const flagships = VISUAL_STYLES.filter((style) => STYLE_CATALOG[style].flagship);
    expect(flagships).toEqual(['stick_figure']);
  });
});
