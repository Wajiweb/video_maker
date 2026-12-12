import { resolveBeatTime } from '../render/director';
import type { AmbienceMode, BgmMode, BgmMood } from '../types/script';
import type { SyncedScene, TimedWord } from '../types/timeline';
import { buildAmbienceSegments, type AmbienceSegment } from './ambience';
import { hasChirpLayer, scheduleProceduralAmbience } from './ambienceSynth';
import { computeRmsWindows } from './audioUtils';
import {
  loadOptionalBgmBuffer,
  playSfxWithFallback,
  preloadOptionalSfxMap,
} from './audioPack';
import { renderWindowedBed } from './bedRenderer';
import { getBgmBarSec } from './bgmSynth';
import { analyzeBgmForScript, buildBgmEnergyCurve } from './bgmSelect';
import { computeBgmGainCurve, resolveBgmCeiling, sampleCurve } from './bgmDuck';
import { directSfxPlan, type SfxDensity } from './sfxDirector';
import { scheduleProceduralBgm, type ExtendedSfxType } from './sfxSynth';

export interface AudioMixOptions {
  voiceBuffer: AudioBuffer;
  scenes: SyncedScene[];
  bgmMood: BgmMood;
  /** `auto` lets the narration pick the mood; `manual` (default here) honours `bgmMood`. */
  bgmMode?: BgmMode;
  customBgmBuffer?: AudioBuffer | null;
  bgmVolume?: number; // 0..1
  sfxVolume?: number; // 0..1
  ambience?: AmbienceMode;
  ambienceVolume?: number; // 0..1
  /** How much sound design the director adds beyond the authored cues. */
  sfxDensity?: SfxDensity;
}

export interface TimedSfxEvent {
  sfx: ExtendedSfxType;
  startSec: number;
}

/** Music starts low: narration is the lead voice, BGM is the bed under it. */
export const DEFAULT_BGM_VOLUME = 0.2;

export interface PuzzleAudioMixOptions {
  totalDurationSec: number;
  sfxEvents: TimedSfxEvent[];
  bgmMood: BgmMood;
  voiceBuffer?: AudioBuffer | null;
  customBgmBuffer?: AudioBuffer | null;
  bgmVolume?: number; // 0..1
  sfxVolume?: number; // 0..1
}

function getPeakAmplitude(buffer: AudioBuffer): number {
  let peak = 0;
  for (let ch = 0; ch < buffer.numberOfChannels; ch += 1) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < data.length; i += 1) {
      const abs = Math.abs(data[i]);
      if (abs > peak) peak = abs;
    }
  }
  return peak;
}

/**
 * Computes 50ms RMS speech activity flags to duck BGM smoothly during narration.
 */
function computeSpeechEnvelope(
  voiceBuffer: AudioBuffer,
  windowSec = 0.05,
  threshold = 0.018,
): Array<{ timeSec: number; isSpeaking: boolean }> {
  const { sampleRate } = voiceBuffer;
  const windowSamples = Math.max(1, Math.floor(sampleRate * windowSec));
  const rms = computeRmsWindows(voiceBuffer, windowSamples);

  const envelope: Array<{ timeSec: number; isSpeaking: boolean }> = [];
  for (let i = 0; i < rms.length; i += 1) {
    envelope.push({
      timeSec: (i * windowSamples) / sampleRate,
      isSpeaking: rms[i] >= threshold,
    });
  }

  return envelope;
}

export const MIN_SFX_SPACING_SEC = 0.35;
export const MAX_SFX_PER_SCENE = 3;
export const SFX_PERCEPTUAL_LEAD_SEC = 0.04;
const SFX_MIN_GAIN = 0.6;
const SFX_MAX_GAIN = 0.75;
const SFX_SPEECH_DUCK_GAIN = 10 ** (-3 / 20);
const AMBIENCE_BUS_GAIN = 0.6;
const AMBIENCE_SPEECH_DUCK_FACTOR = 0.4;

interface ScheduledCue {
  sfx: ExtendedSfxType;
  startSec: number;
  priority: number;
  order: number;
}

interface ActionCue {
  action: string;
  on?: string;
  at?: number;
}

interface ItemCue {
  sfx: ExtendedSfxType;
  on?: string;
  at?: number;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : null;
}

