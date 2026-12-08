import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUDIO_PACK_SFX_NAMES,
  clearAudioPackCache,
  clearCustomAudioSlot,
  getAudioPackStatus,
  getBgmPackPath,
  getSfxPackPath,
  loadOptionalBgmBuffer,
  loadOptionalSfxBuffer,
  saveCustomAudioSlot,
} from './audioPack';

function createFakeIndexedDbFactory() {
  const storeMap = new Map<string, unknown>();
  const storeNames = new Set<string>();

  const makeReq = <T,>(executor: () => T) => {
    const req: {
      result?: T;
      error?: Error;
      onsuccess?: (() => void) | null;
      onerror?: (() => void) | null;
      onupgradeneeded?: (() => void) | null;
    } = {};
    queueMicrotask(() => {
      try {
        req.result = executor();
        req.onsuccess?.();
      } catch (err) {
        req.error = err instanceof Error ? err : new Error(String(err));
        req.onerror?.();
      }
    });
    return req;
  };

  return {
    storeMap,
    factory: {
      open: () => {
        const req: {
          result?: unknown;
          onsuccess?: (() => void) | null;
          onerror?: (() => void) | null;
          onupgradeneeded?: (() => void) | null;
        } = {};
        const db = {
          objectStoreNames: {
            contains: (name: string) => storeNames.has(name),
          },
          createObjectStore: (name: string) => {
            storeNames.add(name);
          },
          transaction: () => ({
            objectStore: () => ({
              get: (key: string) => makeReq(() => storeMap.get(key)),
              put: (val: unknown, key: string) =>
                makeReq(() => {
                  storeMap.set(key, val);
                  return key;
                }),
              delete: (key: string) =>
                makeReq(() => {
                  storeMap.delete(key);
                }),
            }),
          }),
          close: () => {},
        };
        req.result = db;
        queueMicrotask(() => {
          if (!storeNames.has('slots')) {
            req.onupgradeneeded?.();
          }
          req.onsuccess?.();
        });
        return req;
      },
    } as unknown as IDBFactory,
  };
}

