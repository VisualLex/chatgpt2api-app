import { beforeEach, describe, expect, it } from 'vitest'
import {
  accountPageNumbers,
  accounts,
  allPageSelected,
  clearAccountSelection,
  filteredAccounts,
  listAccounts,
  refreshAllCount,
  selectAccount,
  selectPage,
  setAccountPageSize,
  setAccountStatusFilter,
  somePageSelected,
  visibleAccounts,
} from '@/stores/accounts'
import { health } from '@/stores/health'
import { getLocalUserKeys, mergeUserKeysWithLocal, saveLocalUserKey } from '@/lib/localKeys'
import { userKeys, createUserKey } from '@/stores/userKeys'
import { history, loadTaskHistory } from '@/stores/history'
import { shell } from '@/stores/shell'

interface ManageCall {
  path: string
  method: string
  body?: unknown
}

function stubManage(routes: Record<string, unknown> | ((call: ManageCall) => unknown)) {
  const calls: ManageCall[] = []
  const fetcher = (async (url: string, options: RequestInit = {}) => {
    const envelope = JSON.parse(String(options.body)) as ManageCall
    calls.push(envelope)
    const value = typeof routes === 'function' ? routes(envelope) : routes[envelope.path.split('?')[0]]
    if (value instanceof Response) return value
    return new Response(JSON.stringify(value ?? {}), { status: 200, headers: { 'content-type': 'application/json' } })
  }) as unknown as typeof fetch
  return { fetcher, calls }
}

beforeEach(() => {
  localStorage.clear()
  accounts.items = []
  accounts.loaded = false
  accounts.loading = false
  accounts.error = ''
  accounts.message = ''
  accounts.selection.clear()
  accounts.page = 1
  accounts.pageSize = 10
  accounts.statusFilter = ''
  accounts.doing = false
  accounts.quotaTaskId = ''
  accounts.reloginTaskId = ''
  health.data = null
  health.error = ''
  history.items = []
  history.filters = { type: '', status: '', from: '', to: '' }
  history.page = 1
  history.pageSize = 10
  shell.tab = 'overview'
  userKeys.items = []
  userKeys.busy = false
  userKeys.error = ''
  userKeys.plain = ''
  userKeys.name = '本机应用'
  userKeys.custom = ''
})

function makeAccounts(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    ref: `ref-${String(index).padStart(2, '0')}`,
    email: `user-${index}@example.com`,
    status: index % 2 ? '正常' : '限流',
    quota: 10,
  }))
}

describe('accounts selection and pagination', () => {
  it('keeps the selection across pages and filters', async () => {
    const { fetcher } = stubManage((call) => {
      if (call.path === '/api/accounts' && call.method === 'GET') return { items: makeAccounts(25) }
      if (call.path.startsWith('/health')) return {}
      return {}
    })
    // listAccounts uses its own fetcher path, so stub via global fetch.
    const original = globalThis.fetch
    globalThis.fetch = fetcher
    await listAccounts()
    globalThis.fetch = original

    expect(accounts.items).toHaveLength(25)
    selectAccount('ref-01', true)
    selectPage(true)
    expect(accounts.selection.size).toBe(10)
    selectAccount('ref-13', true)
    setAccountStatusFilter('限流')
    expect(filteredAccounts.value).toHaveLength(13)
    expect(visibleAccounts.value).toHaveLength(10)
    accounts.page = 3
    expect(accounts.selection.has('ref-01')).toBe(true)
    expect(accounts.selection.has('ref-13')).toBe(true)
    clearAccountSelection()
    expect(accounts.selection.size).toBe(0)
  })

  it('computes page windows, header checkbox state and ellipsis pages', async () => {
    const original = globalThis.fetch
    globalThis.fetch = stubManage((call) => (call.method === 'GET' && call.path === '/api/accounts' ? { items: makeAccounts(95) } : {})).fetcher
    await listAccounts()
    globalThis.fetch = original

    expect(allPageSelected.value).toBe(false)
    expect(somePageSelected.value).toBe(false)
    selectPage(true)
    expect(allPageSelected.value).toBe(true)
    expect(somePageSelected.value).toBe(true)
    accounts.page = 5
    expect(accountPageNumbers.value).toEqual([1, 4, 5, 6, 10])
    setAccountPageSize(50)
    expect(accounts.pageSize).toBe(50)
    expect(accounts.page).toBe(1)
  })

  it('counts the refresh-all target per tab', () => {
    // The health envelope nests the account summary under `accounts`.
    health.data = { accounts: { total: 1411, active: 20 } }
    accounts.items = makeAccounts(5)
    shell.tab = 'overview'
    expect(refreshAllCount()).toBe(1411)
    shell.tab = 'accounts'
    expect(refreshAllCount()).toBe(5)
  })
})

describe('local user keys mirror', () => {
  it('stores, merges and clears plaintext keys', () => {
    saveLocalUserKey('k1', 'sk-first', 'Cherry Studio')
    expect(getLocalUserKeys().k1.key).toBe('sk-first')

    const merged = mergeUserKeysWithLocal([
      { id: 'k1', name: 'Cherry Studio' },
      { id: 'k2', name: 'Fresh', key: 'sk-second' },
    ])
    expect(merged[0].key).toBe('sk-first')
    expect(merged[1].key).toBe('sk-second')
    expect(getLocalUserKeys().k2.key).toBe('sk-second')

    userKeys.items = merged
    expect(merged.find(item => item.id === 'k1')?.key).toBe('sk-first')
  })
})

interface ManagedReply {
  body?: unknown
  status?: number
}