function readExplicitSfx(scene: SyncedScene): ExtendedSfxType[] {
  const raw = (scene as unknown as { sfx?: unknown }).sfx;
  if (Array.isArray(raw)) {
    return raw.filter(
      (value): value is ExtendedSfxType =>
        typeof value === 'string' && value !== 'none',
    );
  }
  return typeof raw === 'string' && raw !== 'none'
    ? [raw as ExtendedSfxType]
    : [];
}

function readActionCues(scene: SyncedScene): ActionCue[] {
  const raw = (scene as unknown as { actions?: unknown }).actions;
  const entries = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object'
      ? [raw]
      : [];
  const cues: ActionCue[] = [];

  for (const entry of entries) {
    if (typeof entry === 'string') {
      if (entry.trim()) cues.push({ action: entry.trim() });
      continue;
    }
    const record = asRecord(entry);
    if (!record) continue;
    const action =
      typeof record.action === 'string'
        ? record.action
        : typeof record.type === 'string'
          ? record.type
          : '';
    if (!action) continue;
    cues.push({
      action,
      on: typeof record.on === 'string' ? record.on : undefined,
      at: typeof record.at === 'number' ? record.at : undefined,
    });
  }

  return cues;
}

function readItemCues(scene: SyncedScene): ItemCue[] {
  const cues: ItemCue[] = [];
  const add = (
    on: unknown,
    at: unknown,
    sfx: ExtendedSfxType,
  ): void => {
    const hasOn = typeof on === 'string' && on.trim().length > 0;
    const hasAt = typeof at === 'number' && Number.isFinite(at);
    if (hasOn || hasAt) {
      cues.push({
        sfx,
        on: hasOn ? (on as string) : undefined,
        at: hasAt ? (at as number) : undefined,
      });
    }
  };

  scene.list?.forEach((item) => add(item.on, item.at, 'pop'));
  if (scene.number) add(scene.number.on, scene.number.at, 'ding');

  const rawItems = (scene as unknown as { items?: unknown }).items;
  if (Array.isArray(rawItems)) {
    for (const item of rawItems) {
      const record = asRecord(item);
      if (record) add(record.on, record.at, 'pop');
    }
  }

  return cues;
}

function inferTransitionSfx(transition: string): ExtendedSfxType | null {
  const normalized = transition.toLowerCase().replace(/[\s-]+/g, '_');
  if (normalized.includes('whip')) return 'whoosh';
  if (normalized.includes('flash') || normalized.includes('shutter')) {
    return 'shutter';
  }
  if (normalized.includes('glitch')) return 'glitch';
  return null;
}

function inferActionSfx(action: string): ExtendedSfxType | null {
  const normalized = action.toLowerCase();
  if (/(punch|fight|kick|slap|hit|strike|smack)/.test(normalized)) {
    return 'punch';
  }
  if (/(jump|leap|hop)/.test(normalized)) return 'jump';
  if (/(fall|drop|collapse|trip)/.test(normalized)) return 'thud';
  if (/(phone|ring|call)/.test(normalized)) return 'ring';
  if (/(shock|scared|fear|terrified|gasp)/.test(normalized)) return 'sting';
  if (/(clap|applause|cheer)/.test(normalized)) return 'applause';
  if (/(run|enter|exit|leave|dash|sprint)/.test(normalized)) return 'whoosh';
  if (/(throw|shoot|fire|launch)/.test(normalized)) return 'whoosh';
  return null;
}

function inferShotLaunchSfx(shotType: string): ExtendedSfxType {
  const normalized = shotType.toLowerCase();
  if (/(arrow|agni|baan)/.test(normalized)) return 'arrow';
  if (/(vajra|zap|lightning)/.test(normalized)) return 'zap';
  if (/(brahma|laser)/.test(normalized)) return 'laser';
  return 'whoosh';
}

function resolveCueBeat(
  scene: SyncedScene,
  timedWords: TimedWord[],
  onWord: string | null | undefined,
  at: number | null | undefined,
  fallbackOffsetSec: number,
  estimatedDurSec: number,
): number {
  return resolveBeatTime({
    words: timedWords,
    sceneStartSec: scene.startSec,
    sceneEndSec: scene.endSec,
    onWord,
    at,
    estimatedDurSec,
    fallbackOffsetSec,
  });
}

/**
 * Builds a de-cluttered, event-driven foley list for a scene. Explicit scene
 * SFX always win, then transitions, actions, shots, scares, structured cues.
 */
