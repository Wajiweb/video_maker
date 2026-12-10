import { alignOfflineWordRatio } from '../audio/aligner';
import { normalizePromptState, type PromptState } from '../prompts/promptState';
import type {
  ActingMode,
  CameraMode,
  EndScreenConfig,
  RenderQuality,
  VisualMode,
} from '../render/director';
import {
  DEFAULT_AUDIO_MIX,
  DEFAULT_CAPTION_SETTINGS,
  MasterScriptSchema,
  normalizeAudioMix,
  normalizeCaptionSettings,
  SceneSchema,
  type AudioMixSettings,
  type CaptionSettings,
  type MasterScript,
  type Scene,
} from '../types/script';
import type { SyncedScene, SyncMode } from '../types/timeline';
import { formatZodErrors, parseMasterScript } from './scriptParser';

export const PROJECT_DRAFT_KEY = 'opengen_project_draft_v1';
export const LEGACY_PROJECT_DRAFT_KEY = 'zedking_project_draft_v1';
export const PROJECT_DRAFT_VERSION = 3;

export type WizardStepNumber = 1 | 2 | 3 | 4 | 5 | 6;
export type StudioMode = 'story' | 'puzzle' | 'lyric';

const MAX_STEP = 6;

const VISUAL_MODES: readonly VisualMode[] = ['procedural', 'ai_images'];
const ACTING_MODES: readonly ActingMode[] = ['auto', 'script_only', 'off'];
const CAMERA_MODES: readonly CameraMode[] = ['director_cuts', 'slow_zoom'];
const RENDER_QUALITIES: readonly RenderQuality[] = ['1080p', '720p'];
const STUDIO_MODES: readonly StudioMode[] = ['story', 'puzzle', 'lyric'];

function clampStep(value: unknown): WizardStepNumber {
  const numeric =
    typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : 1;
  return Math.min(MAX_STEP, Math.max(1, numeric)) as WizardStepNumber;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function pickEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T,
): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

export interface DraftSettings {
  visualMode: VisualMode;
  actingMode: ActingMode;
  cameraMode: CameraMode;
  characterSeed: number;
  endScreen: EndScreenConfig;
  exportQuality: RenderQuality;
  studioMode: StudioMode;
}

export function createDefaultDraftSettings(): DraftSettings {
  return {
    visualMode: 'procedural',
    actingMode: 'auto',
    cameraMode: 'director_cuts',
    characterSeed: 1,
    endScreen: { enabled: false, ctaText: 'Follow for Part 2!' },
    exportQuality: '1080p',
    studioMode: 'story',
  };
}

function normalizeEndScreen(value: unknown, fallback: EndScreenConfig): EndScreenConfig {
  if (typeof value !== 'object' || value === null) {
    return { ...fallback };
  }
  const obj = value as Record<string, unknown>;
  return {
    enabled: obj.enabled === true,
    ctaText: typeof obj.ctaText === 'string' ? obj.ctaText : fallback.ctaText,
  };
}

function normalizeCharacterSeed(value: unknown, fallback: number): number {
  if (!isFiniteNumber(value) || value < 1) {
    return fallback;
  }
  return Math.round(value);
}

export function normalizeDraftSettings(raw: unknown): DraftSettings {
  const defaults = createDefaultDraftSettings();
  if (typeof raw !== 'object' || raw === null) {
    return defaults;
  }
  const obj = raw as Record<string, unknown>;
  return {
    visualMode: pickEnum(obj.visualMode, VISUAL_MODES, defaults.visualMode),
    actingMode: pickEnum(obj.actingMode, ACTING_MODES, defaults.actingMode),
    cameraMode: pickEnum(obj.cameraMode, CAMERA_MODES, defaults.cameraMode),
    characterSeed: normalizeCharacterSeed(obj.characterSeed, defaults.characterSeed),
    endScreen: normalizeEndScreen(obj.endScreen, defaults.endScreen),
    exportQuality: pickEnum(obj.exportQuality, RENDER_QUALITIES, defaults.exportQuality),
    studioMode: pickEnum(obj.studioMode, STUDIO_MODES, defaults.studioMode),
  };
}

