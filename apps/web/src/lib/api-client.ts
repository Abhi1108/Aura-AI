import type { ApiErrorBody, ApiErrorResponse, ApiMeta, ApiSuccessResponse } from '@aura/shared';

/** Structured error thrown when an API request fails. */
export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: ApiErrorBody['details'];

  constructor(status: number, code: string, message: string, details?: ApiErrorBody['details']) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let refreshPromise: Promise<boolean> | null = null;

async function attemptSessionRefresh(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = fetch('/api/v1/auth/refresh', {
      method: 'POST',
      credentials: 'include',
    })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

export interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  skipRefresh?: boolean;
}

/**
 * Unified typed HTTP client for all /api/v1 endpoints.
 * Unwraps `{ data, meta }` envelopes, refreshes expired access cookies once, and throws ApiClientError.
 */
export async function apiRequestWithMeta<T>(
  path: string,
  options: RequestOptions = {},
): Promise<{ data: T; meta?: ApiMeta }> {
  const { body, headers, skipRefresh, ...rest } = options;
  const url = path.startsWith('/api/') ? path : `/api/v1${path.startsWith('/') ? path : `/${path}`}`;

  const init: RequestInit = {
    ...rest,
    credentials: 'include',
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(headers ?? {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  };

  let res = await fetch(url, init);

  if (res.status === 401 && !skipRefresh && !url.includes('/auth/login') && !url.includes('/auth/refresh')) {
    const refreshed = await attemptSessionRefresh();
    if (refreshed) {
      res = await fetch(url, init);
    }
  }

  const parsed = (await res.json().catch(() => null)) as
    | ApiSuccessResponse<T>
    | ApiErrorResponse
    | null;

  if (!res.ok) {
    const errBody = parsed && 'error' in parsed ? parsed.error : null;
    throw new ApiClientError(
      res.status,
      errBody?.code || `HTTP_${res.status}`,
      errBody?.message || `Request failed (${res.status})`,
      errBody?.details,
    );
  }

  if (parsed && 'data' in parsed) {
    return { data: parsed.data, meta: parsed.meta };
  }

  throw new ApiClientError(500, 'INVALID_RESPONSE', 'Unexpected API response format');
}

/** Convenience wrapper returning only the unwrapped `data` payload. */
export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const result = await apiRequestWithMeta<T>(path, options);
  return result.data;
}

/** Typed convenience methods for REST verbs. */
export const apiClient = {
  get: <T>(path: string, options?: RequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'GET' }),
  getWithMeta: <T>(path: string, options?: RequestOptions) =>
    apiRequestWithMeta<T>(path, { ...options, method: 'GET' }),
  post: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'POST', body }),
  patch: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'PATCH', body }),
  put: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'PUT', body }),
  delete: <T>(path: string, options?: RequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'DELETE' }),
};
