const DB_NAME = 'zedking_visual_cache_v1';
const STORE_NAME = 'images';
const DB_VERSION = 1;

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

function openCacheDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB is not available in this environment.'));
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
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

export async function getCachedImage(key: string): Promise<Blob | null> {
  if (typeof indexedDB === 'undefined') {
    return null;
  }
  const db = await openCacheDb();
  try {
    return await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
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
    db.close();
  }
}

export async function putCachedImage(key: string, blob: Blob): Promise<void> {
  if (typeof indexedDB === 'undefined') {
    return;
  }
  const db = await openCacheDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(blob, key);
      req.onsuccess = () => resolve();
      req.onerror = () =>
        reject(req.error ?? new Error('Failed to store image in IndexedDB cache.'));
    });
  } finally {
    db.close();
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
    db.close();
  }
}
