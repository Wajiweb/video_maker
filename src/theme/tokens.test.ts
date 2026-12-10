import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : walk(full);
    return /\.(tsx?|css|html|svg|webmanifest)$/.test(entry.name) ? [full] : [];
  });
}

const uiSources = walk(join(repoRoot, 'src'))
  .filter((file) => !file.endsWith('.test.ts'))
  .concat(resolve(repoRoot, 'index.html'));

// src/render holds the *video* palettes, which keep their own hexes by design;
// chrome hex rules only apply outside it.
const chromeSources = uiSources.filter(
  (file) => !file.startsWith(join(repoRoot, 'src', 'render') + sep),
);

// src/components/shadcn is registry-managed: it speaks shadcn's own vocabulary
// (bg-accent, text-white, outline-none + focus ring) and is never hand-edited.
const authoredSources = chromeSources.filter(
  (file) => !file.startsWith(join(repoRoot, 'src', 'components', 'shadcn') + sep),
);

const read = (relative: string) => readFileSync(resolve(repoRoot, relative), 'utf8');
const css = read('src/index.css');

const TOKENS = Object.fromEntries(
  [...css.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9a-f]{6});/g)].map(([, name, hex]) => [
    name,
    hex,
  ]),
);

function channelLuminance(hex: string): number {
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return rgb.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce(
    (sum, lin, index) => sum + lin * [0.2126, 0.7152, 0.0722][index],
    0,
  );
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [channelLuminance(a), channelLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function report(pattern: RegExp, files: string[] = uiSources): string {
  return files
    .flatMap((file) =>
      readFileSync(file, 'utf8')
        .split(/\r?\n/)
        .map((line, index) => ({ line, index }))
        .filter(({ line }) => pattern.test(line))
        .map(({ line, index }) => `${file.replace(repoRoot, '')}:${index + 1}: ${line.trim()}`),
    )
    .join('\n');
}

describe('light theme tokens', () => {
  it('defines the semantic token set with hex values only', () => {
    for (const name of [
      'surface',
      'surface-2',
      'surface-3',
      'surface-4',
      'surface-5',
      'matte',
      'scrim',
      'line',
      'line-strong',
      'line-subtle',
      'fg',
      'fg-2',
      'fg-3',
      'fg-4',
      'brand',
      'brand-hi',
      'brand-soft',
      'on-brand',
      'cta',
      'cta-hi',
      'on-cta',
      'cta-soft',
      'ok',
      'warn',
      'err',
      'info',
      'focus',
    ]) {
      expect(TOKENS[name], `--color-${name}`).toMatch(/^#[0-9a-f]{6}$/);
    }
    // The retired paper-and-ink palette must not come back as a hex token;
    // shadcn's own --color-accent alias is fine because it points at surface-4.
    for (const name of ['paper', 'ink', 'rule', 'accent', 'zinc', 'amber']) {
      expect(TOKENS[name], `--color-${name}`).toBeUndefined();
    }
    expect(css).toMatch(/--color-accent:\s*var\(--color-surface-4\)/);
    expect(css.match(/@theme\s*\{/g)).toHaveLength(1);
    expect(css.match(/@theme inline\s*\{/g)).toHaveLength(1);
    expect(css).toContain('color-scheme: light');
  });

  // Depth is glass + shadow, so the translucent surfaces must stay translucent.
  it('ships the glass surfaces as alpha colours', () => {
    expect(css).toMatch(/--color-glass:\s*rgba\(/);
    expect(css).toMatch(/--color-glass-strong:\s*rgba\(/);
    expect(css).toContain('@utility panel');
    expect(css).toContain('@utility panel-solid');
  });

  it('keeps a coherent radius ramp', () => {
    const radii = [...css.matchAll(/--radius-([a-z0-9]+):\s*(\d+)px/g)].map(([, name, px]) => ({
      name,
      px: Number(px),
    }));
    expect(radii.length).toBeGreaterThanOrEqual(8);
    expect(Math.max(...radii.map((r) => r.px))).toBeLessThanOrEqual(24);
    for (const name of ['xs', 'sm', 'md']) {
      const token = radii.find((r) => r.name === name);
      expect(token, `--radius-${name}`).toBeDefined();
      expect(token!.px).toBeLessThanOrEqual(8);
    }
  });

  it('retires every paper-and-ink utility class', () => {
    const legacy = /(?:bg|text|border|accent|placeholder|ring|divide)-(?:paper|ink|rule|accent)(?:-[a-z0-9]+)?(?:\/\d+)?/;
    expect(report(legacy, authoredSources)).toBe('');
  });

  it('retires every Tailwind palette family and pure white or black fill', () => {
    const family =
      /(?:bg|text|border|ring|accent|divide|fill|stroke|outline|placeholder|from|via|to)-(?:emerald|sky|rose|cyan|violet|fuchsia|orange|yellow|lime|green|teal|indigo|blue|amber|zinc|slate|gray|neutral|stone)-[0-9]/;
    expect(report(family, authoredSources)).toBe('');
    expect(report(/(?:text|bg|border)-white|bg-black/, authoredSources)).toBe('');
    // Tailwind v3 gradient syntax is dead in v4; the ramp is bg-linear-to-*.
    expect(report(/bg-gradient-to/, authoredSources)).toBe('');
  });

  it('is a single fixed theme with no dark leftovers or switch machinery', () => {
    const joined = chromeSources.map((file) => readFileSync(file, 'utf8')).join('\n');
    expect(joined).not.toMatch(/(?<![\w-])dark:/);
    expect(joined).not.toContain('prefers-color-scheme');
    // Retired paper-and-ink palette.
    expect(joined).not.toMatch(/#faf8f5|#f3f0ea|#ebe6dd|#d9d2c6|#d9480f|#14110f/i);
    // Retired dark studio palette.
    expect(joined).not.toMatch(
      /#121110|#1a1917|#22211e|#2b2925|#36332e|#0a0a09|#0b0b0a|#302e29|#6b6860|#24221e|#f1efea|#b9b5ac|#938f86|#67635b|#e0824a|#f0a06a|#3a2619|#17120e|#6cb48c|#d9b23f|#e46f5f|#8ca8c4|#e6e2da|#161513|#181614/i,
    );
    expect(joined).not.toMatch(/Fraunces|@fontsource-variable/);
    expect(css).toContain('--font-display');
  });

  it('suppresses focus outlines nowhere', () => {
    expect(report(/outline-none|outline-hidden/, authoredSources)).toBe('');
  });

  // Motion is click feedback only, so it must exist and must collapse on request.
  it('keeps press feedback and honours reduced motion', () => {
    expect(css).toContain('@utility press');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('@import "tw-animate-css"');
    for (const file of [
      'src/App.tsx',
      'src/components/ui/Button.tsx',
      'src/components/ui/Segmented.tsx',
      'src/components/StepWizardNav.tsx',
      'src/components/home/HomeHero.tsx',
      'src/components/home/HomeStyles.tsx',
    ]) {
      expect(read(file), file).toContain('press');
    }
  });

  it('meets the contrast contract on the approved surfaces', () => {
    const {
      fg,
      'fg-2': fg2,
      'fg-3': fg3,
      brand,
      'on-brand': onBrand,
      'line-strong': lineStrong,
      focus,
    } = TOKENS;
    const {
      surface,
      'surface-2': surface2,
      'surface-3': surface3,
      'brand-soft': brandSoft,
      cta,
      'on-cta': onCta,
      err,
    } = TOKENS;
    expect(contrast(fg, surface)).toBeGreaterThanOrEqual(7);
    expect(contrast(fg2, surface2)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(fg3, surface2)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(brand, surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(brand, surface2)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(brand, surface3)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(brand, brandSoft)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(onBrand, brand)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(onBrand, err)).toBeGreaterThanOrEqual(4.5);
    // The call-to-action gradient runs cta-hi to cta, so both stops must clear
    // the bar against the white label.
    expect(contrast(onCta, cta)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(onCta, TOKENS['cta-hi'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(lineStrong, surface2)).toBeGreaterThanOrEqual(3);
    expect(contrast(focus, surface2)).toBeGreaterThanOrEqual(3);
    for (const semantic of ['ok', 'warn', 'err', 'info']) {
      expect(contrast(TOKENS[semantic], surface2), semantic).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps chrome colors out of the video rendering path', () => {
    const chromeHexes = [
      TOKENS.surface,
      TOKENS['surface-2'],
      TOKENS['surface-3'],
      TOKENS['surface-4'],
      TOKENS['surface-5'],
      TOKENS.fg,
      TOKENS['fg-2'],
      TOKENS['fg-3'],
      TOKENS.brand,
      TOKENS['line-strong'],
      TOKENS.focus,
    ]
      .map((hex) => hex.toLowerCase())
      // Pure white and black are legitimate video colours in any theme, so the
      // light card surface cannot be policed here.
      .filter((hex) => hex !== '#ffffff' && hex !== '#000000');
    const offenders = walk(join(repoRoot, 'src', 'render'))
      .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
      .flatMap((file) => {
        const text = readFileSync(file, 'utf8').toLowerCase();
        return chromeHexes.filter((hex) => text.includes(hex)).map((hex) => `${file}: ${hex}`);
      });
    expect(offenders.join('\n')).toBe('');
  });

  // A grid with no base track sizes to min-width:auto, so dense step content pushes the document sideways.
  it('keeps every grid track shrinkable on narrow viewports', () => {
    const offenders: string[] = [];
    for (const file of uiSources.filter((name) => name.endsWith('.tsx'))) {
      for (const match of readFileSync(file, 'utf8').matchAll(/className=(?:"|`)([^"`]*)/g)) {
        const tokens = match[1].split(/\s+/);
        if (!tokens.includes('grid')) continue;
        if (tokens.some((token) => /^grid-cols-/.test(token))) continue;
        offenders.push(`${file}: ${match[1].trim().slice(0, 70)}`);
      }
    }
    expect(offenders.join('\n')).toBe('');
  });

  it('floors phone touch targets through one shared breakpoint', () => {
    expect(css).toMatch(/input\[type='range'\] \{\n\s+block-size: 24px;/);
    expect(css).toMatch(/min-block-size: 40px;/);
    for (const file of ['src/components/ui/Button.tsx', 'src/components/ui/Segmented.tsx', 'src/components/StepWizardNav.tsx']) {
      expect(read(file), file).toContain('max-sm:min-h-');
    }
  });

  // The hero artwork carries meaning, so assistive tech must be able to read it.
  it('describes the home hero artwork', () => {
    const hero = read('src/components/home/HomeHero.tsx');
    expect(hero).toMatch(/<img[\s\S]*?alt="[^"]{10,}"/);
    expect(hero).not.toMatch(/<canvas|document\.createElement/);
  });

  // Home, puzzle and lyric render no rail, so they must not reserve a gutter for it.
  it('ties the rail gutter to the view that draws the rail', () => {
    const app = read('src/App.tsx');
    expect(app).toContain("railShown ? 'lg:ml-[232px]'");
    expect(app).not.toMatch(/lg:pl-\[256px\]/);
  });
});
