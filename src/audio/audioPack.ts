import type { BgmMood } from '../types/script';
import {
  scheduleProceduralBgm,
  triggerSceneSfx,
  type ExtendedSfxType,
} from './sfxSynth';

export const AUDIO_PACK_BGM_NAMES = ['suspense', 'upbeat', 'calm'] as const;
export const AUDIO_PACK_SFX_NAMES = [
  'deep_boom',
  'whoosh',
  'pop',
  'ding',
  'tick',
] as const;

export type AudioPackBgmName = (typeof AUDIO_PACK_BGM_NAMES)[number];
export type AudioPackSfxName = (typeof AUDIO_PACK_SFX_NAMES)[number];
export type AudioPackSlotId =
  | `bgm-${AudioPackBgmName}`
  | `sfx-${AudioPackSfxName}`;
export type AudioSlotSource = 'custom_upload' | 'public_mp3' | 'synth';

export interface AudioPackSlotDescriptor {
  slot: AudioPackSlotId;
  kind: 'bgm' | 'sfx';
  key: AudioPackBgmName | AudioPackSfxName;
  label: string;
  filename: `${AudioPackSlotId}.mp3`;
}

export interface AudioPackSlotStatus extends AudioPackSlotDescriptor {
  source: AudioSlotSource;
  customFileName?: string;
}

export interface AudioPreviewController {
  source: AudioSlotSource;
  durationSec: number;
  stop: () => void;
}

export const AUDIO_PACK_SLOTS: readonly AudioPackSlotDescriptor[] = [
  {
    slot: 'bgm-suspense',
    kind: 'bgm',
    key: 'suspense',
    label: 'BGM: Suspense',
    filename: 'bgm-suspense.mp3',
  },
  {
    slot: 'bgm-upbeat',
    kind: 'bgm',
    key: 'upbeat',
    label: 'BGM: Upbeat',
    filename: 'bgm-upbeat.mp3',
  },
  {
    slot: 'bgm-calm',
    kind: 'bgm',
    key: 'calm',
    label: 'BGM: Calm',
    filename: 'bgm-calm.mp3',
  },
  {
    slot: 'sfx-deep_boom',
    kind: 'sfx',
    key: 'deep_boom',
    label: 'SFX: Deep Boom',
    filename: 'sfx-deep_boom.mp3',
  },
  {
    slot: 'sfx-whoosh',
    kind: 'sfx',
    key: 'whoosh',
    label: 'SFX: Whoosh',
    filename: 'sfx-whoosh.mp3',
  },
  {
    slot: 'sfx-pop',
    kind: 'sfx',
    key: 'pop',
    label: 'SFX: Pop',
    filename: 'sfx-pop.mp3',
  },
  {
    slot: 'sfx-ding',
    kind: 'sfx',
    key: 'ding',
    label: 'SFX: Ding',
    filename: 'sfx-ding.mp3',
  },
  {
    slot: 'sfx-tick',
    kind: 'sfx',
    key: 'tick',
    label: 'SFX: Countdown Tick',
    filename: 'sfx-tick.mp3',
  },
] as const;

const AUDIO_DB_NAME = 'zedking_audio_pack_v1';
const AUDIO_STORE_NAME = 'slots';
const AUDIO_DB_VERSION = 1;

interface StoredCustomAudioRecord {
  blob: Blob;
  fileName?: string;
  updatedAt: number;
}

interface CachedAudioResolution {
  buffer: AudioBuffer | null;
  source: AudioSlotSource;
}

const resolvedCache = new Map<string, CachedAudioResolution>();
const inflightLoads = new Map<string, Promise<CachedAudioResolution>>();

export function getBgmPackPath(mood: Exclude<BgmMood, 'none'>): string {
  return `/audio/bgm-${mood}.mp3`;
}

export function getSfxPackPath(sfx: AudioPackSfxName): string {
  return `/audio/sfx-${sfx}.mp3`;
}

