import { describe, expect, it } from 'vitest';
import { SAMPLE_3_SCENE_SCRIPT } from '../prompts/masterPrompt';
import type { Scene } from '../types/script';
import {
  alignOfflineWordRatio,
  alignTranscriptWordsToScenes,
  buildTapSyncedTimeline,
  type WhisperWord,
} from './aligner';

describe('alignTranscriptWordsToScenes', () => {
  it('aligns Whisper words across scenes monotonically even with minor transcription mismatches', () => {
    const scenes: Scene[] = [
      {
        ...SAMPLE_3_SCENE_SCRIPT.scenes[0],
        narration: 'Deep hydrophones heard a giant whale sound.',
      },
      {
        ...SAMPLE_3_SCENE_SCRIPT.scenes[1],
        narration: 'Sensors three thousand miles apart caught it.',
      },
      {
        ...SAMPLE_3_SCENE_SCRIPT.scenes[2],
        narration: 'Antarctic ice caused the echo.',
      },
    ];

    // Simulate Whisper splitting "hydrophones", mishearing "whale" -> "wale", and inserting "uh"
    const whisperWords: WhisperWord[] = [
      { word: 'Deep', start: 0.1, end: 0.35 },
      { word: 'hydro', start: 0.36, end: 0.6 },
      { word: 'phones', start: 0.61, end: 0.9 },
      { word: 'heard', start: 0.92, end: 1.15 },
      { word: 'uh', start: 1.16, end: 1.25 },
      { word: 'a', start: 1.26, end: 1.35 },
      { word: 'giant', start: 1.36, end: 1.7 },
      { word: 'wale', start: 1.72, end: 2.0 },
      { word: 'sound', start: 2.02, end: 2.4 },
      { word: 'Sensors', start: 2.7, end: 3.1 },
      { word: '3000', start: 3.12, end: 3.6 },
      { word: 'miles', start: 3.62, end: 3.95 },
      { word: 'apart', start: 3.96, end: 4.3 },
      { word: 'caught', start: 4.32, end: 4.6 },
      { word: 'it', start: 4.62, end: 4.8 },
      { word: 'Antarctic', start: 5.2, end: 5.7 },
      { word: 'ice', start: 5.72, end: 6.0 },
      { word: 'caused', start: 6.02, end: 6.35 },
      { word: 'the', start: 6.36, end: 6.5 },
      { word: 'echo', start: 6.52, end: 6.95 },
    ];

    const synced = alignTranscriptWordsToScenes(scenes, whisperWords, 7.2);
    expect(synced).toHaveLength(3);
    expect(synced[0].startSec).toBe(0);
    // Midpoint between scene 0 end (2.4) and scene 1 start (2.7) = 2.55
    expect(synced[0].endSec).toBeCloseTo(2.55, 2);
    expect(synced[1].startSec).toBeCloseTo(2.55, 2);
    // Midpoint between scene 1 end (4.8) and scene 2 start (5.2) = 5.0
    expect(synced[1].endSec).toBeCloseTo(5.0, 2);
    expect(synced[2].startSec).toBeCloseTo(5.0, 2);
    expect(synced[2].endSec).toBe(7.2);

    // Every original display word is preserved and monotonic
    expect(synced[0].words.map((w) => w.word)).toEqual([
      'Deep',
      'hydrophones',
      'heard',
      'a',
      'giant',
      'whale',
      'sound.',
    ]);
    for (const scene of synced) {
      for (let i = 0; i < scene.words.length; i += 1) {
        expect(scene.words[i].startSec).toBeGreaterThanOrEqual(scene.startSec);
        expect(scene.words[i].endSec).toBeLessThanOrEqual(scene.endSec);
        expect(scene.words[i].endSec).toBeGreaterThan(scene.words[i].startSec);
        if (i > 0) {
          expect(scene.words[i].startSec).toBeGreaterThanOrEqual(
            scene.words[i - 1].startSec,
          );
        }
      }
    }
  });

  it('keeps scene bounds strictly monotonic and words in-bounds when Whisper pushes near totalDurationSec', () => {
    const scenes: Scene[] = [
      { ...SAMPLE_3_SCENE_SCRIPT.scenes[0], narration: 'First long opening' },
      { ...SAMPLE_3_SCENE_SCRIPT.scenes[1], narration: 'Second short' },
      { ...SAMPLE_3_SCENE_SCRIPT.scenes[2], narration: 'Third finale' },
    ];
    const whisperWords: WhisperWord[] = [
      { word: 'First', start: 0.1, end: 3.0 },
      { word: 'long', start: 3.1, end: 6.0 },
      { word: 'opening', start: 6.1, end: 9.95 },
    ];

    const synced = alignTranscriptWordsToScenes(scenes, whisperWords, 10.0);
    expect(synced).toHaveLength(3);
    for (let i = 0; i < synced.length; i += 1) {
      expect(synced[i].endSec).toBeGreaterThan(synced[i].startSec);
      if (i > 0) {
        expect(synced[i].startSec).toBe(synced[i - 1].endSec);
      }
      for (const word of synced[i].words) {
        expect(word.startSec).toBeGreaterThanOrEqual(synced[i].startSec);
        expect(word.endSec).toBeLessThanOrEqual(synced[i].endSec);
        expect(word.endSec).toBeGreaterThan(word.startSec);
      }
    }
    expect(synced[2].endSec).toBe(10.0);
  });

  it('aligns accented Latin and non-Latin Unicode transcripts without dropping tokens', () => {
    const scenes: Scene[] = [
      { ...SAMPLE_3_SCENE_SCRIPT.scenes[0], narration: 'Café résumé 東京' },
      { ...SAMPLE_3_SCENE_SCRIPT.scenes[1], narration: 'नया सवेरा' },
    ];
    const whisperWords: WhisperWord[] = [
      { word: 'Cafe', start: 0.1, end: 0.5 },
      { word: 'resume', start: 0.6, end: 1.0 },
      { word: '東京', start: 1.1, end: 1.8 },
      { word: 'नया', start: 2.2, end: 2.8 },
      { word: 'सवेरा', start: 2.9, end: 3.5 },
    ];

    const synced = alignTranscriptWordsToScenes(scenes, whisperWords, 4.0);
    expect(synced[0].endSec).toBeCloseTo(2.0, 2);
    expect(synced[0].words[2].startSec).toBeCloseTo(1.1, 2);
    expect(synced[1].words[0].startSec).toBeCloseTo(2.2, 2);
  });
});

