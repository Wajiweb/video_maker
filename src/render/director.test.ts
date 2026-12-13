import { describe, expect, it } from 'vitest';
import { alignOfflineWordRatio } from '../audio/aligner';
import { SAMPLE_3_SCENE_SCRIPT } from '../prompts/masterPrompt';
import type { SyncedScene, TimedWord } from '../types/timeline';
import {
  CAMERA_CARRY_SEC,
  clampCameraFocus,
  classifyWordViseme,
  evalCameraTrauma,
  evalDampedSpring,
  evalSquashStretch,
  findActiveSceneAtTime,
  getActiveCaptionChunk,
  getActiveSpeechState,
  getCanvasDimensions,
  getCaptionChunks,
  getMaxCameraPanNormalized,
  getShotCameraTransform,
  resolveBeatTime,
  resolveSceneCamera,
  TRANSITION_DURATION_SEC,
} from './director';

describe('getCanvasDimensions', () => {
  it('returns exact 1080p and 720p dimensions for all aspect ratios', () => {
    expect(getCanvasDimensions('9:16', '1080p')).toEqual({
      width: 1080,
      height: 1920,
    });
    expect(getCanvasDimensions('9:16', '720p')).toEqual({
      width: 720,
      height: 1280,
    });
    expect(getCanvasDimensions('16:9', '1080p')).toEqual({
      width: 1920,
      height: 1080,
    });
    expect(getCanvasDimensions('16:9', '720p')).toEqual({
      width: 1280,
      height: 720,
    });
    expect(getCanvasDimensions('1:1', '1080p')).toEqual({
      width: 1080,
      height: 1080,
    });
    expect(getCanvasDimensions('1:1', '720p')).toEqual({
      width: 720,
      height: 720,
    });
    expect(getCanvasDimensions('4:5', '1080p')).toEqual({
      width: 1080,
      height: 1350,
    });
    expect(getCanvasDimensions('4:5', '720p')).toEqual({
      width: 720,
      height: 900,
    });
  });
});

describe('findActiveSceneAtTime', () => {
  it('resolves active scene, prevScene, and transitionProgress during first 0.35s', () => {
    const synced = alignOfflineWordRatio(SAMPLE_3_SCENE_SCRIPT.scenes, 12);
    const scene2Start = synced[1].startSec;

    const first = findActiveSceneAtTime(synced, 0.1);
    expect(first).not.toBeNull();
    expect(first?.sceneIndex).toBe(0);
    expect(first?.prevScene).toBeNull();

    const midTransition = findActiveSceneAtTime(
      synced,
      scene2Start + TRANSITION_DURATION_SEC / 2,
    );
    expect(midTransition?.sceneIndex).toBe(1);
    expect(midTransition?.prevScene?.id).toBe(synced[0].id);
    expect(midTransition?.transitionProgress).toBeCloseTo(0.5, 2);

    const settled = findActiveSceneAtTime(
      synced,
      scene2Start + TRANSITION_DURATION_SEC + 0.4,
    );
    expect(settled?.sceneIndex).toBe(1);
    expect(settled?.transitionProgress).toBe(1);
  });
});