export function getSlotPackPath(slot: AudioPackSlotId): string {
  return `/audio/${slot}.mp3`;
}

export function invalidateAudioPackSlotCache(slot: AudioPackSlotId): void {
  const url = getSlotPackPath(slot);
  resolvedCache.delete(url);
  inflightLoads.delete(url);
}

export function clearAudioPackCache(): void {
  resolvedCache.clear();
  inflightLoads.clear();
}

function isPlausibleAudioContentType(contentType: string): boolean {
  if (!contentType) return true;
  const normalized = contentType.toLowerCase();
  if (
    normalized.includes('text/html') ||
    normalized.includes('application/json') ||
    normalized.includes('text/plain') ||
    normalized.includes('application/xml') ||
    normalized.includes('text/xml')
  ) {
    return false;
  }
  return (
    normalized.startsWith('audio/') ||
    normalized.includes('octet-stream') ||
    normalized.includes('mpeg') ||
    normalized.includes('mp3') ||
    normalized.includes('wav') ||
    normalized.includes('ogg')
  );
}

function openAudioPackDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(
      new Error('IndexedDB is not available in this environment.'),
    );
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(AUDIO_DB_NAME, AUDIO_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(AUDIO_STORE_NAME)) {
        db.createObjectStore(AUDIO_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(
        request.error ??
          new Error('Failed to open IndexedDB audio pack store.'),
      );
  });
}

function normalizeStoredRecord(raw: unknown): StoredCustomAudioRecord | null {
  if (raw instanceof Blob) {
    return { blob: raw, updatedAt: 0 };
  }
  if (
    raw &&
    typeof raw === 'object' &&
    'blob' in raw &&
    (raw as { blob: unknown }).blob instanceof Blob
  ) {
    const rec = raw as StoredCustomAudioRecord;
    return {
      blob: rec.blob,
      fileName: typeof rec.fileName === 'string' ? rec.fileName : undefined,
      updatedAt: typeof rec.updatedAt === 'number' ? rec.updatedAt : 0,
    };
  }
  return null;
}

async function getCustomAudioRecord(
  slot: AudioPackSlotId,
): Promise<StoredCustomAudioRecord | null> {
  if (typeof indexedDB === 'undefined') {
    return null;
  }

  let db: IDBDatabase | null = null;
  try {
    db = await openAudioPackDb();
    return await new Promise<StoredCustomAudioRecord | null>(
      (resolve, reject) => {
        const tx = db!.transaction(AUDIO_STORE_NAME, 'readonly');
        const store = tx.objectStore(AUDIO_STORE_NAME);
        const req = store.get(slot);
        req.onsuccess = () => resolve(normalizeStoredRecord(req.result));
        req.onerror = () =>
          reject(req.error ?? new Error('Failed to read audio pack slot.'));
      },
    );
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

async function decodeWithContext(
  ctx: BaseAudioContext,
  bytes: ArrayBuffer,
): Promise<AudioBuffer | null> {
  if (!bytes || bytes.byteLength === 0) {
    return null;
  }
  const decoded = await ctx.decodeAudioData(bytes.slice(0));
  return decoded ?? null;
}

async function validateAudioBlobIfSupported(blob: Blob): Promise<void> {
  if (!blob || blob.size === 0) {
    throw new Error('Uploaded audio file is empty.');
  }

  const bytes = await blob.arrayBuffer();
  if (bytes.byteLength === 0) {
    throw new Error('Uploaded audio file contains no bytes.');
  }

  const AudioCtxCtor =
    typeof window !== 'undefined'
      ? (window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext)
      : undefined;

  if (!AudioCtxCtor) {
    return;
  }

  const ctx = new AudioCtxCtor();
  try {
    await ctx.decodeAudioData(bytes.slice(0));
  } catch (err) {
    const reason =
      err instanceof Error ? err.message : 'Unsupported or corrupted audio format.';
    throw new Error(`Could not decode audio file: ${reason}`);
  } finally {
    void ctx.close().catch(() => {});
  }
}

/**
 * Decodes and saves a user-uploaded custom audio file to IndexedDB (`zedking_audio_pack_v1`)
 * and invalidates any cached AudioBuffer for that slot.
 */
export async function saveCustomAudioSlot(
  slot: AudioPackSlotId,
  blob: Blob,
): Promise<void> {
  await validateAudioBlobIfSupported(blob);

  const fileName =
    typeof File !== 'undefined' && blob instanceof File ? blob.name : undefined;

  const db = await openAudioPackDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(AUDIO_STORE_NAME, 'readwrite');
      const store = tx.objectStore(AUDIO_STORE_NAME);
      const record: StoredCustomAudioRecord = {
        blob,
        fileName,
        updatedAt: Date.now(),
      };
      const req = store.put(record, slot);
      req.onsuccess = () => resolve();
      req.onerror = () =>
        reject(req.error ?? new Error('Failed to store custom audio in IndexedDB.'));
    });
  } finally {
    db.close();
  }

  invalidateAudioPackSlotCache(slot);
}

