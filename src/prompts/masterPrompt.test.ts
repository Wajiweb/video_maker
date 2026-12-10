import { describe, expect, it } from 'vitest';
import { SCENE_LAYOUTS } from '../types/script';
import { STYLE_DIRECTIVES } from './masterPrompt';

describe('STYLE_DIRECTIVES', () => {
  it('only offers scene layouts the script schema accepts', () => {
    const offered = Object.entries(STYLE_DIRECTIVES).flatMap(([style, directive]) =>
      [...directive.schemaExtras.matchAll(/"layout":\s*([^,\n]+)/g)].flatMap(([, list]) =>
        [...list.matchAll(/"([a-z_]+)"/g)].map(([, name]) => ({ style, name })),
      ),
    );

    expect(offered.length).toBeGreaterThan(0);
    expect(
      offered.filter(({ name }) => !(SCENE_LAYOUTS as readonly string[]).includes(name)),
    ).toEqual([]);
  });
});
