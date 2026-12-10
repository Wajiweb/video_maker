export type CapabilityId =
  | 'webcodecs'
  | 'offscreenCanvas'
  | 'moduleWorker'
  | 'audioContext'
  | 'offlineAudioContext'
  | 'indexedDb'
  | 'saveFilePicker';

export type CapabilityLevel = 'critical' | 'optional';

export type CapabilityVerification = 'probe' | 'runtime';

export interface CapabilityStatus {
  id: CapabilityId;
  label: string;
  level: CapabilityLevel;
  supported: boolean;
  reason: string;
  verifiedAt: CapabilityVerification;
}

export interface CapabilityReport {
  ok: boolean;
  capabilities: Record<CapabilityId, CapabilityStatus>;
  missingCritical: CapabilityStatus[];
  missingOptional: CapabilityStatus[];
}

export const CAPABILITY_IDS: readonly CapabilityId[] = [
  'webcodecs',
  'offscreenCanvas',
  'moduleWorker',
  'audioContext',
  'offlineAudioContext',
  'indexedDb',
  'saveFilePicker',
];

// Capabilities without which an MP4 export cannot start at all.
export const EXPORT_REQUIRED_CAPABILITIES: readonly CapabilityId[] = [
  'webcodecs',
  'offscreenCanvas',
  'moduleWorker',
];

interface CapabilityMeta {
  label: string;
  level: CapabilityLevel;
}

const CAPABILITY_META: Record<CapabilityId, CapabilityMeta> = {
  webcodecs: {
    label: 'WebCodecs (VideoEncoder + AudioEncoder)',
    level: 'critical',
  },
  offscreenCanvas: { label: 'OffscreenCanvas 2D', level: 'critical' },
  moduleWorker: { label: 'Module Web Workers', level: 'critical' },
  audioContext: { label: 'AudioContext', level: 'critical' },
  offlineAudioContext: { label: 'OfflineAudioContext', level: 'critical' },
  indexedDb: { label: 'IndexedDB', level: 'optional' },
  saveFilePicker: {
    label: 'Save File Picker (showSaveFilePicker)',
    level: 'optional',
  },
};