export function inferSceneAutoSfx(
  scene: SyncedScene,
  timedWords: TimedWord[] = scene.words,
): TimedSfxEvent[] {
  const wordCount = scene.narration.split(/\s+/).filter(Boolean).length;
  const estimatedDurSec = Math.max(2.5, wordCount / 2.5);
  const cues: ScheduledCue[] = [];
  let order = 0;

  const push = (
    sfx: ExtendedSfxType | null | undefined,
    rawStartSec: number,
    priority: number,
  ): void => {
    if (!sfx || sfx === 'none' || !Number.isFinite(rawStartSec)) return;
    const startSec = Math.min(
      scene.endSec,
      Math.max(scene.startSec, rawStartSec - SFX_PERCEPTUAL_LEAD_SEC),
    );
    cues.push({ sfx, startSec, priority, order: order++ });
  };

  for (const sfx of readExplicitSfx(scene)) {
    push(sfx, scene.startSec, 1000);
  }

  push(inferTransitionSfx(String(scene.transition ?? '')), scene.startSec, 900);

  readActionCues(scene).forEach((cue, index) => {
    const sfx = inferActionSfx(cue.action);
    if (!sfx) return;
    const fallback = Math.min(1.2, 0.15 + index * 0.35);
    push(
      sfx,
      resolveCueBeat(scene, timedWords, cue.on, cue.at, fallback, estimatedDurSec),
      800 - index,
    );
  });

  scene.shots?.forEach((shot, index) => {
    const launchSec = resolveCueBeat(
      scene,
      timedWords,
      shot.on,
      shot.at,
      0.4 + index * 0.6,
      estimatedDurSec,
    );
    push(inferShotLaunchSfx(shot.type), launchSec, 700 - index);
    push('impact', launchSec + 0.45, 690 - index);
  });

  if (scene.scare) {
    const scareSec = resolveCueBeat(
      scene,
      timedWords,
      scene.scare.on,
      scene.scare.at,
      0.8,
      estimatedDurSec,
    );
    push('sting', scareSec, 600);
    push('impact', scareSec + 0.36, 590);
  }

  if (scene.message) {
    push(
      'pop',
      resolveCueBeat(
        scene,
        timedWords,
        scene.message.on,
        scene.message.at,
        0.35,
        estimatedDurSec,
      ),
      500,
    );
  }

  if (scene.rule) {
    push(
      'ding',
      resolveCueBeat(
        scene,
        timedWords,
        scene.rule.on,
        scene.rule.at,
        0.25,
        estimatedDurSec,
      ),
      450,
    );
  }

  readItemCues(scene).forEach((cue, index) => {
    push(
      cue.sfx,
      resolveCueBeat(
        scene,
        timedWords,
        cue.on,
        cue.at,
        0.35 + index * 0.3,
        estimatedDurSec,
      ),
      100 - index,
    );
  });

  const selected: TimedSfxEvent[] = [];
  const prioritySorted = cues.sort(
    (a, b) =>
      b.priority - a.priority ||
      a.startSec - b.startSec ||
      a.order - b.order,
  );

  for (const cue of prioritySorted) {
    if (selected.length >= MAX_SFX_PER_SCENE) break;
    if (
      selected.some(
        (event) =>
          Math.abs(event.startSec - cue.startSec) < MIN_SFX_SPACING_SEC,
      )
    ) {
      continue;
    }
    selected.push({ sfx: cue.sfx, startSec: cue.startSec });
  }

  return selected.sort((a, b) => a.startSec - b.startSec);
}

function isSpeechActiveNear(
  envelope: Array<{ timeSec: number; isSpeaking: boolean }>,
  atSec: number,
  windowSec = 0.12,
): boolean {
  return envelope.some(
    (point) => point.isSpeaking && Math.abs(point.timeSec - atSec) <= windowSec,
  );
}

/**
 * Schedules a ducking gain curve that follows the speech envelope and fades
 * out over the final 0.6 s. Used by the ambience bus.
 */
function scheduleDuckedGain(
  gainParam: AudioParam,
  baseLevel: number,
  duckFactor: number,
  speechEnvelope: ReadonlyArray<{ timeSec: number; isSpeaking: boolean }>,
  totalDurationSec: number,
): void {
  const duckedLevel = baseLevel * duckFactor;
  const fadeStart = Math.max(0, totalDurationSec - 0.6);

  if (speechEnvelope.length > 0) {
    let lastSpeaking = speechEnvelope[0].isSpeaking;
    gainParam.setValueAtTime(lastSpeaking ? duckedLevel : baseLevel, 0);
    for (let i = 1; i < speechEnvelope.length; i += 1) {
      const point = speechEnvelope[i];
      if (point.timeSec >= fadeStart - 0.02) {
        break;
      }
      if (point.isSpeaking !== lastSpeaking) {
        gainParam.setTargetAtTime(
          point.isSpeaking ? duckedLevel : baseLevel,
          point.timeSec,
          0.08,
        );
        lastSpeaking = point.isSpeaking;
      }
    }
    gainParam.setValueAtTime(lastSpeaking ? duckedLevel : baseLevel, fadeStart);
  } else {
    gainParam.setValueAtTime(baseLevel, 0);
    gainParam.setValueAtTime(baseLevel, fadeStart);
  }

  gainParam.linearRampToValueAtTime(0.001, totalDurationSec);
}

