// Session bearer token is stored STRICTLY in JavaScript runtime memory — NEVER in localStorage or sessionStorage.
let inMemoryBearerToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryBearerToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryBearerToken;
}

function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const configuredBase = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  if (!configuredBase) {
    return normalizedPath;
  }
  // Never route production browser traffic to localhost
  if (import.meta.env.PROD && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(configuredBase)) {
    return normalizedPath;
  }
  return `${configuredBase}${normalizedPath}`;
}

export async function apiFetch<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    headers?: Record<string, string>;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (inMemoryBearerToken) {
    headers.Authorization = `Bearer ${inMemoryBearerToken}`;
  }

  let res: Response;
  try {
    res = await fetch(resolveApiUrl(path), {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new Error('Network error: Unable to reach RUPYO servers. Check your internet connection and try again.');
  }

  const rawText = await res.text().catch(() => '');
  let data: Record<string, unknown> = {};
  if (rawText) {
    try {
      data = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      data = {};
    }
  }

  if (!res.ok) {
    const serverMsg =
      (typeof data.error === 'string' && data.error) ||
      (typeof data.message === 'string' && data.message) ||
      '';

    let fallbackMsg = `Request failed (${res.status})`;
    if (res.status === 404) {
      fallbackMsg = 'Service endpoint not found (404). Please verify backend API routes are deployed.';
    } else if (res.status === 429) {
      fallbackMsg = 'Too many requests. Please wait a moment before trying again.';
    } else if (res.status >= 500) {
      fallbackMsg = 'Server error while processing your request. Please try again shortly.';
    }

    const err = new Error(serverMsg || fallbackMsg) as Error & { payload?: unknown; status?: number };
    err.payload = data;
    err.status = res.status;
    throw err;
  }

  return data as T;
}
