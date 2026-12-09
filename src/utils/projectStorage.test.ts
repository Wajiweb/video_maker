import { describe, expect, it } from 'vitest';
import { alignOfflineWordRatio } from '../audio/aligner';
import { SAMPLE_3_SCENE_JSON, SAMPLE_3_SCENE_SCRIPT } from '../prompts/masterPrompt';
import { DEFAULT_PROMPT_STATE, type PromptState } from '../prompts/promptState';
import { DEFAULT_AUDIO_MIX, type AudioMixSettings, type CaptionSettings } from '../types/script';
import {
  clearProjectDraft,
  createEmptyDraft,
  LEGACY_PROJECT_DRAFT_KEY,
  loadProjectDraft,
  migrateDraft,
  PROJECT_DRAFT_KEY,
  PROJECT_DRAFT_VERSION,
  resolveStepAdvance,
  saveProjectDraft,
} from './projectStorage';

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

const CAPTIONS: CaptionSettings = {
  style: 'karaoke_pill',
  position: 'center',
  scale: 1.25,
  enabled: true,
  colorPreset: 'theme',
};

const AUDIO_MIX: AudioMixSettings = {
  bgmMode: 'manual',
  bgmMood: 'upbeat',
  bgmVolume: 0.35,
  sfxVolume: 0.8,
  ambience: 'auto',
  ambienceVolume: 0.35,
};

const PROMPT_STATE: PromptState = {
  ...DEFAULT_PROMPT_STATE,
  workflowMode: 'director_chat',
  puzzleThinkingSec: 9,
};