const BGM_TAIL_FADE_SEC = 0.6;

/**
 * Writes the loudness-following BGM gain curve produced by
 * `computeBgmGainCurve` onto the bus gain, with the same 0.6 s tail fade the
 * other buses use.
 */
function applyBgmGainCurve(
  gainParam: AudioParam,
  curve: { times: readonly number[]; gains: readonly number[] },
  totalDurationSec: number,
): void {
  if (curve.times.length === 0 || curve.gains.length === 0) {
    gainParam.setValueAtTime(0, 0);
    return;
  }
  const fadeStart = Math.max(0, totalDurationSec - BGM_TAIL_FADE_SEC);
  gainParam.setValueAtTime(curve.gains[0], 0);
  for (let i = 1; i < curve.times.length; i += 1) {
    const timeSec = curve.times[i];
    if (timeSec >= fadeStart) break;
    gainParam.linearRampToValueAtTime(curve.gains[i], timeSec);
  }
  gainParam.linearRampToValueAtTime(
    sampleCurve(curve.times, curve.gains, fadeStart),
    fadeStart,
  );
  gainParam.linearRampToValueAtTime(0.001, totalDurationSec);
}

/**
 * Renders the procedural BGM bed in short windows. A single OfflineAudioContext
 * holding the whole timeline's notes costs O(nodes²) in Chrome, which is minutes
 * for a dense mood at three minutes; windowing keeps it linear.
 */
async function renderBgmBed(
  sampleRate: number,
  durationSec: number,
  mood: BgmMood,
): Promise<Float32Array> {
  return renderWindowedBed({
    sampleRate,
    durationSec,
    preRollSec: getBgmBarSec(mood) + 0.25,
    schedule: (ctx, destination, window) =>
      scheduleProceduralBgm(ctx, destination, mood, durationSec, window),
  });
}

/**
 * Renders the ambience bed as one full-length noise pass plus a windowed pass
 * for the chirps, which are the expensive half.
 */
async function renderAmbienceBed(
  sampleRate: number,
  durationSec: number,
  segments: readonly AmbienceSegment[],
): Promise<Float32Array> {
  const bedCtx = new OfflineAudioContext(
    1,
    Math.max(1, Math.ceil(durationSec * sampleRate)),
    sampleRate,
  );
  scheduleProceduralAmbience(bedCtx, bedCtx.destination, segments, durationSec, {
    layers: 'bed',
  });
  const bed = (await bedCtx.startRendering()).getChannelData(0);

  if (!hasChirpLayer(segments)) {
    return bed;
  }

  const chirps = await renderWindowedBed({
    sampleRate,
    durationSec,
    preRollSec: 0.6,
    schedule: (ctx, destination, window) =>
      scheduleProceduralAmbience(ctx, destination, segments, durationSec, {
        layers: 'chirps',
        window,
      }),
  });
  for (let i = 0; i < bed.length && i < chirps.length; i += 1) {
    bed[i] += chirps[i];
  }
  return bed;
}

function toMonoBuffer(
  ctx: OfflineAudioContext,
  data: Float32Array,
): AudioBuffer {
  const buffer = ctx.createBuffer(1, data.length, ctx.sampleRate);
  buffer.getChannelData(0).set(data);
  return buffer;
}

