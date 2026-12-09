import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BYOK_STORAGE_KEY,
  clearByokSettings,
  countConfiguredKeys,
  EMPTY_BYOK_SETTINGS,
  LEGACY_BYOK_STORAGE_KEY,
  loadByokSettings,
  saveByokSettings,
} from './settings';

function createMemoryStorage(): {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
  snapshot: () => Map<string, string>;
} {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
    snapshot: () => store,
  };
}

function stubWindow(storage: ReturnType<typeof createMemoryStorage>): void {
  vi.stubGlobal('window', { localStorage: storage });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('BYOK settings storage', () => {
  it('migrates a legacy-only key to the new key', () => {
    const storage = createMemoryStorage();
    storage.setItem(
      LEGACY_BYOK_STORAGE_KEY,
      JSON.stringify({
        geminiApiKey: 'g-key',
        groqApiKey: 'q-key',
        cloudflareAccountId: 'acct',
        cloudflareApiToken: 'token',
      }),
    );
    stubWindow(storage);

    const { settings, error } = loadByokSettings();
    expect(error).toBeNull();
    expect(countConfiguredKeys(settings)).toBe(3);
    expect(JSON.parse(storage.getItem(BYOK_STORAGE_KEY) as string)).toEqual(settings);
  });

  it('prefers the new key when both keys are present', () => {
    const storage = createMemoryStorage();
    storage.setItem(LEGACY_BYOK_STORAGE_KEY, JSON.stringify({ geminiApiKey: 'legacy' }));
    storage.setItem(BYOK_STORAGE_KEY, JSON.stringify({ geminiApiKey: 'current' }));
    stubWindow(storage);

    const { settings, error } = loadByokSettings();
    expect(error).toBeNull();
    expect(settings.geminiApiKey).toBe('current');
  });

  it('reports a corrupted legacy payload without throwing', () => {
    const storage = createMemoryStorage();
    storage.setItem(LEGACY_BYOK_STORAGE_KEY, '{ not json');
    stubWindow(storage);

    const { settings, error } = loadByokSettings();
    expect(settings).toEqual(EMPTY_BYOK_SETTINGS);
    expect(error).toContain('localStorage');
  });

  it('trims values on save and clears both keys', () => {
    const storage = createMemoryStorage();
    stubWindow(storage);

    const saved = saveByokSettings({
      geminiApiKey: '  g-key  ',
      groqApiKey: '',
      cloudflareAccountId: ' acct ',
      cloudflareApiToken: ' token ',
    });
    expect(saved.geminiApiKey).toBe('g-key');
    expect(countConfiguredKeys(saved)).toBe(2);
    expect(JSON.parse(storage.getItem(BYOK_STORAGE_KEY) as string)).toEqual(saved);

    storage.setItem(LEGACY_BYOK_STORAGE_KEY, '{}');
    expect(clearByokSettings()).toEqual(EMPTY_BYOK_SETTINGS);
    expect(storage.getItem(BYOK_STORAGE_KEY)).toBeNull();
    expect(storage.getItem(LEGACY_BYOK_STORAGE_KEY)).toBeNull();
  });
});