/**
 * Removes a user-uploaded custom audio override from IndexedDB and invalidates cached buffers.
 */
export async function clearCustomAudioSlot(slot: AudioPackSlotId): Promise<void> {
  if (typeof indexedDB !== 'undefined') {
    const db = await openAudioPackDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(AUDIO_STORE_NAME, 'readwrite');
        const store = tx.objectStore(AUDIO_STORE_NAME);
        const req = store.delete(slot);
        req.onsuccess = () => resolve();
        req.onerror = () =>
          reject(
            req.error ??
              new Error('Failed to remove custom audio slot from IndexedDB.'),
          );
      });
    } finally {
      db.close();
    }
  }

  invalidateAudioPackSlotCache(slot);
}

async function fetchPublicMp3Bytes(url: string): Promise<ArrayBuffer | null> {
  if (typeof fetch !== 'function') {
    return null;
  }

  try {
    const response = await fetch(url);
    if (!response || !response.ok) {
      return null;
    }

    const contentType = response.headers?.get?.('content-type') ?? '';
    if (!isPlausibleAudioContentType(contentType)) {
      return null;
    }

    const arrayBuffer = await response.arrayBuffer();
    if (!arrayBuffer || arrayBuffer.byteLength === 0) {
      return null;
    }
    return arrayBuffer;
  } catch {
    return null;
  }
}

async function resolveSlotAudio(
  ctx: BaseAudioContext,
  slot: AudioPackSlotId,
): Promise<CachedAudioResolution> {
  const url = getSlotPackPath(slot);
  const cached = resolvedCache.get(url);
  if (cached) {
    return cached;
  }

  const existingInflight = inflightLoads.get(url);
  if (existingInflight) {
    return existingInflight;
  }

  const loadPromise = (async (): Promise<CachedAudioResolution> => {
    // 1. User IndexedDB upload override
    try {
      const custom = await getCustomAudioRecord(slot);
      if (custom) {
        const bytes = await custom.blob.arrayBuffer();
        const decoded = await decodeWithContext(ctx, bytes);
        if (decoded) {
          const hit: CachedAudioResolution = {
            buffer: decoded,
            source: 'custom_upload',
          };
          resolvedCache.set(url, hit);
          return hit;
        }
      }
    } catch {
      // Fall through cleanly to static /audio/*.mp3 or procedural synth
    }

    // 2. Static /audio/<name>.mp3 in public/audio/
    try {
      const publicBytes = await fetchPublicMp3Bytes(url);
      if (publicBytes) {
        const decoded = await decodeWithContext(ctx, publicBytes);
        if (decoded) {
          const hit: CachedAudioResolution = {
            buffer: decoded,
            source: 'public_mp3',
          };
          resolvedCache.set(url, hit);
          return hit;
        }
      }
    } catch {
      // Optional CC0 pack file missing or undecodable -> silent fallback to synth
    }

    // 3. Built-in procedural synthesis fallback
    const synthResult: CachedAudioResolution = { buffer: null, source: 'synth' };
    resolvedCache.set(url, synthResult);
    return synthResult;
  })().finally(() => {
    inflightLoads.delete(url);
  });

  inflightLoads.set(url, loadPromise);
  return loadPromise;
}

