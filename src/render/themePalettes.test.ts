import { describe, expect, it } from 'vitest';
import {
  AMBIENCE_MODES,
  BGM_MOODS,
  CAPTION_COLOR_PRESETS,
  DEFAULT_AUDIO_MIX,
  THEMES,
  normalizeAudioMix,
  normalizeCaptionSettings,
  resolveCaptionSettings,
  type CaptionSettings,
} from '../types/script';
import { resolveCaptionColors, THEME_PALETTES } from './themePalettes';

const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const CSS_COLOR = /^(?:#[0-9a-fA-F]{3,8}|rgba?\([^)]+\))$/;

describe('resolveCaptionColors', () => {
  it('reproduces the theme palette exactly for the theme preset', () => {
    for (const theme of THEMES) {
      const palette = THEME_PALETTES[theme];
      expect(resolveCaptionColors('theme', theme)).toEqual({
        text: palette.captionText,
        active: palette.captionActive,
        stroke: palette.captionStroke,
        accent: palette.accent,
      });
    }
  });

  it('returns four valid colors for every preset', () => {
    for (const theme of THEMES) {
      for (const preset of CAPTION_COLOR_PRESETS) {
        const colors = resolveCaptionColors(preset, theme);
        expect(Object.keys(colors).sort()).toEqual([
          'accent',
          'active',
          'stroke',
          'text',
        ]);
        for (const value of Object.values(colors)) {
          expect(value, `${preset}/${theme}`).toMatch(CSS_COLOR);
        }
      }
    }
  });

  it('ignores the theme for fixed presets', () => {
    for (const preset of CAPTION_COLOR_PRESETS) {
      if (preset === 'theme') continue;
      const reference = resolveCaptionColors(preset, 'dark_gold');
      for (const theme of THEMES) {
        expect(resolveCaptionColors(preset, theme)).toEqual(reference);
      }
    }
  });

  it('returns a detached object', () => {
    const colors = resolveCaptionColors('blueprint', 'dark_gold');
    colors.text = '#000000';
    const fresh = resolveCaptionColors('blueprint', 'dark_gold');
    expect(fresh.text).toMatch(HEX_COLOR);
    expect(fresh.text).not.toBe('#000000');
  });
});

describe('caption and audio settings normalizers', () => {
  it('defaults the new caption fields for v1-shaped input', () => {
    const settings = normalizeCaptionSettings({
      style: 'comic_burst',
      position: 'top',
      scale: 1.5,
    });
    expect(settings.enabled).toBe(true);
    expect(settings.colorPreset).toBe('theme');
    expect(settings.scale).toBe(1.5);
  });

  it('round-trips the new fields through script resolution', () => {
    const settings: CaptionSettings = {
      style: 'neon_glow',
      position: 'center',
      scale: 0.8,
      enabled: false,
      colorPreset: 'highlighter',
    };
    expect(
      resolveCaptionSettings({
        captionStyle: settings.style,
        captionPosition: settings.position,
        captionScale: settings.scale,
        captionEnabled: settings.enabled,
        captionColorPreset: settings.colorPreset,
      }),
    ).toEqual(settings);
  });

  it('falls back on unknown presets and non-boolean enabled', () => {
    expect(
      normalizeCaptionSettings({
        style: 'minimal_sub',
        position: 'bottom',
        scale: 1,
        enabled: 'yes',
        colorPreset: 'hot_pink',
      }),
    ).toEqual({
      style: 'minimal_sub',
      position: 'bottom',
      scale: 1,
      enabled: true,
      colorPreset: 'theme',
    });
  });

  it('exposes the extended mood and ambience option lists', () => {
    expect(BGM_MOODS).toEqual([
      'suspense',
      'upbeat',
      'calm',
      'lofi',
      'cinematic',
      'comic',
      'documentary',
      'dread',
      'epic',
      'trap',
      'corporate',
      'devotional',
      'news',
      'synthwave',
      'folk',
      'none',
    ]);
    expect(AMBIENCE_MODES).toEqual(['off', 'on', 'auto']);
    expect(DEFAULT_AUDIO_MIX.ambience).toBe('auto');
    expect(DEFAULT_AUDIO_MIX.ambienceVolume).toBe(0.35);
    expect(DEFAULT_AUDIO_MIX.bgmMode).toBe('auto');
  });

  it('keeps legacy audio mix drafts loadable', () => {
    expect(
      normalizeAudioMix({
        bgmMood: 'upbeat',
        bgmVolume: 0.3,
        sfxVolume: 0.7,
      }),
    ).toEqual({
      bgmMode: 'auto',
      bgmMood: 'upbeat',
      bgmVolume: 0.3,
      sfxVolume: 0.7,
      ambience: 'auto',
      ambienceVolume: 0.35,
    });
  });
});
