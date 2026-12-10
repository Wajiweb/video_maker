import type { IncomingMessage, ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { handleProxyRequest } from './functions/api/proxyCore';

function readNodeRequestBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer | string) => {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function localByokProxyPlugin(): Plugin {
  return {
    name: 'local-byok-proxy',
    configureServer(server) {
      server.middlewares.use(
        '/api/proxy',
        async (req: IncomingMessage, res: ServerResponse) => {
          try {
            const host = req.headers.host ?? 'localhost:5173';
            const url = new URL(req.url ?? '/api/proxy', `http://${host}`);
            const method = req.method ?? 'GET';

            const headers = new Headers();
            for (const [key, value] of Object.entries(req.headers)) {
              if (value === undefined) continue;
              if (Array.isArray(value)) {
                for (const item of value) headers.append(key, item);
              } else {
                headers.set(key, value);
              }
            }

            const body =
              method === 'GET' || method === 'HEAD'
                ? undefined
                : await readNodeRequestBody(req);

            const webRequest = new Request(url.toString(), {
              method,
              headers,
              body: body && body.byteLength > 0 ? new Uint8Array(body) : undefined,
            });

            const webResponse = await handleProxyRequest(webRequest);
            res.statusCode = webResponse.status;
            webResponse.headers.forEach((val, key) => {
              res.setHeader(key, val);
            });
            if (!webResponse.body) {
              res.end();
              return;
            }
            const reader = webResponse.body.getReader();
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (value) res.write(Buffer.from(value));
            }
            res.end();
          } catch (err) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                error:
                  err instanceof Error ? err.message : 'Local proxy middleware error',
              }),
            );
          }
        },
      );
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), localByokProxyPlugin()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  worker: {
    format: 'es',
  },
});
