import { alignOfflineWordRatio } from '../audio/aligner';
import { normalizePromptState, type PromptState } from '../prompts/promptState';
import {
  DEFAULT_AUDIO_MIX,
  DEFAULT_CAPTION_SETTINGS,
  MasterScriptSchema,
  normalizeAudioMix,
  normalizeCaptionSettings,
  type AudioMixSettings,
  type CaptionSettings,
  type MasterScript,
} from '../types/script';
import type { SyncedScene, SyncMode } from '../types/timeline';
import { parseMasterScript } from './scriptParser';

export const PROJECT_DRAFT_KEY = 'opengen_project_draft_v1';
export const LEGACY_PROJECT_DRAFT_KEY = 'zedking_project_draft_v1';
export const PROJECT_DRAFT_VERSION = 2;

export type WizardStepNumber = 1 | 2 | 3 | 4 | 5 | 6;

const MAX_STEP = 6;

function clampStep(value: unknown): WizardStepNumber {
  const numeric =
    typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : 1;
  return Math.min(MAX_STEP, Math.max(1, numeric)) as WizardStepNumber;
}

export interface ProjectDraft {
  version: number;
  savedAt: string;
  activeStep: WizardStepNumber;
  rawJson: string;
  script: MasterScript | null;
  promptState: PromptState;
  captionSettings: CaptionSettings;
  audioMix: AudioMixSettings;
  syncedScenes: SyncedScene[] | null;
  syncMode: SyncMode | null;
  audioFileName: string | null;
}

export interface DraftInput {
  activeStep: number;
  rawJson: string;
  script: MasterScript | null;
  promptState: PromptState;
  captionSettings: CaptionSettings;
  audioMix: AudioMixSettings;
  syncedScenes: SyncedScene[] | null;
  syncMode: SyncMode | null;
  audioFileName: string | null;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage) {
    return storage;
  }
  if (typeof window !== 'undefined') {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  }
  return null;
}

export function createEmptyDraft(): ProjectDraft {
  return {
    version: PROJECT_DRAFT_VERSION,
    savedAt: new Date(0).toISOString(),
    activeStep: 1,
    rawJson: '',
    script: null,
    promptState: normalizePromptState(null),
    captionSettings: { ...DEFAULT_CAPTION_SETTINGS },
    audioMix: { ...DEFAULT_AUDIO_MIX },
    syncedScenes: null,
    syncMode: null,
    audioFileName: null,
  };
}

export type SaveDraftResult =
  | { ok: true; savedAt: string }
  | { ok: false; error: string };

/**
 * Persists the active project draft to localStorage. Quota / privacy-mode
 * failures are surfaced as `{ ok: false }` instead of throwing.
 */
export function saveProjectDraft(
  input: DraftInput,
  storage?: StorageLike | null,
): SaveDraftResult {
  const target = resolveStorage(storage);
  if (!target) {
    return { ok: false, error: 'localStorage is not available in this browser.' };
  }

  const savedAt = new Date().toISOString();
  const draft: ProjectDraft = {
    version: PROJECT_DRAFT_VERSION,
    savedAt,
    activeStep: clampStep(input.activeStep),
    rawJson: input.rawJson,
    script: input.script,
    promptState: normalizePromptState(input.promptState),
    captionSettings: normalizeCaptionSettings(input.captionSettings),
    audioMix: normalizeAudioMix(input.audioMix),
    syncedScenes: input.syncedScenes,
    syncMode: input.syncMode,
    audioFileName: input.audioFileName,
  };

  try {
    target.setItem(PROJECT_DRAFT_KEY, JSON.stringify(draft));
    return { ok: true, savedAt };
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    const message =
      name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED'
        ? 'Browser storage is full. Clear old projects to keep autosave working.'
        : err instanceof Error
          ? err.message
          : 'Unable to write project draft to localStorage.';
    return { ok: false, error: message };
  }
}

function sanitizeSyncedScenes(value: unknown): SyncedScene[] | null {
  if (!Array.isArray(value) || value.length === 0) {
    return null;
  }
  const valid = value.every((item) => {
    if (typeof item !== 'object' || item === null) return false;
    const scene = item as Record<string, unknown>;
    return (
      typeof scene.id === 'number' &&
      typeof scene.startSec === 'number' &&
      typeof scene.endSec === 'number' &&
      Array.isArray(scene.words) &&
      typeof scene.narration === 'string'
    );
  });
  return valid ? (value as SyncedScene[]) : null;
}

export type LoadDraftResult =
  | { draft: ProjectDraft | null; error: null }
  | { draft: null; error: string };

const V1_STEP_MAP: Record<number, WizardStepNumber> = { 1: 1, 2: 3, 3: 4, 4: 5 };

/**
 * Upgrades a persisted draft to the current shape. Version 1 drafts were
 * written by the 4-step wizard, so their step numbers are remapped onto the
 * 6-step flow (script and voice moved one step later).
 */
export function migrateDraft(
  raw: Record<string, unknown>,
): Record<string, unknown> {
  const version = typeof raw.version === 'number' ? raw.version : 1;
  if (version >= PROJECT_DRAFT_VERSION) {
    return raw;
  }
  const legacyStep = typeof raw.activeStep === 'number' ? raw.activeStep : 1;
  return {
    ...raw,
    version: PROJECT_DRAFT_VERSION,
    activeStep: V1_STEP_MAP[legacyStep] ?? 1,
  };
}

