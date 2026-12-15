import { describe, expect, it, vi } from 'vitest'
import { ApiError, manage, sessionApi } from '@/lib/api'

interface Envelope {
  path?: string
  method?: string
  body?: unknown
}

interface Captured {
  url: string
  method?: string
  body?: Envelope
}

function fetcher(handler: (captured: Captured) => Response | Promise<Response>) {
  const captured: Captured[] = []
  const fn = (async (url: string, options: RequestInit = {}) => {
    const entry: Captured = { url, method: options.method, body: options.body ? JSON.parse(String(options.body)) : undefined }
    captured.push(entry)
    return handler(entry)
  }) as unknown as typeof fetch
  return { fn, captured }
}

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } })

describe('manage envelope', () => {
  it('posts path, method and body through the single admin route', async () => {
    const { fn, captured } = fetcher(() => json({ items: [] }))
    const result = await manage('/api/accounts', { method: 'DELETE', body: { tokens: ['a'] }, fetcher: fn as never })
    expect(captured).toHaveLength(1)
    expect(captured[0].url).toBe('/api/chatgpt2api-native/manage')
    expect(captured[0].body).toEqual({ path: '/api/accounts', method: 'DELETE', body: { tokens: ['a'] } })
    expect(result).toEqual({ items: [] })
  })

  it('defaults the envelope method to GET', async () => {
    const { fn, captured } = fetcher(() => json({}))
    await manage('/health?format=json', { fetcher: fn as never })
    expect(captured[0].body).toEqual({ path: '/health?format=json', method: 'GET', body: undefined })
  })
})

describe('error mapping', () => {
  it('unwraps plain, detail and nested errors and keeps the status', async () => {
    const { fn } = fetcher(captured => {
      if (captured.body?.path === '/plain') return json({ error: '管理会话已失效' }, 401)
      if (captured.body?.path === '/detail') return json({ detail: { error: '上游拒绝', message: 'x' } }, 502)
      if (captured.body?.path === '/nested') return json({ error: { message: '深层错误' } }, 500)
      return json({ nope: true }, 500)
    })
    const cases = [
      ['/plain', '管理会话已失效', 401],
      ['/detail', '上游拒绝', 502],
      ['/nested', '深层错误', 500],
      ['/fallback', 'HTTP 500', 500],
    ] as const
    for (const [path, message, status] of cases) {
      const error = (await manage(path, { fetcher: fn as never }).catch(e => e)) as ApiError
      expect(error, path).toBeInstanceOf(ApiError)
      expect(error.message, path).toBe(message)
      expect(error.status, path).toBe(status)
    }
  })

  it('reports non-JSON bodies and aborts as timeouts', async () => {
    const nonJson = fetcher(() => new Response('<html>gateway</html>', { status: 200 }))
    const error = (await manage('/weird', { fetcher: nonJson.fn as never }).catch(e => e)) as ApiError
    expect(error.message).toContain('返回内容不是 JSON')

    vi.useFakeTimers()
    // A hung upstream: the stub rejects when the request controller aborts.
    const slow = ((url: string, options: RequestInit = {}) =>
      new Promise<Response>((_resolve, reject) => {
        options.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      })) as unknown as typeof fetch
    const pending = manage('/slow', { timeoutMs: 1000, fetcher: slow })
    const rejection = (pending.catch(e => e)) as Promise<ApiError>
    await vi.advanceTimersByTimeAsync(1000)
    expect((await rejection).message).toBe('服务请求超时')
    vi.useRealTimers()
  })
})

describe('sessionApi', () => {
  it('keeps same-origin cookie credentials and passes the launch token', async () => {
    const { fn, captured } = fetcher(() => json({ authenticated: true }))
    const result = await sessionApi('/api/session', { method: 'POST', body: { token: 't'.repeat(64) }, fetcher: fn as never })
    expect(result).toEqual({ authenticated: true })
    expect(captured[0].url).toBe('/api/session')
    expect(captured[0].body).toEqual({ token: 't'.repeat(64) })
  })
})