export interface ProjectDraft extends DraftSettings {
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

export interface DraftInput extends Partial<DraftSettings> {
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
    ...createDefaultDraftSettings(),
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
    ...normalizeDraftSettings(input),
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

interface RecoveryResult<T> {
  value: T;
  warnings: string[];
}

function firstIssue(error: Parameters<typeof formatZodErrors>[0]): string {
  return formatZodErrors(error)[0] ?? 'unknown validation error';
}

function isTimedWord(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const word = value as Record<string, unknown>;
  return (
    typeof word.word === 'string' &&
    isFiniteNumber(word.startSec) &&
    isFiniteNumber(word.endSec)
  );
}

function isSyncedSceneShape(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const scene = value as Record<string, unknown>;
  return (
    typeof scene.id === 'number' &&
    isFiniteNumber(scene.startSec) &&
    isFiniteNumber(scene.endSec) &&
    typeof scene.narration === 'string' &&
    Array.isArray(scene.words) &&
    scene.words.every(isTimedWord)
  );
}

/**
 * Keeps every scene whose timing payload is intact and reports the ones that
 * were dropped, instead of discarding the whole timeline.
 */
function recoverSyncedScenes(value: unknown): RecoveryResult<SyncedScene[] | null> {
  if (value === undefined || value === null) {
    return { value: null, warnings: [] };
  }
  if (!Array.isArray(value)) {
    return {
      value: null,
      warnings: [
        'Saved scene timings were unreadable and were dropped. Re-run sync in Step 4.',
      ],
    };
  }
  if (value.length === 0) {
    return { value: null, warnings: [] };
  }

  const kept: SyncedScene[] = [];
  const dropped: number[] = [];
  value.forEach((item, index) => {
    if (isSyncedSceneShape(item)) {
      kept.push(item as SyncedScene);
    } else {
      dropped.push(index + 1);
    }
  });

  const warnings =
    dropped.length > 0
      ? [
          `Dropped ${dropped.length} saved scene timeline${
            dropped.length === 1 ? '' : 's'
          } (position ${dropped.join(', ')}). Re-run sync in Step 4 to rebuild them.`,
        ]
      : [];

  return { value: kept.length > 0 ? kept : null, warnings };
}

/**
 * Restores a script even when some scenes are invalid: valid scenes are kept
 * and the dropped ones are reported. Raw JSON is never touched.
 */
function recoverScript(value: unknown): RecoveryResult<MasterScript | null> {
  if (value === undefined || value === null) {
    return { value: null, warnings: [] };
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    return {
      value: null,
      warnings: [
        'Saved script could not be restored (not a script object). The pasted JSON is unchanged in Step 3.',
      ],
    };
  }

  const direct = MasterScriptSchema.safeParse(value);
  if (direct.success) {
    return { value: direct.data, warnings: [] };
  }

  const raw = value as Record<string, unknown>;
  const scenes = Array.isArray(raw.scenes) ? raw.scenes : [];
  const kept: Scene[] = [];
  const dropped: string[] = [];
  scenes.forEach((scene, index) => {
    const parsed = SceneSchema.safeParse(scene);
    if (parsed.success) {
      kept.push(parsed.data);
    } else {
      dropped.push(`scene ${index + 1} (${firstIssue(parsed.error)})`);
    }
  });

  if (kept.length > 0) {
    const repaired = MasterScriptSchema.safeParse({ ...raw, scenes: kept });
    if (repaired.success) {
      return {
        value: repaired.data,
        warnings: dropped.map(
          (entry) =>
            `Saved script dropped ${entry}. The pasted JSON is unchanged in Step 3.`,
        ),
      };
    }
  }

  return {
    value: null,
    warnings: [
      `Saved script could not be restored (${firstIssue(
        direct.error,
      )}). The pasted JSON is unchanged in Step 3.`,
    ],
  };
}

export interface LoadDraftResult {
  draft: ProjectDraft | null;
  error: string | null;
  warnings: string[];
}

const V1_STEP_MAP: Record<number, WizardStepNumber> = { 1: 1, 2: 3, 3: 4, 4: 5 };

/**
 * Upgrades a persisted draft to the current shape. Version 1 drafts were
 * written by the 4-step wizard, so their step numbers are remapped onto the
 * 6-step flow; version 2 drafts gain the studio settings with safe defaults.
 */
export function migrateDraft(
  raw: Record<string, unknown>,
): Record<string, unknown> {
  const version = typeof raw.version === 'number' ? raw.version : 1;
  if (version >= PROJECT_DRAFT_VERSION) {
    return raw;
  }

  let next: Record<string, unknown> = { ...raw };
  if (version < 2) {
    const legacyStep = typeof raw.activeStep === 'number' ? raw.activeStep : 1;
    next.activeStep = V1_STEP_MAP[legacyStep] ?? 1;
  }
  if (version < 3) {
    const defaults = createDefaultDraftSettings() as unknown as Record<string, unknown>;
    for (const [key, value] of Object.entries(defaults)) {
      if (next[key] === undefined) {
        next[key] = value;
      }
    }
  }
  next.version = PROJECT_DRAFT_VERSION;
  return next;
}

export function loadProjectDraft(storage?: StorageLike | null): LoadDraftResult {
  const target = resolveStorage(storage);
  if (!target) {
    return { draft: null, error: null, warnings: [] };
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
      warnings: [],
    };
  }

