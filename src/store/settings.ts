export const BYOK_STORAGE_KEY = 'opengen_byok_settings_v1';
export const LEGACY_BYOK_STORAGE_KEY = 'zedking_byok_settings_v1';

export interface ByokSettings {
  geminiApiKey: string;
  groqApiKey: string;
  cloudflareAccountId: string;
  cloudflareApiToken: string;
}

export const EMPTY_BYOK_SETTINGS: ByokSettings = {
  geminiApiKey: '',
  groqApiKey: '',
  cloudflareAccountId: '',
  cloudflareApiToken: '',
};

export interface SettingsLoadResult {
  settings: ByokSettings;
  error: string | null;
}

function normalizeSettings(raw: unknown): ByokSettings {
  if (typeof raw !== 'object' || raw === null) {
    return { ...EMPTY_BYOK_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    geminiApiKey: typeof obj.geminiApiKey === 'string' ? obj.geminiApiKey : '',
    groqApiKey: typeof obj.groqApiKey === 'string' ? obj.groqApiKey : '',
    cloudflareAccountId:
      typeof obj.cloudflareAccountId === 'string' ? obj.cloudflareAccountId : '',
    cloudflareApiToken:
      typeof obj.cloudflareApiToken === 'string' ? obj.cloudflareApiToken : '',
  };
}

export function loadByokSettings(): SettingsLoadResult {
  try {
    const raw = window.localStorage.getItem(BYOK_STORAGE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      return { settings: normalizeSettings(parsed), error: null };
    }

    const legacyRaw = window.localStorage.getItem(LEGACY_BYOK_STORAGE_KEY);
    if (!legacyRaw) {
      return { settings: { ...EMPTY_BYOK_SETTINGS }, error: null };
    }

    const settings = normalizeSettings(JSON.parse(legacyRaw));
    try {
      window.localStorage.setItem(BYOK_STORAGE_KEY, JSON.stringify(settings));
    } catch (err) {
      return {
        settings,
        error:
          err instanceof Error
            ? `API keys loaded but could not be migrated to the new storage key: ${err.message}`
            : 'API keys loaded but could not be migrated to the new storage key.',
      };
    }
    return { settings, error: null };
  } catch (err) {
    return {
      settings: { ...EMPTY_BYOK_SETTINGS },
      error:
        err instanceof Error
          ? `Failed to read saved API keys from localStorage: ${err.message}`
          : 'Failed to read saved API keys from localStorage.',
    };
  }
}

export function saveByokSettings(next: ByokSettings): ByokSettings {
  const sanitized: ByokSettings = {
    geminiApiKey: next.geminiApiKey.trim(),
    groqApiKey: next.groqApiKey.trim(),
    cloudflareAccountId: next.cloudflareAccountId.trim(),
    cloudflareApiToken: next.cloudflareApiToken.trim(),
  };

  window.localStorage.setItem(BYOK_STORAGE_KEY, JSON.stringify(sanitized));
  return sanitized;
}

export function clearByokSettings(): ByokSettings {
  window.localStorage.removeItem(BYOK_STORAGE_KEY);
  window.localStorage.removeItem(LEGACY_BYOK_STORAGE_KEY);
  return { ...EMPTY_BYOK_SETTINGS };
}

export function countConfiguredKeys(settings: ByokSettings): number {
  let count = 0;
  if (settings.geminiApiKey.trim()) count += 1;
  if (settings.groqApiKey.trim()) count += 1;
  if (settings.cloudflareAccountId.trim() && settings.cloudflareApiToken.trim()) {
    count += 1;
  }
  return count;
}
