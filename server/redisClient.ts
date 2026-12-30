// Zero-dependency Upstash Redis / Vercel KV REST client for serverless persistence.
// Works seamlessly with both UPSTASH_REDIS_REST_* and Vercel KV_REST_API_* environment variables.

function getRedisCredentials(): { url: string; token: string } | null {
  const url = (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '')
    .trim()
    .replace(/\/+$/, '');
  const token = (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '').trim();
  if (!url || !token) return null;
  return { url, token };
}

export function isRedisConfigured(): boolean {
  return getRedisCredentials() !== null;
}

export function isServerlessRuntime(): boolean {
  return Boolean(
    process.env.VERCEL === '1' ||
      process.env.VERCEL_ENV ||
      process.env.AWS_LAMBDA_FUNCTION_NAME
  );
}

export function isProductionOrServerlessRuntime(): boolean {
  return isServerlessRuntime() || process.env.NODE_ENV === 'production';
}

export async function redisCommand<T = unknown>(args: Array<string | number>): Promise<T> {
  const creds = getRedisCredentials();
  if (!creds) {
    throw new Error('Redis REST credentials are not configured.');
  }

  const res = await fetch(creds.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${creds.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(args),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Redis REST error (${res.status}): ${text || res.statusText}`);
  }

  const data = (await res.json()) as { result?: T; error?: string };
  if (data.error) {
    throw new Error(`Redis command failed: ${data.error}`);
  }
  return data.result as T;
}

export async function redisPipeline(commands: Array<Array<string | number>>): Promise<unknown[]> {
  const creds = getRedisCredentials();
  if (!creds) {
    throw new Error('Redis REST credentials are not configured.');
  }

  const res = await fetch(`${creds.url}/pipeline`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${creds.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(commands),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Redis pipeline error (${res.status}): ${text || res.statusText}`);
  }

  const results = (await res.json()) as Array<{ result?: unknown; error?: string }>;
  for (const item of results) {
    if (item?.error) {
      throw new Error(`Redis pipeline item error: ${item.error}`);
    }
  }
  return results.map((r) => r.result);
}

export async function redisGet(key: string): Promise<string | null> {
  const val = await redisCommand<string | null>(['GET', key]);
  return val ?? null;
}

export async function redisSet(key: string, value: string, ttlSeconds?: number): Promise<void> {
  if (ttlSeconds && ttlSeconds > 0) {
    await redisCommand(['SET', key, value, 'EX', Math.ceil(ttlSeconds)]);
  } else {
    await redisCommand(['SET', key, value]);
  }
}

export async function redisTtl(key: string): Promise<number> {
  const ttl = await redisCommand<number>(['TTL', key]);
  return typeof ttl === 'number' ? ttl : -2;
}

export async function redisDel(...keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  await redisCommand(['DEL', ...keys]);
}
