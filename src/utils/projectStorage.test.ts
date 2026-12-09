import { describe, expect, it } from 'vitest';
import { alignOfflineWordRatio } from '../audio/aligner';
import { SAMPLE_3_SCENE_JSON, SAMPLE_3_SCENE_SCRIPT } from '../prompts/masterPrompt';
import { DEFAULT_AUDIO_MIX, type AudioMixSettings, type CaptionSettings } from '../types/script';
import {
  clearProjectDraft,
  createEmptyDraft,
  loadProjectDraft,
  PROJECT_DRAFT_KEY,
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
};

const AUDIO_MIX: AudioMixSettings = {
  bgmMood: 'upbeat',
  bgmVolume: 0.35,
  sfxVolume: 0.8,
};

describe('projectStorage draft round-trip', () => {
  it('saves and restores the draft with normalized fields', () => {
    const storage = createMemoryStorage();
    const syncedScenes = alignOfflineWordRatio(SAMPLE_3_SCENE_SCRIPT.scenes, 12);

    const saveResult = saveProjectDraft(
      {
        activeStep: 3,
        rawJson: SAMPLE_3_SCENE_JSON,
        script: SAMPLE_3_SCENE_SCRIPT,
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
    expect(draft?.activeStep).toBe(3);
    expect(draft?.script?.title).toBe(SAMPLE_3_SCENE_SCRIPT.title);
    expect(draft?.captionSettings).toEqual(CAPTIONS);
    expect(draft?.audioMix).toEqual(AUDIO_MIX);
    expect(draft?.syncedScenes).toHaveLength(SAMPLE_3_SCENE_SCRIPT.scenes.length);
    expect(draft?.syncMode).toBe('offline_ratio');
    expect(draft?.audioFileName).toBe('voice.mp3');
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
  });
});

describe('resolveStepAdvance', () => {
  const baseInput = {
    rawJson: '',
    script: null,
    syncedScenes: null,
    audioDurationSec: null,
  };

  it('normalizes valid Step 2 JSON and rejects invalid JSON', () => {
    const ok = resolveStepAdvance({
      ...baseInput,
      step: 2,
      rawJson: SAMPLE_3_SCENE_JSON,
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.script?.title).toBe(SAMPLE_3_SCENE_SCRIPT.title);
      expect(ok.normalizedRawJson).toContain('"title"');
    }

    const bad = resolveStepAdvance({
      ...baseInput,
      step: 2,
      rawJson: '{"title": 42}',
    });
    expect(bad.ok).toBe(false);

    const empty = resolveStepAdvance({ ...baseInput, step: 2 });
    expect(empty.ok).toBe(false);
  });

  it('auto-runs offline word-ratio sync for Step 3 when audio exists', () => {
    const result = resolveStepAdvance({
      step: 3,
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

  it('preserves existing sync and errors without voiceover on Step 3', () => {
    const synced = alignOfflineWordRatio(SAMPLE_3_SCENE_SCRIPT.scenes, 12);
    const preserved = resolveStepAdvance({
      step: 3,
      rawJson: SAMPLE_3_SCENE_JSON,
      script: SAMPLE_3_SCENE_SCRIPT,
      syncedScenes: synced,
      audioDurationSec: null,
    });
    expect(preserved.ok).toBe(true);
    if (preserved.ok) {
      expect(preserved.syncedScenes).toBe(synced);
      expect(preserved.notice).toBeNull();
    }

    const noAudio = resolveStepAdvance({
      step: 3,
      rawJson: SAMPLE_3_SCENE_JSON,
      script: SAMPLE_3_SCENE_SCRIPT,
      syncedScenes: null,
      audioDurationSec: null,
    });
    expect(noAudio.ok).toBe(false);
    if (!noAudio.ok) {
      expect(noAudio.error).toContain('voiceover');
    }
  });
});