describe('getCaptionChunks & getActiveCaptionChunk', () => {
  const words: TimedWord[] = [
    { word: 'Deep', startSec: 0.0, endSec: 0.4 },
    { word: 'ocean', startSec: 0.4, endSec: 0.8 },
    { word: 'sonar', startSec: 0.8, endSec: 1.2 },
    { word: 'heard', startSec: 1.2, endSec: 1.6 },
  ];

  it('splits 4 words into 2+2 chunks to avoid a 1-word orphan', () => {
    const chunks = getCaptionChunks(words, 3);
    expect(chunks).toHaveLength(2);
    expect(chunks[0].words.map((w) => w.word)).toEqual(['Deep', 'ocean']);
    expect(chunks[1].words.map((w) => w.word)).toEqual(['sonar', 'heard']);
  });

  it('selects the active chunk and active word index at a given timestamp', () => {
    const state1 = getActiveCaptionChunk(words, 0.55);
    expect(state1?.chunk.words.map((w) => w.word)).toEqual(['Deep', 'ocean']);
    expect(state1?.activeWordIndex).toBe(1);

    const state2 = getActiveCaptionChunk(words, 1.3);
    expect(state2?.chunk.words.map((w) => w.word)).toEqual(['sonar', 'heard']);
    expect(state2?.activeWordIndex).toBe(1);
  });

  it('shows nothing before the voice starts and leaves shortly after it ends', () => {
    const late: TimedWord[] = [
      { word: 'Nobody', startSec: 1.4, endSec: 1.8 },
      { word: 'believed', startSec: 1.8, endSec: 2.3 },
    ];

    expect(getActiveCaptionChunk(late, 0)).toBeNull();
    expect(getActiveCaptionChunk(late, 1.2)).toBeNull();
    expect(getActiveCaptionChunk(late, 1.5)).not.toBeNull();
    expect(getActiveCaptionChunk(late, 2.4)).not.toBeNull();
    expect(getActiveCaptionChunk(late, 2.75)).toBeNull();
  });

  it('holds the caption through a short breath and hands over to the next chunk', () => {
    const paused: TimedWord[] = [
      { word: 'The', startSec: 0, endSec: 0.3 },
      { word: 'door', startSec: 0.3, endSec: 0.6 },
      { word: 'slammed', startSec: 0.6, endSec: 1.0 },
      { word: 'Then', startSec: 1.5, endSec: 1.8 },
      { word: 'silence', startSec: 1.8, endSec: 2.3 },
    ];

    // 0.5 s pause: the first chunk stays up instead of blinking out.
    expect(getActiveCaptionChunk(paused, 1.2)?.chunk.words[0].word).toBe('The');
    expect(getActiveCaptionChunk(paused, 1.45)?.chunk.words[0].word).toBe('Then');
  });

  it('breaks a chunk at a sentence end and at a pause in the voice', () => {
    const punctuated: TimedWord[] = [
      { word: 'He', startSec: 0, endSec: 0.2 },
      { word: 'left.', startSec: 0.2, endSec: 0.5 },
      { word: 'Nobody', startSec: 0.5, endSec: 0.9 },
      { word: 'saw', startSec: 0.9, endSec: 1.2 },
      { word: 'it', startSec: 1.2, endSec: 1.4 },
      { word: 'happen', startSec: 2.4, endSec: 2.9 },
    ];

    const chunks = getCaptionChunks(punctuated, 3);

    expect(chunks.map((c) => c.words.map((w) => w.word))).toEqual([
      ['He', 'left.'],
      ['Nobody', 'saw', 'it'],
      ['happen'],
    ]);
  });
});

describe('resolveBeatTime & camera boundary clamping', () => {
  const words: TimedWord[] = [
    { word: 'Suddenly,', startSec: 2.0, endSec: 2.4 },
    { word: 'shadows', startSec: 2.4, endSec: 2.9 },
    { word: 'moved', startSec: 2.9, endSec: 3.3 },
    { word: 'behind!', startSec: 3.3, endSec: 3.9 },
  ];

  it('resolves exact word-anchored timestamps (ignoring punctuation) and proportional at scaling', () => {
    expect(
      resolveBeatTime({
        words,
        sceneStartSec: 2.0,
        sceneEndSec: 6.0,
        onWord: 'behind',
        at: 1.0,
        estimatedDurSec: 2.0,
      }),
    ).toBeCloseTo(3.3, 5);

    // Proportional at * (actualDur / estDur): actualDur = 4, estDur = 2 -> 1.2 * (4/2) = 2.4 -> 2.0 + 2.4 = 4.4
    expect(
      resolveBeatTime({
        words: [],
        sceneStartSec: 2.0,
        sceneEndSec: 6.0,
        at: 1.2,
        estimatedDurSec: 2.0,
      }),
    ).toBeCloseTo(4.4, 5);
  });

  it('clamps camera pan strictly within 0.5 * (1 - 1 / zoom) and keeps scale >= 1 across shots', () => {
    expect(getMaxCameraPanNormalized(1)).toBe(0);
    expect(getMaxCameraPanNormalized(1.25)).toBeCloseTo(0.1, 6);

    const clamped = clampCameraFocus(0.45, -0.45, 1.25);
    expect(clamped.offsetXFrac).toBeCloseTo(0.1, 6);
    expect(clamped.offsetYFrac).toBeCloseTo(-0.1, 6);

    for (const shot of ['wide', 'medium', 'closeup', 'split'] as const) {
      for (const cam of ['punch_zoom_in', 'slow_zoom_in', 'pan_left', 'pan_right', 'shake'] as const) {
        const res = getShotCameraTransform(shot, cam, 0.5, 'director_cuts');
        expect(res.scale).toBeGreaterThanOrEqual(1);
        const maxPan = getMaxCameraPanNormalized(res.scale);
        expect(Math.abs(res.offsetXFrac)).toBeLessThanOrEqual(maxPan + 1e-9);
        expect(Math.abs(res.offsetYFrac)).toBeLessThanOrEqual(maxPan + 1e-9);
      }
    }
  });
});