describe('projectStorage draft round-trip', () => {
  it('saves and restores the draft with normalized fields', () => {
    const storage = createMemoryStorage();
    const syncedScenes = alignOfflineWordRatio(SAMPLE_3_SCENE_SCRIPT.scenes, 12);

    const saveResult = saveProjectDraft(
      {
        activeStep: 4,
        rawJson: SAMPLE_3_SCENE_JSON,
        script: SAMPLE_3_SCENE_SCRIPT,
        promptState: PROMPT_STATE,
        captionSettings: CAPTIONS,
        audioMix: AUDIO_MIX,
        syncedScenes,
        syncMode: 'offline_ratio',
        audioFileName: 'voice.mp3',
      },
      storage,
    );
    expect(saveResult.ok).toBe(true);

    const loaded = loadProjectDraft(storage);
    expect(loaded.error).toBeNull();
    const draft = loaded.draft;
    expect(draft).not.toBeNull();
    expect(draft?.activeStep).toBe(4);
    expect(draft?.script?.title).toBe(SAMPLE_3_SCENE_SCRIPT.title);
    expect(draft?.captionSettings).toEqual(CAPTIONS);
    expect(draft?.audioMix).toEqual(AUDIO_MIX);
    expect(draft?.promptState.workflowMode).toBe('director_chat');
    expect(draft?.promptState.puzzleThinkingSec).toBe(9);
    expect(draft?.syncedScenes).toHaveLength(SAMPLE_3_SCENE_SCRIPT.scenes.length);
    expect(draft?.syncMode).toBe('offline_ratio');
    expect(draft?.audioFileName).toBe('voice.mp3');
  });

  it('clamps the active step into the 1..6 wizard range', () => {
    const storage = createMemoryStorage();
    const base = {
      rawJson: '',
      script: null,
      promptState: DEFAULT_PROMPT_STATE,
      captionSettings: CAPTIONS,
      audioMix: AUDIO_MIX,
      syncedScenes: null,
      syncMode: null,
      audioFileName: null,
    };

    saveProjectDraft({ ...base, activeStep: 0 }, storage);
    expect(loadProjectDraft(storage).draft?.activeStep).toBe(1);

    saveProjectDraft({ ...base, activeStep: 9 }, storage);
    expect(loadProjectDraft(storage).draft?.activeStep).toBe(6);

    saveProjectDraft({ ...base, activeStep: Number.NaN }, storage);
    expect(loadProjectDraft(storage).draft?.activeStep).toBe(1);
  });

  it('ignores corrupted JSON and reports the recovery reason', () => {
    const storage = createMemoryStorage();
    storage.setItem(PROJECT_DRAFT_KEY, '{ this is not json');

    const loaded = loadProjectDraft(storage);
    expect(loaded.draft).toBeNull();
    expect(loaded.error).toContain('corrupted');
  });

  it('reports quota failures instead of throwing', () => {
    const storage = createMemoryStorage();
    storage.setItem = () => {
      const err = new Error('quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    };

    const result = saveProjectDraft(
      {
        activeStep: 1,
        rawJson: '',
        script: null,
        promptState: DEFAULT_PROMPT_STATE,
        captionSettings: CAPTIONS,
        audioMix: AUDIO_MIX,
        syncedScenes: null,
        syncMode: null,
        audioFileName: null,
      },
      storage,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain('storage is full');
    }
  });

  it('clears the saved draft and returns an empty draft by default', () => {
    const storage = createMemoryStorage();
    storage.setItem(PROJECT_DRAFT_KEY, '{}');
    clearProjectDraft(storage);
    expect(storage.getItem(PROJECT_DRAFT_KEY)).toBeNull();
    expect(loadProjectDraft(storage).draft).toBeNull();
    expect(createEmptyDraft().activeStep).toBe(1);
    expect(createEmptyDraft().audioMix).toEqual(DEFAULT_AUDIO_MIX);
    expect(createEmptyDraft().promptState).toEqual(DEFAULT_PROMPT_STATE);
  });
});

describe('resolveStepAdvance', () => {
  const baseInput = {
    rawJson: '',
    script: null,
    syncedScenes: null,
    audioDurationSec: null,
  };

  it('always allows leaving Step 1 and Step 2', () => {
    for (const step of [1, 2] as const) {
      const result = resolveStepAdvance({ ...baseInput, step });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.normalizedRawJson).toBeNull();
        expect(result.notice).toBeNull();
      }
    }
  });

  it('normalizes valid Step 3 JSON and rejects invalid JSON', () => {
    const ok = resolveStepAdvance({
      ...baseInput,
      step: 3,
      rawJson: SAMPLE_3_SCENE_JSON,
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.script?.title).toBe(SAMPLE_3_SCENE_SCRIPT.title);
      expect(ok.normalizedRawJson).toContain('"title"');
    }

    const bad = resolveStepAdvance({
      ...baseInput,
      step: 3,
      rawJson: '{"title": 42}',
    });
    expect(bad.ok).toBe(false);

    const empty = resolveStepAdvance({ ...baseInput, step: 3 });
    expect(empty.ok).toBe(false);
    if (!empty.ok) {
      expect(empty.error).toContain('Step 3');
    }
  });

  it('auto-runs offline word-ratio sync for Step 4 when audio exists', () => {
    const result = resolveStepAdvance({
      step: 4,
      rawJson: SAMPLE_3_SCENE_JSON,
      script: SAMPLE_3_SCENE_SCRIPT,
      syncedScenes: null,
      audioDurationSec: 14,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.syncMode).toBe('offline_ratio');
      expect(result.syncedScenes).toHaveLength(
        SAMPLE_3_SCENE_SCRIPT.scenes.length,
      );
      expect(result.syncedScenes?.[0].endSec).toBeGreaterThan(0);
      expect(result.notice).toBeTruthy();
    }
  });

  it('preserves existing sync on Step 4 and blocks the stale post-reload timeline', () => {
    const synced = alignOfflineWordRatio(SAMPLE_3_SCENE_SCRIPT.scenes, 12);
    const preserved = resolveStepAdvance({
      step: 4,
      rawJson: SAMPLE_3_SCENE_JSON,
      script: SAMPLE_3_SCENE_SCRIPT,
      syncedScenes: synced,
      audioDurationSec: 12,
    });
    expect(preserved.ok).toBe(true);
    if (preserved.ok) {
      expect(preserved.syncedScenes).toBe(synced);
      expect(preserved.notice).toBeNull();
    }

    // Timings persist in the draft while the decoded AudioBuffer cannot.
    const staleTimeline = resolveStepAdvance({
      step: 4,
      rawJson: SAMPLE_3_SCENE_JSON,
      script: SAMPLE_3_SCENE_SCRIPT,
      syncedScenes: synced,
      audioDurationSec: null,
    });
    expect(staleTimeline.ok).toBe(false);
    if (!staleTimeline.ok) {
      expect(staleTimeline.error).toContain('Re-attach the voiceover');
    }

    const noAudio = resolveStepAdvance({
      step: 4,
      rawJson: SAMPLE_3_SCENE_JSON,
      script: SAMPLE_3_SCENE_SCRIPT,
      syncedScenes: null,
      audioDurationSec: null,
    });
    expect(noAudio.ok).toBe(false);
    if (!noAudio.ok) {
      expect(noAudio.error).toContain('voiceover');
    }

    const noScript = resolveStepAdvance({
      ...baseInput,
      step: 4,
      audioDurationSec: 14,
    });
    expect(noScript.ok).toBe(false);
    if (!noScript.ok) {
      expect(noScript.error).toContain('Step 3');
    }
  });

  it('always allows leaving Step 5 and Step 6', () => {
    for (const step of [5, 6] as const) {
      const result = resolveStepAdvance({ ...baseInput, step });
      expect(result.ok).toBe(true);
    }
  });
});