export function loadProjectDraft(storage?: StorageLike | null): LoadDraftResult {
  const target = resolveStorage(storage);
  if (!target) {
    return { draft: null, error: null };
  }

  let raw: string | null;
  let fromLegacyKey = false;
  try {
    raw = target.getItem(PROJECT_DRAFT_KEY);
    if (!raw) {
      raw = target.getItem(LEGACY_PROJECT_DRAFT_KEY);
      fromLegacyKey = raw !== null;
    }
  } catch (err) {
    return {
      draft: null,
      error: err instanceof Error ? err.message : 'Unable to read the saved draft.',
    };
  }

  if (!raw) {
    return { draft: null, error: null };
  }

  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (typeof parsed !== 'object' || parsed === null) {
      return { draft: null, error: null };
    }
    const source = migrateDraft(parsed);

    let script: MasterScript | null = null;
    if (source.script && typeof source.script === 'object') {
      const validated = MasterScriptSchema.safeParse(source.script);
      script = validated.success ? validated.data : null;
    }

    const syncModeRaw = source.syncMode;
    const syncMode: SyncMode | null =
      syncModeRaw === 'groq_whisper' ||
      syncModeRaw === 'offline_ratio' ||
      syncModeRaw === 'tap_sync'
        ? syncModeRaw
        : null;

    const draft: ProjectDraft = {
      version: PROJECT_DRAFT_VERSION,
      savedAt: typeof source.savedAt === 'string' ? source.savedAt : '',
      activeStep: clampStep(source.activeStep),
      rawJson: typeof source.rawJson === 'string' ? source.rawJson : '',
      script,
      promptState: normalizePromptState(source.promptState),
      captionSettings: normalizeCaptionSettings(source.captionSettings),
      audioMix: normalizeAudioMix(source.audioMix),
      syncedScenes: sanitizeSyncedScenes(source.syncedScenes),
      syncMode,
      audioFileName:
        typeof source.audioFileName === 'string' ? source.audioFileName : null,
    };

    if (fromLegacyKey) {
      // Best-effort: autosave rewrites the new key on the next edit.
      try {
        target.setItem(PROJECT_DRAFT_KEY, JSON.stringify(draft));
      } catch {
        // Ignore: the loaded draft is still returned to the caller.
      }
    }

    return { draft, error: null };
  } catch (err) {
    return {
      draft: null,
      error:
        err instanceof Error
          ? `Saved draft was corrupted and has been ignored: ${err.message}`
          : 'Saved draft was corrupted and has been ignored.',
    };
  }
}

export function clearProjectDraft(storage?: StorageLike | null): void {
  const target = resolveStorage(storage);
  if (!target) return;
  try {
    target.removeItem(PROJECT_DRAFT_KEY);
    target.removeItem(LEGACY_PROJECT_DRAFT_KEY);
  } catch {
    // Ignore best-effort cleanup failures
  }
}

export interface StepAdvanceInput {
  step: WizardStepNumber;
  rawJson: string;
  script: MasterScript | null;
  syncedScenes: SyncedScene[] | null;
  audioDurationSec: number | null;
}

export type StepAdvanceResult =
  | {
      ok: true;
      script: MasterScript | null;
      normalizedRawJson: string | null;
      syncedScenes: SyncedScene[] | null;
      syncMode: SyncMode | null;
      notice: string | null;
    }
  | { ok: false; error: string };

/**
 * Pure prerequisite resolver for the 6-step wizard. Normalizes script JSON
 * before leaving Step 3 and auto-runs Offline Word-Ratio sync before Step 5.
 */
export function resolveStepAdvance(input: StepAdvanceInput): StepAdvanceResult {
  const base = {
    ok: true as const,
    script: input.script,
    normalizedRawJson: null as string | null,
    syncedScenes: input.syncedScenes,
    syncMode: null as SyncMode | null,
    notice: null as string | null,
  };

  switch (input.step) {
    case 1:
    case 2:
      return base;

    case 3: {
      const trimmed = input.rawJson.trim();
      if (trimmed) {
        const parsed = parseMasterScript(trimmed);
        if (!parsed.ok) {
          return {
            ok: false,
            error: `Script JSON needs attention: ${parsed.errors[0]}`,
          };
        }
        return {
          ...base,
          script: parsed.script,
          normalizedRawJson: JSON.stringify(parsed.script, null, 2),
        };
      }
      if (!input.script) {
        return {
          ok: false,
          error: 'Paste a Master Script JSON in Step 3 (or load a demo) before continuing.',
        };
      }
      return base;
    }

    case 4: {
      if (input.syncedScenes && input.syncedScenes.length > 0) {
        if (input.audioDurationSec === null || input.audioDurationSec <= 0) {
          return {
            ok: false,
            error:
              'Re-attach the voiceover in Step 4 — scene timings survive a reload, but the decoded audio is never stored.',
          };
        }
        return base;
      }
      if (!input.script) {
        return { ok: false, error: 'Load a script in Step 3 before syncing audio.' };
      }
      if (input.audioDurationSec === null || input.audioDurationSec <= 0) {
        return {
          ok: false,
          error:
            'Add a voiceover in Step 4 (upload or Gemini TTS) so scene timings can be computed.',
        };
      }
      const synced = alignOfflineWordRatio(input.script.scenes, input.audioDurationSec);
      return {
        ...base,
        syncedScenes: synced,
        syncMode: 'offline_ratio',
        notice: 'Timings auto-synced with Offline Word-Ratio so you can keep moving.',
      };
    }

    case 5:
    case 6:
      return base;

    default: {
      const exhaustive: never = input.step;
      return exhaustive;
    }
  }
}
