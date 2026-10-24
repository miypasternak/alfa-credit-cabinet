import type { ApiErrorBody } from './types';

const TOKEN_KEY = 'alfa-cabinet-token';

/**
 * Токен хранится в sessionStorage: у каждой вкладки своя сессия.
 * Так в одной вкладке можно быть клиентом, а в соседней — аналитиком банка.
 */
export const tokenStorage = {
  get: () => {
    try {
      return sessionStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set: (t: string) => {
    try {
      sessionStorage.setItem(TOKEN_KEY, t);
    } catch {
      /* noop */
    }
  },
  clear: () => {
    try {
      sessionStorage.removeItem(TOKEN_KEY);
    } catch {
      /* noop */
    }
  },
};

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, body: Partial<ApiErrorBody>) {
    super(body.message ?? 'Что-то пошло не так. Попробуйте ещё раз.');
    this.status = status;
    this.code = body.code ?? 'unknown';
    this.details = body.details;
  }
}

type Options = Omit<RequestInit, 'body'> & { body?: unknown; idempotencyKey?: string };

let onUnauthorized: (() => void) | null = null;
export const setUnauthorizedHandler = (fn: () => void) => {
  onUnauthorized = fn;
};

export async function request<T>(path: string, opts: Options = {}): Promise<T> {
  const headers = new Headers(opts.headers);
  const token = tokenStorage.get();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (opts.idempotencyKey) headers.set('Idempotency-Key', opts.idempotencyKey);

  let body: BodyInit | undefined;
  if (opts.body instanceof FormData) {
    body = opts.body;
  } else if (opts.body !== undefined) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(opts.body);
  }

  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, { ...opts, headers, body });
  } catch {
    throw new ApiError(0, { code: 'network', message: 'Нет связи с сервером. Проверьте подключение — мы повторим запрос.' });
  }

  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  // 413 отдаёт прокси перед API (nginx) — без JSON; объясняем по-человечески
  if (res.status === 413 && !(data as Partial<ApiErrorBody>).message) {
    throw new ApiError(413, { code: 'file_too_large', message: 'Сервер не принял файл: он слишком большой. Максимум — 15 МБ, сожмите файл или разделите на части.' });
  }
  if (!res.ok) {
    if (res.status === 401 && onUnauthorized) onUnauthorized();
    throw new ApiError(res.status, data as ApiErrorBody);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown, opts?: Options) => request<T>(path, { ...opts, method: 'POST', body }),
  patch: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PATCH', body }),
  put: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PUT', body }),
  delete: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
};