describe('draft storage key migration', () => {
  it('loads a legacy-keyed draft and writes it under the new key', () => {
    const storage = createMemoryStorage();
    storage.setItem(
      LEGACY_PROJECT_DRAFT_KEY,
      JSON.stringify({
        version: 1,
        savedAt: '2026-01-01T00:00:00.000Z',
        activeStep: 3,
        rawJson: SAMPLE_3_SCENE_JSON,
        script: SAMPLE_3_SCENE_SCRIPT,
        captionSettings: CAPTIONS,
        audioMix: AUDIO_MIX,
        syncedScenes: null,
        syncMode: null,
        audioFileName: 'legacy.mp3',
      }),
    );

    const loaded = loadProjectDraft(storage);
    expect(loaded.error).toBeNull();
    // v1 step 3 (voice) becomes v2 step 4.
    expect(loaded.draft?.activeStep).toBe(4);
    expect(loaded.draft?.script?.title).toBe(SAMPLE_3_SCENE_SCRIPT.title);
    expect(loaded.draft?.audioFileName).toBe('legacy.mp3');
    expect(loaded.draft?.version).toBe(PROJECT_DRAFT_VERSION);
    // Missing promptState falls back to defaults instead of failing the load.
    expect(loaded.draft?.promptState).toEqual(DEFAULT_PROMPT_STATE);

    const migratedRaw = storage.getItem(PROJECT_DRAFT_KEY);
    expect(migratedRaw).not.toBeNull();
    expect(JSON.parse(migratedRaw as string).version).toBe(PROJECT_DRAFT_VERSION);
  });

  it('prefers the new key when both keys are present', () => {
    const storage = createMemoryStorage();
    storage.setItem(
      LEGACY_PROJECT_DRAFT_KEY,
      JSON.stringify({ version: 1, activeStep: 1, audioFileName: 'legacy.mp3' }),
    );
    storage.setItem(
      PROJECT_DRAFT_KEY,
      JSON.stringify({
        version: PROJECT_DRAFT_VERSION,
        activeStep: 2,
        audioFileName: 'current.mp3',
      }),
    );

    const loaded = loadProjectDraft(storage);
    expect(loaded.draft?.activeStep).toBe(2);
    expect(loaded.draft?.audioFileName).toBe('current.mp3');
  });

  it('remaps every version 1 step onto the 6-step flow', () => {
    expect(migrateDraft({ version: 1, activeStep: 1 }).activeStep).toBe(1);
    expect(migrateDraft({ version: 1, activeStep: 2 }).activeStep).toBe(3);
    expect(migrateDraft({ version: 1, activeStep: 3 }).activeStep).toBe(4);
    expect(migrateDraft({ version: 1, activeStep: 4 }).activeStep).toBe(5);
    // Unknown legacy steps fall back to the start of the flow.
    expect(migrateDraft({ version: 1, activeStep: 9 }).activeStep).toBe(1);
    expect(migrateDraft({ version: 1 }).version).toBe(PROJECT_DRAFT_VERSION);
    expect(migrateDraft({ activeStep: 2 }).activeStep).toBe(3);
  });

  it('leaves a current-version draft untouched', () => {
    const current = { version: PROJECT_DRAFT_VERSION, activeStep: 2 };
    expect(migrateDraft(current)).toBe(current);
  });

  it('clears both the new and legacy draft keys', () => {
    const storage = createMemoryStorage();
    storage.setItem(PROJECT_DRAFT_KEY, '{}');
    storage.setItem(LEGACY_PROJECT_DRAFT_KEY, '{}');
    clearProjectDraft(storage);
    expect(storage.getItem(PROJECT_DRAFT_KEY)).toBeNull();
    expect(storage.getItem(LEGACY_PROJECT_DRAFT_KEY)).toBeNull();
  });
});
