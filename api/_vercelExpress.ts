import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApiApp } from '../server/app.ts';

type VercelLikeRequest = IncomingMessage & {
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
  _body?: boolean;
};

type VercelLikeResponse = ServerResponse & {
  status?: (code: number) => VercelLikeResponse;
  json?: (body: unknown) => VercelLikeResponse;
};

let cachedApp: ReturnType<typeof createApiApp> | null = null;

function getApp() {
  if (!cachedApp) {
    cachedApp = createApiApp();
  }
  return cachedApp;
}

export async function runExpressHandler(
  req: VercelLikeRequest,
  res: VercelLikeResponse,
  forcedApiPath?: string
): Promise<void> {
  const rawUrl = req.url || '/api';
  const parsed = new URL(rawUrl, 'http://localhost');

  if (forcedApiPath) {
    parsed.searchParams.delete('__path');
    const remainingQs = parsed.searchParams.toString();
    req.url = `${forcedApiPath}${remainingQs ? `?${remainingQs}` : ''}`;
  } else {
    const pathParam = parsed.searchParams.get('__path') || req.query?.__path;
    if (pathParam) {
      const normalizedSegment = (Array.isArray(pathParam) ? pathParam.join('/') : pathParam)
        .replace(/^\/+/, '');
      parsed.searchParams.delete('__path');
      const remainingQs = parsed.searchParams.toString();
      req.url = `/api/${normalizedSegment}${remainingQs ? `?${remainingQs}` : ''}`;
    } else if (!rawUrl.startsWith('/api')) {
      req.url = `/api${rawUrl.startsWith('/') ? '' : '/'}${rawUrl}`;
    }
  }

  if (req.body !== undefined && req.body !== null && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    req._body = true;
  }

  const app = getApp();
  await new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };
    res.once('finish', done);
    res.once('close', done);
    try {
      app(req as unknown as Parameters<typeof app>[0], res as unknown as Parameters<typeof app>[1]);
    } catch (err) {
      console.error('[RUPYO Vercel Adapter] Unhandled error:', err);
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Internal server error.' }));
      }
      done();
    }
  });
}
