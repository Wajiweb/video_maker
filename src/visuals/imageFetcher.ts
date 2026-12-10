import type { AspectRatio, Scene, VisualStyle } from '../types/script';
import { isOnline } from '../utils/capabilities';
import {
  computeImageCacheKey,
  getCachedImage,
  putCachedImage,
} from './imageCache';

const IMAGE_REQUEST_TIMEOUT_MS = 60_000;

export const CLOUDFLARE_IMAGE_MODELS = [
  '@cf/black-forest-labs/flux-1-schnell',
  '@cf/black-forest-labs/flux-2-klein-4b',
] as const;

export type CloudflareImageModel = (typeof CLOUDFLARE_IMAGE_MODELS)[number];

export type SceneVisualStatus = 'idle' | 'generating' | 'ready' | 'error';

export interface SceneVisualAsset {
  sceneId: number;
  status: SceneVisualStatus;
  blob: Blob | null;
  bitmap: ImageBitmap | null;
  previewUrl: string | null;
  source: 'cloudflare' | 'upload' | 'cache' | 'none';
  error: string | null;
}

const STYLE_PROMPT_SUFFIX: Record<VisualStyle, string> = {
  story_ai:
    'cinematic storytelling photography, dramatic chiaroscuro lighting, rich depth, ultra-detailed, no text or watermarks',
  flat_vector:
    'crisp modern flat vector illustration, bold geometric shapes, clean editorial graphic palette, no text or watermarks',
  comic:
    'graphic novel ink and halftone illustration, expressive framing, dramatic shadows, no speech bubbles or text',
  paper_cutout:
    'tactile layered paper cutout diorama craft, crisp cardstock shadows, rich depth layers, no text or watermarks',
  horror:
    'eerie atmospheric dark thriller aesthetic, foggy low-key lighting, unsettling silhouettes, no text or watermarks',
  chalkboard:
    'dark greenboard chalkboard hand-drawn white and yellow chalk diagram illustration, subtle chalk dust texture, no watermarks',
  glow_sketch:
    'dark moody atmospheric neon gold glowing vector line art on deep obsidian background, crisp high contrast, no watermarks',
  pixel_art:
    'crisp 16-bit retro pixel art RPG scene, vibrant limited palette, clean pixel grid sprites, no watermarks',
  mythology:
    'sacred Puranic and epic Indian mythology painting, radiant golden divine haloes, celestial lighting, rich temple architecture, no text or watermarks',
  whiteboard_sketch:
    'clean whiteboard marker sketch illustration on warm paper background, crisp ink lines, no watermarks',
  stick_figure:
    'minimalist hand-drawn stick figure explainer illustration, clean expressive outlines, no watermarks',
  neon_cyber:
    'synthwave cyberpunk neon perspective grid, glowing cyan and magenta horizon lighting, no text or watermarks',
};

const MODEL_DIMENSIONS: Record<AspectRatio, { width: number; height: number }> = {
  '9:16': { width: 576, height: 1024 },
  '16:9': { width: 1024, height: 576 },
  '4:5': { width: 768, height: 960 },
  '1:1': { width: 1024, height: 1024 },
};

export function buildStyledPrompt(
  visualPrompt: string,
  style: VisualStyle,
): string {
  return `${visualPrompt.trim()}, ${STYLE_PROMPT_SUFFIX[style]}`;
}

function decodeBase64ToBytes(base64Input: string): {
  bytes: Uint8Array;
  mimeType: string;
} {
  let explicitMime: string | null = null;
  let rawBase64 = base64Input.trim();

  const dataUriMatch = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.*)$/s.exec(
    rawBase64,
  );
  if (dataUriMatch) {
    explicitMime = dataUriMatch[1].toLowerCase();
    rawBase64 = dataUriMatch[2].trim();
  }

  const binary = atob(rawBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }

  let mimeType = explicitMime;
  if (!mimeType) {
    if (
      bytes.length >= 4 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    ) {
      mimeType = 'image/png';
    } else if (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46
    ) {
      mimeType = 'image/webp';
    } else {
      mimeType = 'image/jpeg';
    }
  }

  return { bytes, mimeType };
}

interface CloudflareAiJsonResponse {
  success?: boolean;
  errors?: Array<{ message?: string; code?: number }>;
  result?: {
    image?: string;
  };
  error?: string;
}

function describeStatusHint(status: number): string {
  if (status === 401 || status === 403) {
    return ' Check the Cloudflare Account ID and API Token in Settings (API Keys).';
  }
  if (status === 404) {
    return ' The /api/proxy endpoint was not found — the app must be served by Cloudflare Pages or the Vite dev server.';
  }
  if (status === 429) {
    return ' Cloudflare rate-limited the request — wait a moment, then retry.';
  }
  if (status >= 500) {
    return ' The upstream Workers AI call or the BYOK proxy failed — retry in a moment.';
  }
  return '';
}