/** Like stubManage, but lets a route answer with a non-2xx envelope. */
function stubManageReplies(handler: (call: ManageCall) => ManagedReply) {
  const calls: ManageCall[] = []
  const fetcher = (async (_url: string, options: RequestInit = {}) => {
    const envelope = JSON.parse(String(options.body)) as ManageCall
    calls.push(envelope)
    const reply = handler(envelope)
    return new Response(JSON.stringify(reply.body ?? {}), {
      status: reply.status ?? 200,
      headers: { 'content-type': 'application/json' },
    })
  }) as unknown as typeof fetch
  return { fetcher, calls }
}

async function withFetcher<T>(fetcher: typeof fetch, run: () => Promise<T>): Promise<T> {
  const original = globalThis.fetch
  globalThis.fetch = fetcher
  try {
    return await run()
  } finally {
    globalThis.fetch = original
  }
}

describe('user key creation', () => {
  it('numbers the panel default instead of resending a duplicate name', async () => {
    userKeys.items = [{ id: 'k1', name: '本机应用', enabled: true, created_at: '' }]
    const { fetcher, calls } = stubManageReplies(call => ({
      body: {
        id: 'k2',
        key: 'sk-second',
        items: [
          { id: 'k1', name: '本机应用', enabled: true, created_at: '' },
          { id: 'k2', name: (call.body as { name?: string } | undefined)?.name, enabled: true, created_at: '' },
        ],
      },
    }))

    const key = await withFetcher(fetcher, createUserKey)

    expect(key).toBe('sk-second')
    expect(calls[0].body).toEqual({ name: '本机应用 2' })
    expect(userKeys.error).toBe('')
    expect(userKeys.plain).toBe('sk-second')
    expect(userKeys.items.map(item => item.name)).toEqual(['本机应用', '本机应用 2'])
  })

  it('walks to the next free default label when the loaded list was stale', async () => {
    userKeys.items = []
    let attempt = 0
    const { fetcher, calls } = stubManageReplies(call => {
      attempt += 1
      if (attempt === 1) {
        return { status: 400, body: { error: '号池请求失败 HTTP 400：这个名称已经存在，请换一个名称后再试。' } }
      }
      return {
        body: {
          id: 'k9',
          key: 'sk-ninth',
          items: [{ id: 'k9', name: (call.body as { name?: string } | undefined)?.name, enabled: true, created_at: '' }],
        },
      }
    })

    const key = await withFetcher(fetcher, createUserKey)

    expect(key).toBe('sk-ninth')
    expect(calls.map(call => (call.body as { name?: string })?.name)).toEqual(['本机应用', '本机应用 2'])
    expect(userKeys.error).toBe('')
  })

  it('leaves a typed name alone and reports a real duplicate', async () => {
    userKeys.items = [{ id: 'k1', name: 'Cherry Studio', enabled: true, created_at: '' }]
    userKeys.name = 'Cherry Studio'
    const { fetcher, calls } = stubManageReplies(() => ({
      status: 400,
      body: { error: '号池请求失败 HTTP 400：这个名称已经存在，请换一个名称后再试。' },
    }))

    const key = await withFetcher(fetcher, createUserKey)

    expect(key).toBe('')
    expect(calls).toHaveLength(1)
    expect(calls[0].body).toEqual({ name: 'Cherry Studio' })
    expect(userKeys.error).toContain('这个名称已经存在')
    expect(userKeys.busy).toBe(false)
  })

  it('rolls back the created key when the pool rejects the custom key', async () => {
    userKeys.custom = 'sk-duplicate'
    const { fetcher, calls } = stubManageReplies(call => {
      if (call.method === 'POST' && call.path === '/api/auth/users') {
        return { body: { id: 'k7', key: 'sk-random', items: [{ id: 'k7', name: '本机应用', enabled: true, created_at: '' }] } }
      }
      if (call.method === 'POST' && call.path === '/api/auth/users/k7') {
        return { status: 400, body: { error: '号池请求失败 HTTP 400：这个密钥已经存在，请换一个新的密钥。' } }
      }
      if (call.method === 'DELETE' && call.path === '/api/auth/users/k7') return { body: { items: [] } }
      return { status: 500, body: { error: 'unexpected ' + call.path } }
    })

    const key = await withFetcher(fetcher, createUserKey)

    expect(key).toBe('')
    expect(userKeys.error).toContain('这个密钥已经存在')
    expect(calls.map(call => `${call.method} ${call.path}`)).toEqual([
      'POST /api/auth/users',
      'POST /api/auth/users/k7',
      'DELETE /api/auth/users/k7',
    ])
    expect(userKeys.items).toEqual([])
    expect(userKeys.plain).toBe('')
  })
})

describe('history query building', () => {
  it('converts date filters to ISO bounds and pages the request', async () => {
    const { fetcher, calls } = stubManage({ '/local/tasks': { items: [], total: 0, page: 1, pageCount: 1 } })
    history.filters = { type: 'image', status: '', from: '2026-11-01', to: '2026-11-30' }
    history.page = 2
    history.pageSize = 20
    const original = globalThis.fetch
    globalThis.fetch = fetcher
    await loadTaskHistory()
    globalThis.fetch = original

    const query = new URLSearchParams(calls[0].path.split('?')[1])
    expect(calls[0].path.startsWith('/local/tasks?')).toBe(true)
    expect(query.get('type')).toBe('image')
    expect(query.get('from')).toBe(new Date('2026-11-01T00:00:00').toISOString())
    expect(query.get('to')).toBe(new Date('2026-11-30T23:59:59.999').toISOString())
    expect(query.get('page')).toBe('2')
    expect(query.get('pageSize')).toBe('20')
  })
})