describe('shot camera: duration-aware zoom and continuity across a cut', () => {
  function camScene(over: Record<string, unknown>): SyncedScene {
    return {
      ...SAMPLE_3_SCENE_SCRIPT.scenes[0],
      startSec: 0,
      endSec: 4,
      words: [],
      ...over,
    } as unknown as SyncedScene;
  }

  const outgoing = camScene({
    shot: 'closeup',
    camera: 'punch_zoom_in',
    startSec: 0,
    endSec: 4,
  });
  const incoming = camScene({
    shot: 'wide',
    camera: 'slow_zoom_in',
    transition: 'cross_dissolve',
    startSec: 4,
    endSec: 8,
  });

  it('scales a zoom to the length of the shot instead of a fixed distance', () => {
    const jab = getShotCameraTransform('medium', 'punch_zoom_in', 1, 'director_cuts', 1);
    const push = getShotCameraTransform('medium', 'punch_zoom_in', 1, 'director_cuts', 6);
    expect(jab.scale).toBeLessThan(1.12);
    expect(push.scale).toBeGreaterThan(jab.scale + 0.1);
    // Both still open on the same framing, so the cut itself never pre-jumps.
    expect(getShotCameraTransform('medium', 'punch_zoom_in', 0, 'director_cuts', 1).scale).toBeCloseTo(1.04, 6);
    expect(getShotCameraTransform('medium', 'punch_zoom_in', 0, 'director_cuts', 6).scale).toBeCloseTo(1.04, 6);
    // Omitting the length keeps the legacy framing callers already assert.
    expect(getShotCameraTransform('medium', 'punch_zoom_in', 0.5, 'director_cuts').scale).toBeCloseTo(
      getShotCameraTransform('medium', 'punch_zoom_in', 0.5, 'director_cuts', 3.27).scale,
      2,
    );
  });

  it('hands the incoming shot the outgoing framing and releases it over the carry window', () => {
    const atCut = resolveSceneCamera(incoming, 0, 'director_cuts', 0, outgoing);
    const prevEnd = getShotCameraTransform('closeup', 'punch_zoom_in', 1, 'director_cuts', 4);
    expect(atCut.scale).toBeCloseTo(prevEnd.scale, 6);
    expect(atCut.offsetXFrac).toBeCloseTo(prevEnd.offsetXFrac, 6);
    expect(atCut.offsetYFrac).toBeCloseTo(prevEnd.offsetYFrac, 6);

    const settledAt = resolveSceneCamera(
      incoming,
      0.4,
      'director_cuts',
      CAMERA_CARRY_SEC + 0.01,
      outgoing,
    );
    const own = getShotCameraTransform('wide', 'slow_zoom_in', 0.4, 'director_cuts', 4);
    expect(settledAt.scale).toBeCloseTo(own.scale, 6);

    const maxPan = getMaxCameraPanNormalized(settledAt.scale);
    expect(Math.abs(settledAt.offsetXFrac)).toBeLessThanOrEqual(maxPan + 1e-9);
  });

  it('keeps the framing continuous through the cut but hard cuts still cut', () => {
    const justBefore = getShotCameraTransform('closeup', 'punch_zoom_in', 1, 'director_cuts', 4).scale;
    const justAfter = resolveSceneCamera(incoming, 0.001, 'director_cuts', 0.001, outgoing).scale;
    expect(Math.abs(justBefore - justAfter)).toBeLessThan(0.01);

    const hard = resolveSceneCamera(
      camScene({ ...incoming, transition: 'flash_cut' }),
      0,
      'director_cuts',
      0,
      outgoing,
    );
    const own = getShotCameraTransform('wide', 'slow_zoom_in', 0, 'director_cuts', 4);
    expect(hard.scale).toBeCloseTo(own.scale, 6);
  });
});