describe('alignOfflineWordRatio', () => {
  it('distributes total duration across scenes with punctuation pause weights', () => {
    const scenes: Scene[] = [
      {
        ...SAMPLE_3_SCENE_SCRIPT.scenes[0],
        narration: 'One two three four',
      },
      {
        ...SAMPLE_3_SCENE_SCRIPT.scenes[1],
        narration: 'One. Two! Three? Four.',
      },
    ];

    const synced = alignOfflineWordRatio(scenes, 10);
    expect(synced).toHaveLength(2);
    expect(synced[0].startSec).toBe(0);
    expect(synced[1].endSec).toBe(10);

    const dur0 = synced[0].endSec - synced[0].startSec;
    const dur1 = synced[1].endSec - synced[1].startSec;
    // Scene 1 has 4 sentence-ending punctuation pauses so it receives more time
    expect(dur1).toBeGreaterThan(dur0);
    expect(synced[0].words).toHaveLength(4);
    expect(synced[1].words).toHaveLength(4);
  });
});

describe('buildTapSyncedTimeline', () => {
  it('clamps stamped boundaries and populates word timings', () => {
    const synced = buildTapSyncedTimeline(
      SAMPLE_3_SCENE_SCRIPT.scenes,
      [0, 3.5, 8.2],
      12.0,
    );
    expect(synced[0].startSec).toBe(0);
    expect(synced[0].endSec).toBe(3.5);
    expect(synced[1].startSec).toBe(3.5);
    expect(synced[1].endSec).toBe(8.2);
    expect(synced[2].startSec).toBe(8.2);
    expect(synced[2].endSec).toBe(12.0);
    expect(synced[2].words.length).toBeGreaterThan(0);
  });
});