interface ProbeResult {
  supported: boolean;
  reason: string;
  verifiedAt: CapabilityVerification;
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function probeWebCodecs(): ProbeResult {
  const hasVideo = typeof VideoEncoder !== 'undefined';
  const hasAudio = typeof AudioEncoder !== 'undefined';
  if (!hasVideo || !hasAudio) {
    const missing = [
      hasVideo ? null : 'VideoEncoder',
      hasAudio ? null : 'AudioEncoder',
    ]
      .filter((item): item is string => item !== null)
      .join(' and ');
    return {
      supported: false,
      reason: `${missing} ${missing.includes(' and ') ? 'are' : 'is'} missing. MP4 export needs WebCodecs — use a recent Chromium-based browser (Chrome, Edge, Brave) or Safari 17+.`,
      verifiedAt: 'probe',
    };
  }
  return {
    supported: true,
    reason:
      'Encoders exist; concrete H.264/AAC support is verified when the export worker starts.',
    verifiedAt: 'runtime',
  };
}

function probeOffscreenCanvas(): ProbeResult {
  if (typeof OffscreenCanvas === 'undefined') {
    return {
      supported: false,
      reason:
        'OffscreenCanvas is not implemented in this browser, so frames cannot be rendered off the main thread. Use a recent Chromium-based browser or Safari 17+.',
      verifiedAt: 'probe',
    };
  }

  try {
    const canvas = new OffscreenCanvas(2, 2);
    const ctx = canvas.getContext('2d');
    // Release the backing store immediately so the probe leaves nothing behind.
    canvas.width = 0;
    canvas.height = 0;
    if (!ctx) {
      return {
        supported: false,
        reason:
          'OffscreenCanvas exists but a 2D context could not be created on the main thread.',
        verifiedAt: 'probe',
      };
    }
  } catch (err) {
    return {
      supported: false,
      reason: `OffscreenCanvas could not be created: ${errorText(err)}`,
      verifiedAt: 'probe',
    };
  }

  return {
    supported: true,
    reason:
      'Main-thread OffscreenCanvas works; 2D context creation inside a module Web Worker can only be verified when the export worker starts.',
    verifiedAt: 'runtime',
  };
}

function probeModuleWorker(): ProbeResult {
  if (typeof Worker === 'undefined') {
    return {
      supported: false,
      reason:
        'The Worker constructor is missing, so the export Web Worker cannot be started.',
      verifiedAt: 'probe',
    };
  }
  return {
    supported: true,
    reason:
      'Worker exists; module-worker loading is only verified when the export worker is constructed.',
    verifiedAt: 'runtime',
  };
}

function probeAudioContext(): ProbeResult {
  const scope = globalThis as {
    AudioContext?: unknown;
    webkitAudioContext?: unknown;
  };
  if (
    typeof scope.AudioContext === 'undefined' &&
    typeof scope.webkitAudioContext === 'undefined'
  ) {
    return {
      supported: false,
      reason:
        'The Web Audio API is not available, so voiceover playback and mixing are impossible in this browser.',
      verifiedAt: 'probe',
    };
  }
  return {
    supported: true,
    reason: 'Constructor exists; a context is only created after a user gesture.',
    verifiedAt: 'runtime',
  };
}

function probeOfflineAudioContext(): ProbeResult {
  const scope = globalThis as {
    OfflineAudioContext?: unknown;
    webkitOfflineAudioContext?: unknown;
  };
  if (
    typeof scope.OfflineAudioContext === 'undefined' &&
    typeof scope.webkitOfflineAudioContext === 'undefined'
  ) {
    return {
      supported: false,
      reason:
        'OfflineAudioContext is missing, so the audio mix used for preview and export cannot be rendered.',
      verifiedAt: 'probe',
    };
  }
  return {
    supported: true,
    reason: 'Constructor exists; rendering is verified when a mix is built.',
    verifiedAt: 'runtime',
  };
}

function probeIndexedDb(): ProbeResult {
  if (typeof indexedDB === 'undefined' || typeof indexedDB.open !== 'function') {
    return {
      supported: false,
      reason:
        'IndexedDB is unavailable, so generated scene images cannot be cached; every scene will be regenerated.',
      verifiedAt: 'probe',
    };
  }
  return {
    supported: true,
    reason:
      'API exists; opening the database can still be blocked (private mode, storage pressure) and is handled best-effort.',
    verifiedAt: 'runtime',
  };
}

interface SaveFilePickerWindow {
  showSaveFilePicker?: unknown;
}

function probeSaveFilePicker(): ProbeResult {
  const pickerWin =
    typeof window === 'undefined' ? undefined : (window as SaveFilePickerWindow);
  if (!pickerWin || typeof pickerWin.showSaveFilePicker !== 'function') {
    return {
      supported: false,
      reason:
        'showSaveFilePicker is unavailable, so exports fall back to an in-memory buffer plus an automatic browser download.',
      verifiedAt: 'probe',
    };
  }
  return {
    supported: true,
    reason: 'Picker exists; the prompt itself only appears on a user gesture.',
    verifiedAt: 'runtime',
  };
}

const PROBES: Record<CapabilityId, () => ProbeResult> = {
  webcodecs: probeWebCodecs,
  offscreenCanvas: probeOffscreenCanvas,
  moduleWorker: probeModuleWorker,
  audioContext: probeAudioContext,
  offlineAudioContext: probeOfflineAudioContext,
  indexedDb: probeIndexedDb,
  saveFilePicker: probeSaveFilePicker,
};

function safeProbe(id: CapabilityId): CapabilityStatus {
  const meta = CAPABILITY_META[id];
  let result: ProbeResult;
  try {
    result = PROBES[id]();
  } catch (err) {
    result = {
      supported: false,
      reason: `Capability probe failed: ${errorText(err)}`,
      verifiedAt: 'probe',
    };
  }
  return {
    id,
    label: meta.label,
    level: meta.level,
    supported: result.supported,
    reason: result.reason,
    verifiedAt: result.verifiedAt,
  };
}

// Cheap, non-throwing probe: no AudioContext, no IndexedDB connection, canvas store released.
export function detectCapabilities(): CapabilityReport {
  const capabilities = {} as Record<CapabilityId, CapabilityStatus>;
  for (const id of CAPABILITY_IDS) {
    capabilities[id] = safeProbe(id);
  }

  const all = CAPABILITY_IDS.map((id) => capabilities[id]);
  const missingCritical = all.filter(
    (status) => status.level === 'critical' && !status.supported,
  );
  const missingOptional = all.filter(
    (status) => status.level === 'optional' && !status.supported,
  );

  return {
    ok: missingCritical.length === 0,
    capabilities,
    missingCritical,
    missingOptional,
  };
}

export function findMissingCapabilities(
  report: CapabilityReport,
  ids: readonly CapabilityId[],
): CapabilityStatus[] {
  return ids
    .map((id) => report.capabilities[id])
    .filter((status) => !status.supported);
}

export function describeMissingCapabilities(
  statuses: readonly CapabilityStatus[],
): string {
  return statuses.map((status) => `${status.label}: ${status.reason}`).join(' ');
}

// navigator.onLine is advisory (captive portals report true), so treat it as a hint only.
export function isOnline(): boolean {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
}

export function subscribeOnlineStatus(
  listener: (online: boolean) => void,
): () => void {
  if (
    typeof window === 'undefined' ||
    typeof window.addEventListener !== 'function'
  ) {
    return () => {};
  }

  const handleOnline = () => listener(true);
  const handleOffline = () => listener(false);
  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);

  return () => {
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);
  };
}