describe('motionPhysics: analytical spring, squash-and-stretch, trauma, and 5-viseme lip-sync', () => {
  it('converges deterministically from 0 to 1.0 across damped spring configurations', () => {
    expect(evalDampedSpring(0, 220, 16)).toBe(0);
    expect(evalDampedSpring(-0.5, 220, 16)).toBe(0);

    // Underdamped spring shoots past 0 toward 1 and settles cleanly to 1.0
    const mid = evalDampedSpring(0.18, 260, 12);
    expect(mid).toBeGreaterThan(0.8);
    expect(evalDampedSpring(3.5, 220, 16)).toBeCloseTo(1.0, 4);
    expect(evalDampedSpring(6.5, 220, 16)).toBe(1);

    // Critically damped spring stays bounded in [0, 1] and reaches 1.0
    const crit = evalDampedSpring(0.25, 100, 20);
    expect(crit).toBeGreaterThan(0);
    expect(crit).toBeLessThanOrEqual(1);
    expect(evalDampedSpring(4.5, 100, 20)).toBeCloseTo(1.0, 4);
  });

  it('maintains strict volume-preserving scaleX * scaleY === 1 invariant across all squash phases', () => {
    for (let step = 0; step <= 20; step += 1) {
      const p = step / 20;
      const { scaleX, scaleY } = evalSquashStretch(p, 0.28);
      expect(scaleX * scaleY).toBeCloseTo(1, 12);
    }

    // Anticipation compression (first 20%) shrinks scaleY < 1; peak at 45% stretches scaleY > 1
    const crouch = evalSquashStretch(0.18, 0.28);
    const stretch = evalSquashStretch(0.45, 0.28);
    const end = evalSquashStretch(1.0, 0.28);
    expect(crouch.scaleY).toBeLessThan(1);
    expect(stretch.scaleY).toBeGreaterThan(1);
    expect(end).toEqual({ scaleX: 1, scaleY: 1 });
  });

  it('produces decaying camera trauma inside [trigger, trigger + 0.5s] and zero outside', () => {
    expect(evalCameraTrauma(0.9, 1.0)).toEqual({
      offsetX: 0,
      offsetY: 0,
      angleRad: 0,
    });
    const early = evalCameraTrauma(1.05, 1.0, 1.0);
    const late = evalCameraTrauma(1.42, 1.0, 1.0);
    expect(Math.hypot(early.offsetX, early.offsetY)).toBeGreaterThan(
      Math.hypot(late.offsetX, late.offsetY),
    );
    expect(evalCameraTrauma(1.6, 1.0)).toEqual({
      offsetX: 0,
      offsetY: 0,
      angleRad: 0,
    });
  });

  it('classifies all 5 visemes across vowel and consonant words', () => {
    expect(classifyWordViseme('boom', 0.05)).toBe('closed_mbp');
    expect(classifyWordViseme('boom', 0.4)).toBe('round_ou');
    expect(classifyWordViseme('mama', 0.3)).toBe('wide_a');
    expect(classifyWordViseme('cheese', 0.5)).toBe('spread_ei');
    expect(classifyWordViseme('stat', 0.05)).toBe('rest');

    const speech = getActiveSpeechState(
      [{ word: 'boom', startSec: 1.0, endSec: 2.0 }],
      1.35,
    );
    expect(speech?.word).toBe('boom');
    expect(speech?.viseme).toBe('round_ou');
    expect(getActiveSpeechState([{ word: 'hi', startSec: 1.0, endSec: 2.0 }], 2.5)).toBeNull();
  });
});