/**
 * Resolves BGM for a mood in priority order:
 * 1) User IndexedDB upload -> 2) Static `/audio/bgm-<mood>.mp3` -> 3) `null` (procedural synth).
 */
export async function loadOptionalBgmBuffer(
  ctx: BaseAudioContext,
  mood: BgmMood,
): Promise<AudioBuffer | null> {
  if (mood === 'none') {
    return null;
  }
  if (!(AUDIO_PACK_BGM_NAMES as readonly string[]).includes(mood)) {
    return null;
  }
  const res = await resolveSlotAudio(ctx, `bgm-${mood as AudioPackBgmName}`);
  return res.buffer;
}

/**
 * Resolves SFX in priority order:
 * 1) User IndexedDB upload -> 2) Static `/audio/sfx-<name>.mp3` -> 3) `null` (procedural synth).
 */
export async function loadOptionalSfxBuffer(
  ctx: BaseAudioContext,
  sfx: ExtendedSfxType,
): Promise<AudioBuffer | null> {
  if (sfx === 'none') {
    return null;
  }
  if (!(AUDIO_PACK_SFX_NAMES as readonly string[]).includes(sfx)) {
    return null;
  }
  const res = await resolveSlotAudio(ctx, `sfx-${sfx as AudioPackSfxName}`);
  return res.buffer;
}

/**
 * Preloads unique SFX buffers for a timeline in parallel. Missing files resolve silently to absent entries.
 */
export async function preloadOptionalSfxMap(
  ctx: BaseAudioContext,
  sfxList: readonly ExtendedSfxType[],
): Promise<Map<AudioPackSfxName, AudioBuffer>> {
  const packSet = new Set<string>(AUDIO_PACK_SFX_NAMES);
  const unique = Array.from(
    new Set(sfxList.filter((s): s is AudioPackSfxName => packSet.has(s))),
  );
  const loaded = new Map<AudioPackSfxName, AudioBuffer>();
  await Promise.all(
    unique.map(async (name) => {
      const buf = await loadOptionalSfxBuffer(ctx, name);
      if (buf) {
        loaded.set(name, buf);
      }
    }),
  );
  return loaded;
}

/**
 * Plays a cached CC0/custom SFX AudioBuffer if available, otherwise synthesizes it procedurally.
 */
export function playSfxWithFallback(
  ctx: BaseAudioContext,
  destination: AudioNode,
  sfx: ExtendedSfxType,
  startSec: number,
  sfxMap?: ReadonlyMap<AudioPackSfxName, AudioBuffer>,
): void {
  if (sfx === 'none') {
    return;
  }
  const buffer = (AUDIO_PACK_SFX_NAMES as readonly string[]).includes(sfx)
    ? sfxMap?.get(sfx as AudioPackSfxName)
    : undefined;
  if (buffer) {
    const t0 = Math.max(0, startSec);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(destination);
    source.start(t0);
    return;
  }
  triggerSceneSfx(ctx, destination, sfx, startSec);
}

async function probePublicAudioExists(url: string): Promise<boolean> {
  const bytes = await fetchPublicMp3Bytes(url);
  return bytes !== null;
}

/**
 * Returns live resolution status (`'custom_upload' | 'public_mp3' | 'synth'`) for all 8 BGM/SFX slots.
 */