async function renderMixedAudioGraph(params: {
  totalDurationSec: number;
  voiceBuffer?: AudioBuffer | null;
  sfxEvents: TimedSfxEvent[];
  bgmMood: BgmMood;
  customBgmBuffer?: AudioBuffer | null;
  bgmVolume: number;
  sfxVolume: number;
  /** Arrangement intensity curve in [0,1]; the BGM bus swells with it between words. */
  bgmEnergy?: { times: readonly number[]; values: readonly number[] } | null;
  ambienceSegments?: AmbienceSegment[];
  ambienceVolume?: number;
}): Promise<AudioBuffer> {
  const {
    totalDurationSec: rawDurationSec,
    voiceBuffer = null,
    sfxEvents,
    bgmMood,
    customBgmBuffer = null,
    bgmVolume,
    sfxVolume,
    bgmEnergy = null,
    ambienceSegments = [],
    ambienceVolume = 0,
  } = params;

  if (typeof OfflineAudioContext === 'undefined') {
    throw new Error('OfflineAudioContext is not supported in this browser.');
  }

  const targetSampleRate = 48000;
  const totalDurationSec = Math.max(0.25, rawDurationSec);
  const totalFrames = Math.ceil(totalDurationSec * targetSampleRate);

  const offlineCtx = new OfflineAudioContext(2, totalFrames, targetSampleRate);

  // Master safety limiter preventing digital clipping
  const limiter = offlineCtx.createDynamicsCompressor();
  limiter.threshold.value = -2.0;
  limiter.knee.value = 6.0;
  limiter.ratio.value = 8.0;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.12;
  limiter.connect(offlineCtx.destination);

  // 1. Optional Voiceover bus (peak-normalized up to 0.92 max)
  if (voiceBuffer) {
    const rawPeak = getPeakAmplitude(voiceBuffer);
    const normalizeGain =
      rawPeak > 0.001 ? Math.min(2.2, 0.92 / rawPeak) : 1.0;

    const voiceGain = offlineCtx.createGain();
    voiceGain.gain.setValueAtTime(normalizeGain, 0);
    voiceGain.connect(limiter);

    const voiceSource = offlineCtx.createBufferSource();
    voiceSource.buffer = voiceBuffer;
    voiceSource.connect(voiceGain);
    voiceSource.start(0);
  }

  const speechEnvelope = voiceBuffer ? computeSpeechEnvelope(voiceBuffer) : [];

  // 2. Background Music bus (optional CC0 pack MP3 -> custom upload -> procedural synth)
  const clampedBgmVol = Math.max(0, Math.min(1, bgmVolume));
  const resolvedBgmBuffer =
    customBgmBuffer ??
    (clampedBgmVol > 0 && bgmMood !== 'none'
      ? await loadOptionalBgmBuffer(offlineCtx, bgmMood)
      : null);

  if (clampedBgmVol > 0 && (resolvedBgmBuffer || bgmMood !== 'none')) {
    const bgmGain = offlineCtx.createGain();
    applyBgmGainCurve(
      bgmGain.gain,
      computeBgmGainCurve({
        voiceBuffer,
        totalDurationSec,
        ceilingGain: resolveBgmCeiling(clampedBgmVol, Boolean(voiceBuffer)),
        energy: bgmEnergy ?? undefined,
      }),
      totalDurationSec,
    );
    bgmGain.connect(limiter);

    if (resolvedBgmBuffer) {
      const bgmSource = offlineCtx.createBufferSource();
      bgmSource.buffer = resolvedBgmBuffer;
      bgmSource.loop = true;
      bgmSource.connect(bgmGain);
      bgmSource.start(0);
      bgmSource.stop(totalDurationSec);
    } else {
      const bed = await renderBgmBed(targetSampleRate, totalDurationSec, bgmMood);
      const bgmSource = offlineCtx.createBufferSource();
      bgmSource.buffer = toMonoBuffer(offlineCtx, bed);
      bgmSource.connect(bgmGain);
      bgmSource.start(0);
    }
  }

  // 3. SFX bus (optional CC0 pack MP3 -> procedural synth)
  const clampedSfxVol = Math.max(0, Math.min(1, sfxVolume));
  // Keep the SFX bus in the crisp 0.60–0.75 band while still honouring mute.
  const effectiveSfxVol =
    clampedSfxVol > 0
      ? SFX_MIN_GAIN + clampedSfxVol * (SFX_MAX_GAIN - SFX_MIN_GAIN)
      : 0;
  if (effectiveSfxVol > 0 && sfxEvents.length > 0) {
    const sfxMap = await preloadOptionalSfxMap(
      offlineCtx,
      sfxEvents.map((e) => e.sfx),
    );
    const sfxGain = offlineCtx.createGain();
    sfxGain.gain.setValueAtTime(effectiveSfxVol, 0);
    sfxGain.connect(limiter);

    for (const evt of sfxEvents) {
      if (evt.sfx !== 'none' && evt.startSec < totalDurationSec) {
        const eventGain = offlineCtx.createGain();
        const trim =
          speechEnvelope.length > 0 &&
          isSpeechActiveNear(speechEnvelope, evt.startSec)
            ? SFX_SPEECH_DUCK_GAIN
            : 1;
        eventGain.gain.setValueAtTime(trim, 0);
        eventGain.connect(sfxGain);
        playSfxWithFallback(
          offlineCtx,
          eventGain,
          evt.sfx,
          evt.startSec,
          sfxMap,
        );
      }
    }
  }

  // 4. Ambience bus (procedural scene beds, ducked with the shared speech envelope)
  const clampedAmbienceVol = Math.max(0, Math.min(1, ambienceVolume));
  if (clampedAmbienceVol > 0 && ambienceSegments.length > 0) {
    const ambienceGain = offlineCtx.createGain();
    scheduleDuckedGain(
      ambienceGain.gain,
      clampedAmbienceVol * AMBIENCE_BUS_GAIN,
      AMBIENCE_SPEECH_DUCK_FACTOR,
      speechEnvelope,
      totalDurationSec,
    );
    ambienceGain.connect(limiter);
    const ambienceBed = await renderAmbienceBed(
      targetSampleRate,
      totalDurationSec,
      ambienceSegments,
    );
    const ambienceSource = offlineCtx.createBufferSource();
    ambienceSource.buffer = toMonoBuffer(offlineCtx, ambienceBed);
    ambienceSource.connect(ambienceGain);
    ambienceSource.start(0);
  }

  return offlineCtx.startRendering();
}