  if (!raw) {
    return { draft: null, error: null, warnings: [] };
  }

  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {
        draft: null,
        error: 'Saved draft was corrupted and has been ignored: not a draft object.',
        warnings: [],
      };
    }
    const source = migrateDraft(parsed);

    const scriptRecovery = recoverScript(source.script);
    const timelineRecovery = recoverSyncedScenes(source.syncedScenes);
    const warnings = [...scriptRecovery.warnings, ...timelineRecovery.warnings];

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
      script: scriptRecovery.value,
      promptState: normalizePromptState(source.promptState),
      captionSettings: normalizeCaptionSettings(source.captionSettings),
      audioMix: normalizeAudioMix(source.audioMix),
      syncedScenes: timelineRecovery.value,
      syncMode,
      audioFileName:
        typeof source.audioFileName === 'string' ? source.audioFileName : null,
      ...normalizeDraftSettings(source),
    };

    if (fromLegacyKey || warnings.length > 0) {
      // Best-effort: rewrite so a half-recovered draft stops failing on reload.
      try {
        target.setItem(PROJECT_DRAFT_KEY, JSON.stringify(draft));
      } catch {
        // Ignore: the loaded draft is still returned to the caller.
      }
    }

    return { draft, error: null, warnings };
  } catch (err) {
    return {
      draft: null,
      error:
        err instanceof Error
          ? `Saved draft was corrupted and has been ignored: ${err.message}`
          : 'Saved draft was corrupted and has been ignored.',
      warnings: [],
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

/**
 * Removes only draft entries that can never be parsed again, so an
 * unrecoverable draft stops failing on every load. Returns whether anything
 * was removed.
 */
export function clearCorruptDraft(storage?: StorageLike | null): boolean {
  const target = resolveStorage(storage);
  if (!target) return false;

  let removed = false;
  for (const key of [PROJECT_DRAFT_KEY, LEGACY_PROJECT_DRAFT_KEY]) {
    try {
      const value = target.getItem(key);
      if (value === null) continue;
      const parsed: unknown = JSON.parse(value);
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        continue;
      }
      target.removeItem(key);
      removed = true;
    } catch {
      try {
        target.removeItem(key);
        removed = true;
      } catch {
        // Ignore best-effort cleanup failures
      }
    }
  }
  return removed;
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
