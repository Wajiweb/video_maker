export const ALLOWED_PROXY_HOSTS = new Set<string>([
  'api.groq.com',
  'generativelanguage.googleapis.com',
  'api.cloudflare.com',
]);

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Authorization, Accept, x-target-url, x-proxy-auth, x-goog-api-key',
};

function jsonError(status: number, message: string): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...CORS_HEADERS,
    },
  });
}

/**
 * Stateless BYOK proxy handler shared between Cloudflare Pages Functions and Vite dev middleware.
 * Validates target origin against ALLOWED_PROXY_HOSTS and forwards credentials only per-request.
 */
export async function handleProxyRequest(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (request.method !== 'POST') {
    return jsonError(405, `Method ${request.method} not allowed; use POST.`);
  }

  const rawTarget = request.headers.get('x-target-url')?.trim();
  if (!rawTarget) {
    return jsonError(400, 'Missing required x-target-url header.');
  }

  let targetUrl: URL;
  try {
    targetUrl = new URL(rawTarget);
  } catch {
    return jsonError(400, 'Invalid x-target-url header.');
  }

  if (targetUrl.protocol !== 'https:') {
    return jsonError(403, 'Only HTTPS upstream URLs are permitted.');
  }

  if (!ALLOWED_PROXY_HOSTS.has(targetUrl.hostname)) {
    return jsonError(
      403,
      `Host "${targetUrl.hostname}" is not in the BYOK proxy allowlist.`,
    );
  }

  const upstreamHeaders = new Headers();
  const contentType = request.headers.get('content-type');
  if (contentType) {
    upstreamHeaders.set('Content-Type', contentType);
  }

  const accept = request.headers.get('accept');
  if (accept) {
    upstreamHeaders.set('Accept', accept);
  }

  const authHeader =
    request.headers.get('x-proxy-auth') ?? request.headers.get('authorization');
  if (authHeader) {
    upstreamHeaders.set('Authorization', authHeader);
  }

  const googApiKey = request.headers.get('x-goog-api-key');
  if (googApiKey) {
    upstreamHeaders.set('x-goog-api-key', googApiKey);
  }

  try {
    const bodyBytes = await request.arrayBuffer();
    const upstreamResponse = await fetch(targetUrl.toString(), {
      method: 'POST',
      headers: upstreamHeaders,
      body: bodyBytes.byteLength > 0 ? bodyBytes : undefined,
    });

    const responseHeaders = new Headers(CORS_HEADERS);
    const upstreamContentType = upstreamResponse.headers.get('content-type');
    if (upstreamContentType) {
      responseHeaders.set('Content-Type', upstreamContentType);
    }

    const upstreamDisposition = upstreamResponse.headers.get('content-disposition');
    if (upstreamDisposition) {
      responseHeaders.set('Content-Disposition', upstreamDisposition);
    }

    return new Response(upstreamResponse.body, {
      status: upstreamResponse.status,
      headers: responseHeaders,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Upstream proxy request failed.';
    return jsonError(502, `Upstream request error: ${message}`);
  }
}
