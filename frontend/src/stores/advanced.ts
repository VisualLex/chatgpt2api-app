import { reactive } from 'vue'
import { manage } from '@/lib/api'
import { shortError } from '@/lib/format'
import { listAccounts } from './accounts'

export interface CpaFile { id?: string; name?: string; filename?: string }

export const advanced = reactive({
  busy: false,
  error: '',
  message: '',
  poolsLoaded: false,
  json: '',
  cpaDraft: { name: '', base_url: '', secret_key: '' },
  cpaPools: [] as Record<string, any>[],
  cpaPool: '',
  cpaFiles: [] as CpaFile[],
  cpaSelection: [] as string[],
  subDraft: { name: '', base_url: '', api_key: '' },
  subServers: [] as Record<string, any>[],
  subServer: '',
  subAccounts: [] as Record<string, any>[],
  subSelection: [] as string[],
})

export async function importAccountsJson() {
  let body: Record<string, unknown>
  try {
    const x = JSON.parse(advanced.json)
    const items = Array.isArray(x)
      ? x
      : Array.isArray(x?.accounts)
        ? x.accounts
        : Array.isArray(x?.items)
          ? x.items
          : x && typeof x === 'object'
            ? [x]
            : []
    if (!items.length || items.length > 100 || items.some((item: unknown) => !item || typeof item !== 'object' || !String((item as Record<string, unknown>).access_token || (item as Record<string, unknown>).accessToken || '').trim())) {
      throw new Error('JSON 应包含 1~100 条带 access_token 的账号对象')
    }
    body = { accounts: items }
  } catch (error) {
    advanced.error = '导入 JSON 无效：' + (error as Error).message
    return
  }
  advanced.busy = true
  advanced.error = ''
  advanced.message = ''
  try {
    const r = await manage<{ added?: number; skipped?: number }>('/api/accounts', { method: 'POST', body, timeoutMs: 150_000 })
    advanced.json = ''
    advanced.message = `导入成功，新增 ${r?.added ?? '—'} 个，跳过 ${r?.skipped ?? '—'} 个。`
    await listAccounts()
  } catch (error) {
    advanced.error = shortError(error)
  } finally {
    advanced.busy = false
  }
}

export async function refreshPools({ silent = false } = {}) {
  if (!silent) advanced.busy = true
  advanced.error = ''
  try {
    const [a, b] = await Promise.all([
      manage<{ pools?: Record<string, any>[] }>('/api/cpa/pools'),
      manage<{ servers?: Record<string, any>[] }>('/api/sub2api/servers'),
    ])
    advanced.cpaPools = Array.isArray(a?.pools) ? a.pools : []
    advanced.subServers = Array.isArray(b?.servers) ? b.servers : []
    advanced.poolsLoaded = true
  } catch (error) {
    advanced.error = shortError(error)
  } finally {
    if (!silent) advanced.busy = false
  }
}

export async function createCpaPool() {
  if (!advanced.cpaDraft.base_url || !advanced.cpaDraft.secret_key) {
    advanced.error = '请输入 CPA 服务器地址和密钥'
    return
  }
  advanced.busy = true
  advanced.error = ''
  try {
    const r = await manage<{ pools?: Record<string, any>[] }>('/api/cpa/pools', { method: 'POST', body: { ...advanced.cpaDraft } })
    advanced.cpaPools = Array.isArray(r?.pools) ? r.pools : []
    advanced.cpaDraft = { name: '', base_url: '', secret_key: '' }
    advanced.message = 'CPA 连接已保存，请选择连接加载文件。'
  } catch (error) {
    advanced.error = shortError(error)
  } finally {
    advanced.busy = false
  }
}

export async function loadCpaFiles() {
  if (!advanced.cpaPool) return
  advanced.busy = true
  advanced.error = ''
  advanced.cpaFiles = []
  advanced.cpaSelection = []
  try {
    const r = await manage<{ files?: CpaFile[] }>('/api/cpa/pools/' + encodeURIComponent(advanced.cpaPool) + '/files', { timeoutMs: 30_000 })
    advanced.cpaFiles = Array.isArray(r?.files) ? r.files : []
  } catch (error) {
    advanced.error = shortError(error)
  } finally {
    advanced.busy = false
  }
}

export async function importCpaFiles() {
  if (!advanced.cpaPool || !advanced.cpaSelection.length) return
  advanced.busy = true
  advanced.error = ''
  try {
    await manage('/api/cpa/pools/' + encodeURIComponent(advanced.cpaPool) + '/import', { method: 'POST', body: { names: advanced.cpaSelection }, timeoutMs: 30_000 })
    advanced.message = 'CPA 导入任务已提交；请在号池页刷新账号列表。'
    advanced.cpaSelection = []
  } catch (error) {
    advanced.error = shortError(error)
  } finally {
    advanced.busy = false
  }
}

export async function createSubServer() {
  if (!advanced.subDraft.base_url || !advanced.subDraft.api_key) {
    advanced.error = '请输入 sub2api 地址和 API Key'
    return
  }
  advanced.busy = true
  advanced.error = ''
  try {
    const r = await manage<{ servers?: Record<string, any>[] }>('/api/sub2api/servers', { method: 'POST', body: { ...advanced.subDraft } })
    advanced.subServers = Array.isArray(r?.servers) ? r.servers : []
    advanced.subDraft = { name: '', base_url: '', api_key: '' }
    advanced.message = 'sub2api 服务器连接已保存。'
  } catch (error) {
    advanced.error = shortError(error)
  } finally {
    advanced.busy = false
  }
}

export async function loadSubAccounts() {
  if (!advanced.subServer) return
  advanced.busy = true
  advanced.error = ''
  advanced.subAccounts = []
  advanced.subSelection = []
  try {
    const r = await manage<{ accounts?: Record<string, any>[] }>('/api/sub2api/servers/' + encodeURIComponent(advanced.subServer) + '/accounts', { timeoutMs: 30_000 })
    advanced.subAccounts = Array.isArray(r?.accounts) ? r.accounts : []
  } catch (error) {
    advanced.error = shortError(error)
  } finally {
    advanced.busy = false
  }
}

export async function importSubAccounts() {
  if (!advanced.subServer || !advanced.subSelection.length) return
  advanced.busy = true
  advanced.error = ''
  try {
    await manage('/api/sub2api/servers/' + encodeURIComponent(advanced.subServer) + '/import', { method: 'POST', body: { account_ids: advanced.subSelection }, timeoutMs: 30_000 })
    advanced.message = 'sub2api 导入任务已提交；请在号池页刷新账号列表。'
    advanced.subSelection = []
  } catch (error) {
    advanced.error = shortError(error)
  } finally {
    advanced.busy = false
  }
}