describe('audioPack', () => {
  beforeEach(() => {
    clearAudioPackCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    clearAudioPackCache();
  });

  it('maps expected public/audio paths for BGM moods and SFX names', () => {
    expect(getBgmPackPath('suspense')).toBe('/audio/bgm-suspense.mp3');
    expect(getBgmPackPath('upbeat')).toBe('/audio/bgm-upbeat.mp3');
    expect(getBgmPackPath('calm')).toBe('/audio/bgm-calm.mp3');

    expect(AUDIO_PACK_SFX_NAMES).toEqual([
      'deep_boom',
      'whoosh',
      'pop',
      'ding',
      'tick',
    ]);
    expect(getSfxPackPath('tick')).toBe('/audio/sfx-tick.mp3');
    expect(getSfxPackPath('ding')).toBe('/audio/sfx-ding.mp3');
  });

  it('falls back silently to null on 404 responses without console errors', async () => {
    const consoleErr = vi.spyOn(console, 'error').mockImplementation(() => {});
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = vi.fn().mockResolvedValue(
      new Response('Not Found', { status: 404 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const decodeAudioData = vi.fn();
    const mockCtx = { decodeAudioData } as unknown as BaseAudioContext;

    const sfxResult = await loadOptionalSfxBuffer(mockCtx, 'tick');
    const bgmResult = await loadOptionalBgmBuffer(mockCtx, 'upbeat');

    expect(sfxResult).toBeNull();
    expect(bgmResult).toBeNull();
    expect(decodeAudioData).not.toHaveBeenCalled();
    expect(consoleErr).not.toHaveBeenCalled();
    expect(consoleWarn).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Cached null result prevents redundant fetches on retry
    const secondTry = await loadOptionalSfxBuffer(mockCtx, 'tick');
    expect(secondTry).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('falls back silently to null when server returns 200 HTML SPA fallback', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response('<!doctype html><html></html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const decodeAudioData = vi.fn();
    const mockCtx = { decodeAudioData } as unknown as BaseAudioContext;

    const result = await loadOptionalSfxBuffer(mockCtx, 'ding');
    expect(result).toBeNull();
    expect(decodeAudioData).not.toHaveBeenCalled();
  });

  it('decodes and caches valid audio/mpeg MP3 files and skips fetch for mood/sfx "none"', async () => {
    const fakeAudioBuffer = { duration: 1.5, numberOfChannels: 2 } as AudioBuffer;
    const decodeAudioData = vi.fn().mockResolvedValue(fakeAudioBuffer);
    const mockCtx = { decodeAudioData } as unknown as BaseAudioContext;

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(new Uint8Array([1, 2, 3, 4]), {
        status: 200,
        headers: { 'content-type': 'audio/mpeg' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    expect(await loadOptionalBgmBuffer(mockCtx, 'none')).toBeNull();
    expect(await loadOptionalSfxBuffer(mockCtx, 'none')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    const first = await loadOptionalBgmBuffer(mockCtx, 'calm');
    const second = await loadOptionalBgmBuffer(mockCtx, 'calm');

    expect(first).toBe(fakeAudioBuffer);
    expect(second).toBe(fakeAudioBuffer);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(decodeAudioData).toHaveBeenCalledTimes(1);
  });

  it('resolves priority (custom_upload > public_mp3 > synth) and invalidates cached buffers on save/reset', async () => {
    const fakeDb = createFakeIndexedDbFactory();
    vi.stubGlobal('indexedDB', fakeDb.factory);

    const publicBuffer = { duration: 0.4, numberOfChannels: 2 } as AudioBuffer;
    const customBuffer = { duration: 0.9, numberOfChannels: 2 } as AudioBuffer;

    // Public MP3 exists for sfx-ding, while sfx-pop is 404 (synth)
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/audio/sfx-ding.mp3') {
        return new Response(new Uint8Array([10, 20, 30, 40]), {
          status: 200,
          headers: { 'content-type': 'audio/mpeg' },
        });
      }
      return new Response('Missing', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const decodeAudioData = vi.fn(async (bytes: ArrayBuffer) => {
      const firstByte = new Uint8Array(bytes)[0];
      return firstByte === 99 ? customBuffer : publicBuffer;
    });
    const mockCtx = { decodeAudioData } as unknown as BaseAudioContext;

    // 1. Initially sfx-ding -> public_mp3, sfx-pop -> synth
    expect(await loadOptionalSfxBuffer(mockCtx, 'ding')).toBe(publicBuffer);
    expect(await loadOptionalSfxBuffer(mockCtx, 'pop')).toBeNull();

    // 2. Upload custom override for sfx-ding -> invalidates public cache & takes priority
    const customBlob = new Blob([new Uint8Array([99, 1, 2, 3])], {
      type: 'audio/mpeg',
    });
    await saveCustomAudioSlot('sfx-ding', customBlob);
    expect(await loadOptionalSfxBuffer(mockCtx, 'ding')).toBe(customBuffer);

    // 3. Status reports all 3 source tiers simultaneously
    const statuses = await getAudioPackStatus();
    const dingStatus = statuses.find((s) => s.slot === 'sfx-ding');
    const popStatus = statuses.find((s) => s.slot === 'sfx-pop');
    expect(statuses).toHaveLength(8);
    expect(dingStatus?.source).toBe('custom_upload');
    expect(popStatus?.source).toBe('synth');

    // 4. Clearing custom override invalidates custom cache & restores public_mp3 fallback
    await clearCustomAudioSlot('sfx-ding');
    const afterResetStatuses = await getAudioPackStatus();
    expect(afterResetStatuses.find((s) => s.slot === 'sfx-ding')?.source).toBe(
      'public_mp3',
    );
    expect(await loadOptionalSfxBuffer(mockCtx, 'ding')).toBe(publicBuffer);
  });

  it('rejects undecodable audio uploads without persisting corrupt data to IndexedDB', async () => {
    const fakeDb = createFakeIndexedDbFactory();
    vi.stubGlobal('indexedDB', fakeDb.factory);
    vi.stubGlobal('window', {
      AudioContext: class {
        decodeAudioData() {
          return Promise.reject(new Error('Invalid MP3 header'));
        }
        close() {
          return Promise.resolve();
        }
      },
    });

    const badBlob = new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/mpeg' });
    await expect(saveCustomAudioSlot('bgm-upbeat', badBlob)).rejects.toThrow(
      'Could not decode audio file: Invalid MP3 header',
    );
    expect(fakeDb.storeMap.has('bgm-upbeat')).toBe(false);
  });
});