/**
 * Renders the final 48 kHz stereo mix (normalized voiceover + ducked BGM + scene SFX)
 * using OfflineAudioContext.
 */
export async function mixProjectAudio(
  options: AudioMixOptions,
): Promise<AudioBuffer> {
  const {
    voiceBuffer,
    scenes,
    bgmMood,
    bgmMode = 'manual',
    customBgmBuffer = null,
    bgmVolume = DEFAULT_BGM_VOLUME,
    sfxVolume = 0.65,
    ambience = 'auto',
    ambienceVolume = 0.35,
    sfxDensity = 'balanced',
  } = options;

  const timelineEndSec =
    scenes.length > 0
      ? Math.max(voiceBuffer.duration, scenes[scenes.length - 1].endSec)
      : voiceBuffer.duration;

  const ambienceSegments = buildAmbienceSegments(
    scenes,
    timelineEndSec,
    ambience,
  );

  const authoredSfx: TimedSfxEvent[] = scenes.flatMap((scene) =>
    inferSceneAutoSfx(scene, scene.words),
  );
  const sfxEvents: TimedSfxEvent[] = directSfxPlan({
    scenes,
    authored: authoredSfx,
    options: { density: sfxDensity, totalDurationSec: timelineEndSec },
  });

  const analysis =
    bgmMode === 'auto'
      ? analyzeBgmForScript(scenes, { declaredMood: bgmMood, totalDurationSec: timelineEndSec })
      : null;
  const resolvedBgmMood: BgmMood =
    analysis && bgmMood !== 'none' ? analysis.mood : bgmMood;

  return renderMixedAudioGraph({
    totalDurationSec: timelineEndSec,
    voiceBuffer,
    sfxEvents,
    bgmMood: resolvedBgmMood,
    customBgmBuffer,
    bgmVolume,
    sfxVolume,
    bgmEnergy: analysis
      ? buildBgmEnergyCurve(scenes, timelineEndSec, analysis.energy)
      : null,
    ambienceSegments,
    ambienceVolume,
  });
}

/**
 * Renders the 48 kHz stereo mix for Viral Puzzle / Quiz mode (works with zero voiceover
 * OR paired with an uploaded voiceover, combining countdown ticks, reveal dings, whooshes, and BGM).
 */
export async function mixPuzzleAudio(
  options: PuzzleAudioMixOptions,
): Promise<AudioBuffer> {
  const {
    totalDurationSec,
    sfxEvents,
    bgmMood,
    voiceBuffer = null,
    customBgmBuffer = null,
    bgmVolume = voiceBuffer ? DEFAULT_BGM_VOLUME : 0.28,
    sfxVolume = 0.72,
  } = options;

  return renderMixedAudioGraph({
    totalDurationSec: Math.max(totalDurationSec, voiceBuffer?.duration ?? 0),
    voiceBuffer,
    sfxEvents,
    bgmMood,
    customBgmBuffer,
    bgmVolume,
    sfxVolume,
  });
}
