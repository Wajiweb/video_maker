import { describe, expect, it } from 'vitest';
import { computeImageCacheKey } from './imageCache';
import {
  buildStyledPrompt,
  parseCloudflareImageResponse,
} from './imageFetcher';

describe('computeImageCacheKey & buildStyledPrompt', () => {
  it('generates deterministic cache keys sensitive to model, ratio, and prompt', () => {
    const k1 = computeImageCacheKey(
      '@cf/black-forest-labs/flux-1-schnell',
      '9:16',
      'Abyssal trench',
    );
    const k2 = computeImageCacheKey(
      '@cf/black-forest-labs/flux-1-schnell',
      '9:16',
      'Abyssal trench',
    );
    const k3 = computeImageCacheKey(
      '@cf/black-forest-labs/flux-2-klein-4b',
      '9:16',
      'Abyssal trench',
    );
    expect(k1).toBe(k2);
    expect(k1).not.toBe(k3);
    expect(k1).toHaveLength(16);
  });

  it('appends style-specific visual modifiers', () => {
    const styled = buildStyledPrompt('Submarine sonar room', 'horror');
    expect(styled).toContain('Submarine sonar room');
    expect(styled).toContain('thriller');
  });
});

describe('parseCloudflareImageResponse', () => {
  it('parses Cloudflare JSON base64 response and detects PNG magic bytes', async () => {
    // PNG magic bytes: 89 50 4E 47
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const b64 = Buffer.from(pngBytes).toString('base64');

    const response = new Response(
      JSON.stringify({
        success: true,
        errors: [],
        result: { image: b64 },
      }),
      {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      },
    );

    const blob = await parseCloudflareImageResponse(response);
    expect(blob.type).toBe('image/png');
    expect(blob.size).toBe(pngBytes.byteLength);
  });

  it('parses direct binary image/* responses untouched', async () => {
    const webpBytes = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x01, 0x02]);
    const response = new Response(webpBytes, {
      status: 200,
      headers: { 'Content-Type': 'image/webp' },
    });

    const blob = await parseCloudflareImageResponse(response);
    expect(blob.type).toBe('image/webp');
    const out = new Uint8Array(await blob.arrayBuffer());
    expect(Array.from(out)).toEqual(Array.from(webpBytes));
  });

  it('throws descriptive error on Cloudflare error envelopes', async () => {
    const response = new Response(
      JSON.stringify({
        success: false,
        errors: [{ message: 'Invalid Cloudflare API token' }],
      }),
      {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      },
    );

    await expect(parseCloudflareImageResponse(response)).rejects.toThrow(
      'Invalid Cloudflare API token',
    );
  });
});
