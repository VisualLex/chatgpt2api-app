/**
 * Two same-origin transports, both unchanged from the legacy client:
 *  - session endpoints on the standalone management server (/api/session,
 *    /api/runtime, /api/logout, /api/runtime/retry), authenticated by cookie;
 *  - the single admin envelope POST /api/chatgpt2api-native/manage, which the
 *    server forwards to the Python backend with the private admin secret.
 */

export class ApiError extends Error {
  status?: number
  constructor(message: string, status?: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export interface RequestOptions {
  method?: string
  body?: unknown
  timeoutMs?: number
  fetcher?: typeof globalThis.fetch
}

const DEFAULT_TIMEOUT_MS = 140_000

function extractError(data: unknown, status: number): string {
  const detail = (data as Record<string, unknown> | null)?.detail as Record<string, unknown> | unknown | undefined
  const error = (data as Record<string, unknown> | null)?.error as Record<string, unknown> | string | undefined
  const candidate =
    (detail && typeof detail === 'object' && typeof (detail as Record<string, unknown>).error === 'string' && (detail as Record<string, unknown>).error) ||
    (detail && typeof detail === 'object' && typeof (detail as Record<string, unknown>).message === 'string' && (detail as Record<string, unknown>).message) ||
    (detail && typeof detail === 'string' && detail) ||
    (error && typeof error === 'object' && typeof (error as Record<string, unknown>).message === 'string' && (error as Record<string, unknown>).message) ||
    (error && typeof error === 'string' && error) ||
    null
  if (typeof candidate === 'string' && candidate) return candidate
  if (candidate) return JSON.stringify(candidate)
  return `HTTP ${status}`
}

export async function request<T = unknown>(url: string, options: RequestOptions = {}): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS)
  try {
    const response = await (options.fetcher ?? globalThis.fetch)(url, {
      method: options.method ?? 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      signal: controller.signal,
    })
    const text = await response.text()
    let data: unknown
    try {
      data = JSON.parse(text)
    } catch {
      throw new ApiError(`HTTP ${response.status}: 返回内容不是 JSON`, response.status)
    }
    if (!response.ok) throw new ApiError(extractError(data, response.status), response.status)
    return data as T
  } catch (error) {
    if (controller.signal.aborted) throw new ApiError('服务请求超时')
    throw error
  } finally {
    clearTimeout(timer)
  }
}

/** Management-server session endpoints. */
export function sessionApi<T = unknown>(path: string, options: RequestOptions = {}) {
  return request<T>(path, options)
}

/** Backend admin envelope: the browser never sees the admin secret. */
export function manage<T = unknown>(path: string, options: RequestOptions = {}) {
  const { method = 'GET', body, timeoutMs, fetcher } = options
  return request<T>('/api/chatgpt2api-native/manage', {
    method: 'POST',
    body: { path, method, body },
    timeoutMs,
    fetcher,
  })
}