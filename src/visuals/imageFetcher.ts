import type { AspectRatio, Scene, VisualStyle } from '../types/script';
import {
  computeImageCacheKey,
  getCachedImage,
  putCachedImage,
} from './imageCache';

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
    try {
      const parsed = JSON.parse(errText) as CloudflareAiJsonResponse;
      const cfMsg = parsed.errors?.[0]?.message ?? parsed.error;
      if (cfMsg) {
        throw new Error(`Cloudflare AI error (HTTP ${response.status}): ${cfMsg}`);
      }
    } catch (inner) {
      if (inner instanceof Error && inner.message.startsWith('Cloudflare AI error')) {
        throw inner;
      }
    }
    throw new Error(
      `Cloudflare AI HTTP ${response.status}: ${errText.slice(0, 220) || 'Request failed.'}`,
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
      `Cloudflare AI returned unexpected response (${contentType || 'unknown'}): ${text.slice(0, 180)}`,
    );
  }

  if (parsed.success === false) {
    const msg = parsed.errors?.[0]?.message ?? parsed.error ?? 'Cloudflare AI failure.';
    throw new Error(`Cloudflare AI error: ${msg}`);
  }

  const base64Image = parsed.result?.image;
  if (!base64Image || typeof base64Image !== 'string') {
    throw new Error('Cloudflare AI response did not include result.image.');
  }

  const { bytes, mimeType } = decodeBase64ToBytes(base64Image);
  return new Blob([new Uint8Array(bytes)], { type: mimeType });
}

export async function generateSingleSceneImage(params: {
  scene: Scene;
  style: VisualStyle;
  aspectRatio: AspectRatio;
  model: CloudflareImageModel;
  accountId: string;
  apiToken: string;
  forceRegenerate?: boolean;
}): Promise<{ blob: Blob; fromCache: boolean }> {
  const {
    scene,
    style,
    aspectRatio,
    model,
    accountId,
    apiToken,
    forceRegenerate = false,
  } = params;

  const styledPrompt = buildStyledPrompt(scene.visualPrompt, style);
  const cacheKey = computeImageCacheKey(model, aspectRatio, styledPrompt);

  if (!forceRegenerate) {
    const cached = await getCachedImage(cacheKey);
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

  const response = await fetch('/api/proxy', {
    method: 'POST',
    headers,
    body: requestBody,
  });

  const blob = await parseCloudflareImageResponse(response);
  await putCachedImage(cacheKey, blob);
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