function describeProxyFailure(err: unknown, aborted: boolean): string {
  if (aborted) {
    return `Cloudflare AI image request timed out after ${IMAGE_REQUEST_TIMEOUT_MS / 1000}s. Workers AI may be busy — retry, or switch the image model.`;
  }
  if (!isOnline()) {
    return 'You appear to be offline. Reconnect to the internet, then generate the scene image again.';
  }
  const detail = err instanceof Error ? err.message : 'Unknown network error';
  return `Could not reach the OpenGen BYOK proxy at /api/proxy (${detail}). Check your connection, VPN or content blocker, then retry.`;
}

/**
 * Parses either Cloudflare Workers AI JSON `{ result: { image: "<base64>" } }`
 * or direct binary image payloads (`image/png`, `image/jpeg`, `image/webp`).
 */
export async function parseCloudflareImageResponse(
  response: Response,
): Promise<Blob> {
  const contentType = (response.headers.get('content-type') ?? '').toLowerCase();

  if (!response.ok) {
    const errText = await response.text();
    const hint = describeStatusHint(response.status);
    try {
      const parsed = JSON.parse(errText) as CloudflareAiJsonResponse;
      const cfMsg = parsed.errors?.[0]?.message ?? parsed.error;
      if (cfMsg) {
        throw new Error(`Cloudflare AI error (HTTP ${response.status}): ${cfMsg}${hint}`);
      }
    } catch (inner) {
      if (inner instanceof Error && inner.message.startsWith('Cloudflare AI error')) {
        throw inner;
      }
    }
    throw new Error(
      `Cloudflare AI HTTP ${response.status}: ${errText.slice(0, 220) || 'Request failed.'}${hint}`,
    );
  }

  if (contentType.startsWith('image/')) {
    const cleanMime = contentType.split(';')[0].trim();
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength === 0) {
      throw new Error('Cloudflare AI returned an empty binary image.');
    }
    return new Blob([buffer], { type: cleanMime });
  }

  const text = await response.text();
  let parsed: CloudflareAiJsonResponse;
  try {
    parsed = JSON.parse(text) as CloudflareAiJsonResponse;
  } catch {
    throw new Error(
      `Cloudflare AI returned unexpected response (${contentType || 'unknown'}): ${text.slice(0, 180)}. The BYOK proxy may have returned an HTML error page.`,
    );
  }

  if (parsed.success === false) {
    const msg = parsed.errors?.[0]?.message ?? parsed.error ?? 'Cloudflare AI failure.';
    throw new Error(`Cloudflare AI error: ${msg}`);
  }

  const base64Image = parsed.result?.image;
  if (!base64Image || typeof base64Image !== 'string') {
    throw new Error(
      'Cloudflare AI response did not include result.image. Confirm the selected model returns an image payload.',
    );
  }

  let decoded: { bytes: Uint8Array; mimeType: string };
  try {
    decoded = decodeBase64ToBytes(base64Image);
  } catch {
    throw new Error(
      'Cloudflare AI returned a malformed base64 image payload. Retry the scene, or switch the image model.',
    );
  }
  return new Blob([new Uint8Array(decoded.bytes)], { type: decoded.mimeType });
}