export async function getAudioPackStatus(): Promise<AudioPackSlotStatus[]> {
  return Promise.all(
    AUDIO_PACK_SLOTS.map(async (desc): Promise<AudioPackSlotStatus> => {
      const custom = await getCustomAudioRecord(desc.slot);
      if (custom) {
        return {
          ...desc,
          source: 'custom_upload',
          customFileName: custom.fileName,
        };
      }

      const url = getSlotPackPath(desc.slot);
      const cached = resolvedCache.get(url);
      if (cached) {
        return {
          ...desc,
          source: cached.source === 'custom_upload' ? 'synth' : cached.source,
        };
      }

      const hasPublic = await probePublicAudioExists(url);
      return {
        ...desc,
        source: hasPublic ? 'public_mp3' : 'synth',
      };
    }),
  );
}

/**
 * Plays a live preview for any of the 8 slots (3-second snippet for BGM, full clip for SFX)
 * using the exact resolution priority (custom IndexedDB -> public MP3 -> built-in synth).
 */
export async function previewAudioSlot(
  slot: AudioPackSlotId,
  options?: { onEnded?: () => void },
): Promise<AudioPreviewController> {
  const AudioCtxCtor =
    typeof window !== 'undefined'
      ? (window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext)
      : undefined;

  if (!AudioCtxCtor) {
    throw new Error('Web Audio API (AudioContext) is not supported in this browser.');
  }

  const descriptor = AUDIO_PACK_SLOTS.find((s) => s.slot === slot);
  if (!descriptor) {
    throw new Error(`Unknown audio pack slot: ${slot}`);
  }

  const ctx = new AudioCtxCtor();
  if (ctx.state === 'suspended') {
    await ctx.resume();
  }

  let closed = false;
  let timerId: number | null = null;
  let activeSource: AudioBufferSourceNode | null = null;

  const stop = () => {
    if (closed) return;
    closed = true;
    if (timerId !== null) {
      window.clearTimeout(timerId);
      timerId = null;
    }
    if (activeSource) {
      try {
        activeSource.stop();
      } catch {
        // Ignore already-stopped source
      }
      activeSource.disconnect();
      activeSource = null;
    }
    void ctx.close().catch(() => {});
  };

  try {
    const resolved = await resolveSlotAudio(ctx, slot);
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(descriptor.kind === 'bgm' ? 0.55 : 0.8, 0);
    masterGain.connect(ctx.destination);

    let durationSec: number;
    if (resolved.buffer) {
      durationSec =
        descriptor.kind === 'bgm'
          ? Math.min(3.0, Math.max(0.2, resolved.buffer.duration))
          : Math.max(0.15, resolved.buffer.duration);

      const src = ctx.createBufferSource();
      src.buffer = resolved.buffer;
      src.connect(masterGain);
      activeSource = src;

      if (descriptor.kind === 'bgm') {
        const fadeStart = Math.max(0, durationSec - 0.3);
        masterGain.gain.setValueAtTime(0.55, ctx.currentTime + fadeStart);
        masterGain.gain.linearRampToValueAtTime(
          0.001,
          ctx.currentTime + durationSec,
        );
      }

      src.start(0);
      if (descriptor.kind === 'bgm') {
        src.stop(ctx.currentTime + durationSec);
      }
    } else if (descriptor.kind === 'bgm') {
      durationSec = 3.0;
      const fadeStart = 2.65;
      masterGain.gain.setValueAtTime(0.55, fadeStart);
      masterGain.gain.linearRampToValueAtTime(0.001, durationSec);
      scheduleProceduralBgm(
        ctx,
        masterGain,
        descriptor.key as AudioPackBgmName,
        durationSec,
      );
    } else {
      const sfxKey = descriptor.key as AudioPackSfxName;
      durationSec = sfxKey === 'tick' ? 0.25 : 0.85;
      triggerSceneSfx(ctx, masterGain, sfxKey, 0);
    }

    timerId = window.setTimeout(() => {
      stop();
      options?.onEnded?.();
    }, Math.ceil(durationSec * 1000) + 60);

    return {
      source: resolved.source,
      durationSec,
      stop,
    };
  } catch (err) {
    stop();
    throw err;
  }
}
