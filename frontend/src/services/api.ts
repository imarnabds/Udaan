export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '';

let memoryCsrfToken: string | null = null;
let inFlightCsrfPromise: Promise<string | null> | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export function setCsrfToken(token: string | null): void {
  memoryCsrfToken = token;
}

export function setUnauthorizedHandler(handler: () => void): void {
  onUnauthorizedCallback = handler;
}

function readCsrfCookie(): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie
    .split('; ')
    .find((row) => row.startsWith('XSRF-TOKEN='));
  if (!match) return null;
  return decodeURIComponent(match.split('=')[1] ?? '');
}

export async function ensureCsrfToken(forceRefresh = false): Promise<string | null> {
  if (!forceRefresh) {
    const fromCookie = readCsrfCookie();
    if (fromCookie) {
      memoryCsrfToken = fromCookie;
      return fromCookie;
    }
    if (memoryCsrfToken) {
      return memoryCsrfToken;
    }
  }

  if (inFlightCsrfPromise) {
    return inFlightCsrfPromise;
  }

  inFlightCsrfPromise = (async () => {
    try {
      const suffix = forceRefresh ? '?rotate=false' : '';
      const res = await fetch(`${API_BASE}/api/auth/csrf-token${suffix}`, {
        method: 'GET',
        credentials: 'include',
      });
      if (res.ok) {
        const json = (await res.json()) as { data?: { csrfToken?: string } };
        const token = json.data?.csrfToken ?? readCsrfCookie();
        memoryCsrfToken = token ?? null;
        return memoryCsrfToken;
      }
    } catch {
      // Let mutating call report error cleanly if network unavailable
    } finally {
      inFlightCsrfPromise = null;
    }
    return null;
  })();

  return inFlightCsrfPromise;
}

interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  skipAuthRedirect?: boolean;
  _csrfRetried?: boolean;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = (options.method ?? 'GET').toUpperCase();
  const headers = new Headers(options.headers);
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const isMutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
  const requiresCsrf = isMutating && path !== '/api/auth/login';

  if (options.body !== undefined && !isFormData && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (requiresCsrf) {
    const csrfToken = await ensureCsrfToken(false);
    if (csrfToken) {
      headers.set('X-CSRF-Token', csrfToken);
    }
  }

  const requestBody: BodyInit | undefined =
    options.body === undefined
      ? undefined
      : isFormData
        ? (options.body as FormData)
        : JSON.stringify(options.body);

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    method,
    headers,
    credentials: 'include',
    body: requestBody,
  });

  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    const code = payload?.error?.code ?? 'REQUEST_FAILED';

    // Heal out-of-sync double-submit CSRF tokens (e.g. cross-tab rotation) once automatically
    if (response.status === 403 && code === 'CSRF_INVALID' && requiresCsrf && !options._csrfRetried) {
      const refreshedToken = await ensureCsrfToken(true);
      if (refreshedToken) {
        return apiRequest<T>(path, { ...options, _csrfRetried: true });
      }
    }

    const message =
      response.status === 403 && code === 'CSRF_INVALID' && options._csrfRetried && !readCsrfCookie()
        ? 'Invalid or missing CSRF token. Your browser may be blocking cross-site security cookies required for this session.'
        : (payload?.error?.message ?? `Request failed (${response.status})`);
    const details = payload?.error?.details;

    if (response.status === 401 && !options.skipAuthRedirect && onUnauthorizedCallback) {
      onUnauthorizedCallback();
    }

    throw new ApiError(response.status, code, message, details);
  }

  if (payload?.data?.csrfToken && typeof payload.data.csrfToken === 'string') {
    memoryCsrfToken = payload.data.csrfToken;
  }

  return payload.data as T;
}

export function buildQueryString(params: Record<string, string | number | boolean | undefined>): string {
  const searchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      searchParams.set(key, String(value));
    }
  }
  const qs = searchParams.toString();
  return qs ? `?${qs}` : '';
}