// One timed request against the BYOK proxy; every failure mode maps to an actionable message.
async function requestSceneImageBlob(
  headers: Record<string, string>,
  requestBody: BodyInit,
): Promise<Blob> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), IMAGE_REQUEST_TIMEOUT_MS);

  try {
    let response: Response;
    try {
      response = await fetch('/api/proxy', {
        method: 'POST',
        headers,
        body: requestBody,
        signal: controller.signal,
      });
    } catch (err) {
      throw new Error(describeProxyFailure(err, controller.signal.aborted));
    }

    try {
      return await parseCloudflareImageResponse(response);
    } catch (err) {
      if (controller.signal.aborted) {
        throw new Error(describeProxyFailure(err, true));
      }
      if (err instanceof TypeError) {
        throw new Error(
          `Lost the connection while downloading the generated image (${err.message}). Check your network, then retry.`,
        );
      }
      throw err;
    }
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function generateSingleSceneImage(params: {
  scene: Scene;
  style: VisualStyle;
  aspectRatio: AspectRatio;
  model: CloudflareImageModel;
  accountId: string;
  apiToken: string;
  forceRegenerate?: boolean;
  onWarning?: (message: string) => void;
}): Promise<{ blob: Blob; fromCache: boolean }> {
  const {
    scene,
    style,
    aspectRatio,
    model,
    accountId,
    apiToken,
    forceRegenerate = false,
    onWarning,
  } = params;

  const styledPrompt = buildStyledPrompt(scene.visualPrompt, style);
  const cacheKey = computeImageCacheKey(model, aspectRatio, styledPrompt);

  if (!forceRegenerate) {
    const cached = await getCachedImage(cacheKey, (message) =>
      onWarning?.(`Scene image cache unavailable (${message}). Generating a fresh image.`),
    );
    if (cached) {
      return { blob: cached, fromCache: true };
    }
  }

  const cleanAccountId = accountId.trim();
  const cleanToken = apiToken.trim();
  if (!cleanAccountId || !cleanToken) {
    throw new Error(
      'Missing Cloudflare Account ID or API Token. Open Settings (API Keys) to configure Workers AI.',
    );
  }

  const targetUrl = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cleanAccountId)}/ai/run/${model}`;

  let requestBody: BodyInit;
  const headers: Record<string, string> = {
    'x-target-url': targetUrl,
    'x-proxy-auth': `Bearer ${cleanToken}`,
  };

  if (model === '@cf/black-forest-labs/flux-2-klein-4b') {
    const dims = MODEL_DIMENSIONS[aspectRatio];
    const formData = new FormData();
    formData.append('prompt', styledPrompt);
    formData.append('width', String(dims.width));
    formData.append('height', String(dims.height));
    formData.append('steps', '4');
    requestBody = formData;
  } else {
    headers['Content-Type'] = 'application/json';
    requestBody = JSON.stringify({
      prompt: styledPrompt,
      num_steps: 4,
    });
  }

  const blob = await requestSceneImageBlob(headers, requestBody);

  // A cache write failure must never discard an image that was already generated.
  await putCachedImage(cacheKey, blob, (message) =>
    onWarning?.(
      `Generated image could not be cached (${message}). It is still used; it will be regenerated next time.`,
    ),
  );
  return { blob, fromCache: false };
}

export async function blobToSceneVisualAsset(
  sceneId: number,
  blob: Blob,
  source: SceneVisualAsset['source'],
): Promise<SceneVisualAsset> {
  const bitmap = await createImageBitmap(blob);
  const previewUrl = URL.createObjectURL(blob);
  return {
    sceneId,
    status: 'ready',
    blob,
    bitmap,
    previewUrl,
    source,
    error: null,
  };
}

export interface BatchGenerationProgress {
  completed: number;
  total: number;
  succeeded: number;
  failed: number;
}

export interface SceneGenerationFailure {
  sceneId: number;
  message: string;
}

/**
 * Generates visuals for a list of scenes in parallel batches of up to 4 concurrent requests.
 */
export async function generateSceneVisualsBatch(params: {
  scenes: Scene[];
  style: VisualStyle;
  aspectRatio: AspectRatio;
  model: CloudflareImageModel;
  accountId: string;
  apiToken: string;
  concurrency?: number;
  forceRegenerate?: boolean;
  onSceneUpdate: (asset: SceneVisualAsset) => void;
  onProgress?: (progress: BatchGenerationProgress) => void;
  onSceneError?: (failure: SceneGenerationFailure) => void;
  onWarning?: (message: string) => void;
}): Promise<BatchGenerationProgress> {
  const {
    scenes,
    style,
    aspectRatio,
    model,
    accountId,
    apiToken,
    concurrency = 4,
    forceRegenerate = false,
    onSceneUpdate,
    onProgress,
    onSceneError,
    onWarning,
  } = params;

  const total = scenes.length;
  let nextIndex = 0;
  let completed = 0;
  let succeeded = 0;
  let failed = 0;

  const worker = async () => {
    while (nextIndex < total) {
      const currentIdx = nextIndex;
      nextIndex += 1;
      const scene = scenes[currentIdx];

      onSceneUpdate({
        sceneId: scene.id,
        status: 'generating',
        blob: null,
        bitmap: null,
        previewUrl: null,
        source: 'none',
        error: null,
      });

      try {
        const { blob, fromCache } = await generateSingleSceneImage({
          scene,
          style,
          aspectRatio,
          model,
          accountId,
          apiToken,
          forceRegenerate,
          onWarning,
        });
        const asset = await blobToSceneVisualAsset(
          scene.id,
          blob,
          fromCache ? 'cache' : 'cloudflare',
        );
        succeeded += 1;
        onSceneUpdate(asset);
      } catch (err) {
        failed += 1;
        const msg =
          err instanceof Error ? err.message : 'Failed to generate scene visual.';
        onSceneError?.({ sceneId: scene.id, message: msg });
        onSceneUpdate({
          sceneId: scene.id,
          status: 'error',
          blob: null,
          bitmap: null,
          previewUrl: null,
          source: 'none',
          error: msg,
        });
      } finally {
        completed += 1;
        onProgress?.({ completed, total, succeeded, failed });
      }
    }
  };

  const workerCount = Math.min(Math.max(1, concurrency), Math.max(1, total));
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  return { completed, total, succeeded, failed };
}
