const DB_NAME = 'zedking_visual_cache_v1';
const STORE_NAME = 'images';
const DB_VERSION = 1;
const OPEN_TIMEOUT_MS = 3000;
const OPEN_TIMEOUT_MESSAGE = 'Opening the IndexedDB visual cache timed out.';

/**
 * Deterministic 64-bit FNV-1a hex key for caching generated scene visuals across sessions.
 */
export function computeImageCacheKey(
  model: string,
  aspectRatio: string,
  visualPrompt: string,
): string {
  const input = `${model}::${aspectRatio}::${visualPrompt.trim()}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${part1}${part2}`;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  message: string,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error(errorMessage(err)));
      },
    );
  });
}

// A blocked open must not stall generation forever; a late connection is closed, not leaked.
function openCacheDbWithTimeout(): Promise<IDBDatabase> {
  const opening = openCacheDb();
  return withTimeout(opening, OPEN_TIMEOUT_MS, OPEN_TIMEOUT_MESSAGE).catch(
    (err: unknown) => {
      void opening
        .then((db) => closeQuietly(db))
        .catch(() => undefined);
      throw err instanceof Error ? err : new Error(errorMessage(err));
    },
  );
}

function openCacheDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB is not available in this environment.'));
  }

  return new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (err) {
      reject(
        err instanceof Error
          ? err
          : new Error('Failed to open IndexedDB visual cache.'),
      );
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Failed to open IndexedDB visual cache.'));
  });
}

function closeQuietly(db: IDBDatabase): void {
  try {
    db.close();
  } catch {
    // Closing an already-closed connection is harmless.
  }
}

// Best-effort read: never rejects, so a blocked IndexedDB falls through to a fresh generation.
export async function getCachedImage(
  key: string,
  onError?: (message: string) => void,
): Promise<Blob | null> {
  if (typeof indexedDB === 'undefined') {
    return null;
  }
  try {
    const db = await openCacheDbWithTimeout();
    try {
      return await new Promise<Blob | null>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        tx.onabort = () =>
          reject(tx.error ?? new Error('IndexedDB cache read transaction aborted.'));
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(key);
        req.onsuccess = () => {
          const val: unknown = req.result;
          resolve(val instanceof Blob ? val : null);
        };
        req.onerror = () =>
          reject(req.error ?? new Error('Failed to read image from IndexedDB cache.'));
      });
    } finally {
      closeQuietly(db);
    }
  } catch (err) {
    onError?.(errorMessage(err));
    return null;
  }
}

// Best-effort write: never rejects, so an already generated (paid) image is never discarded.
export async function putCachedImage(
  key: string,
  blob: Blob,
  onError?: (message: string) => void,
): Promise<void> {
  if (typeof indexedDB === 'undefined') {
    return;
  }
  try {
    const db = await openCacheDbWithTimeout();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.onabort = () =>
          reject(tx.error ?? new Error('IndexedDB cache write transaction aborted.'));
        const store = tx.objectStore(STORE_NAME);
        const req = store.put(blob, key);
        req.onsuccess = () => resolve();
        req.onerror = () =>
          reject(req.error ?? new Error('Failed to store image in IndexedDB cache.'));
      });
    } finally {
      closeQuietly(db);
    }
  } catch (err) {
    onError?.(errorMessage(err));
  }
}

export async function clearImageCache(): Promise<void> {
  const db = await openCacheDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.clear();
      req.onsuccess = () => resolve();
      req.onerror = () =>
        reject(req.error ?? new Error('Failed to clear IndexedDB visual cache.'));
    });
  } finally {
    closeQuietly(db);
  }
}
