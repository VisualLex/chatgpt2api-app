import { computed, reactive } from 'vue'
import { manage } from '@/lib/api'
import { accountStatus, accountToken, shortError } from '@/lib/format'
import { ACCOUNT_STATUS_KINDS, TASK_STATUSES, taskSummary, type StatusKind } from '@/lib/tasks'
import { submitTask } from '@/lib/taskClient'
import type { AccountItem, Task } from '@/lib/types'
import { acc, refreshInBackground, reloadHealth } from './health'
import { shell } from './shell'

export const accounts = reactive({
  items: [] as AccountItem[],
  loaded: false,
  loading: false,
  error: '',
  message: '',
  /** refs selected across pages and filters, like the legacy panel. */
  selection: new Set<string>(),
  page: 1,
  pageSize: 10,
  statusFilter: '',
  doing: false,
  quotaTaskId: '',
  reloginTaskId: '',
})

let listRevision = 0

export const filteredAccounts = computed(() =>
  accounts.statusFilter ? accounts.items.filter(a => accountStatus(a) === accounts.statusFilter) : accounts.items,
)

export const accountPageCount = computed(() => Math.max(1, Math.ceil(filteredAccounts.value.length / accounts.pageSize)))

export const currentAccountPage = computed(() => Math.min(accounts.page, accountPageCount.value))

export const accountPageStart = computed(() => (currentAccountPage.value - 1) * accounts.pageSize)

export const visibleAccounts = computed(() =>
  filteredAccounts.value.slice(accountPageStart.value, accountPageStart.value + accounts.pageSize),
)

export const visibleAccountRefs = computed(() => visibleAccounts.value.map(accountToken).filter(Boolean))

export const selectedAccountRefs = computed(() => [...accounts.selection])

export const somePageSelected = computed(() => visibleAccountRefs.value.some(ref => accounts.selection.has(ref)))

export const allPageSelected = computed(() => visibleAccountRefs.value.length > 0 && visibleAccountRefs.value.every(ref => accounts.selection.has(ref)))

export const accountStatuses = computed(() => {
  const seen = new Set<string>()
  for (const item of accounts.items) {
    const status = String(item?.status ?? '').trim()
    if (status) seen.add(status)
  }
  return [...seen]
})

export function accountKind(a: AccountItem): StatusKind {
  return ACCOUNT_STATUS_KINDS[accountStatus(a)] ?? 'neutral'
}

/** Page numbers for the pagination strip, with gaps collapsed to ellipsis by the view. */
export const accountPageNumbers = computed(() => {
  const count = accountPageCount.value
  const current = currentAccountPage.value
  const pages = new Set<number>([1, count, current - 1, current, current + 1])
  return [...pages].filter(page => page >= 1 && page <= count).sort((a, b) => a - b)
})

export function selectAccount(ref: string, checked: boolean) {
  if (!ref) return
  if (checked) accounts.selection.add(ref)
  else accounts.selection.delete(ref)
}

export function selectPage(checked: boolean) {
  for (const ref of visibleAccountRefs.value) {
    if (checked) accounts.selection.add(ref)
    else accounts.selection.delete(ref)
  }
}

export function clearAccountSelection() {
  accounts.selection.clear()
}

export function changeAccountPage(page: number) {
  accounts.page = Math.min(Math.max(1, page), accountPageCount.value)
}

export function setAccountPageSize(size: number) {
  accounts.pageSize = size
  accounts.page = 1
}

export function setAccountStatusFilter(filter: string) {
  accounts.statusFilter = filter
  accounts.page = 1
}

export async function listAccounts({ silent = false } = {}) {
  const revision = ++listRevision
  if (!silent) {
    accounts.loading = true
    accounts.error = ''
  }
  try {
    const json = await manage<{ items?: AccountItem[] }>('/api/accounts', { timeoutMs: 15_000 })
    if (revision !== listRevision) return
    const items = Array.isArray(json.items) ? json.items : []
    const refs = new Set(items.map(accountToken).filter(Boolean))
    accounts.items = items
    accounts.loading = false
    accounts.loaded = true
    accounts.error = ''
    accounts.message = silent ? accounts.message : '已更新账号列表'
    for (const ref of [...accounts.selection]) if (!refs.has(ref)) accounts.selection.delete(ref)
    const count = accounts.statusFilter ? items.filter(a => accountStatus(a) === accounts.statusFilter).length : items.length
    accounts.page = Math.min(accounts.page, Math.max(1, Math.ceil(count / accounts.pageSize)))
    if (silent) refreshInBackground()
    else reloadHealth()
  } catch (error) {
    if (revision === listRevision) {
      accounts.loading = false
      accounts.error = shortError(error)
    }
  }
}

export async function startQuotaTask(params: Record<string, unknown> = {}) {
  if (accounts.doing) return
  accounts.doing = true
  accounts.error = ''
  accounts.message = '正在提交额度刷新任务…'
  try {
    const task = await submitTask('quota', params)
    accounts.quotaTaskId = task.id
    accounts.message = '额度刷新任务已提交，可在历史任务中查看进度。'
  } catch (error) {
    accounts.error = shortError(error)
    accounts.doing = false
  }
}

/** Confirmations live in the views (AlertDialog); counts come from here. */
export function refreshAllCount(): number {
  return shell.tab === 'overview' ? Number(acc.value.total) || 0 : accounts.items.length
}

export async function refreshAllAccounts() {
  if (accounts.doing || !refreshAllCount()) return
  await startQuotaTask()
}

export async function refreshSelectedAccounts() {
  if (accounts.doing || !selectedAccountRefs.value.length || selectedAccountRefs.value.length > 200) return
  await startQuotaTask({ refs: [...selectedAccountRefs.value] })
}

export async function reloginSelectedAccounts() {
  if (accounts.doing || !selectedAccountRefs.value.length || selectedAccountRefs.value.length > 200) return
  accounts.doing = true
  accounts.error = ''
  accounts.message = '正在提交重新登录任务…'
  try {
    const task = await submitTask('relogin', { refs: [...selectedAccountRefs.value] })
    accounts.reloginTaskId = task.id
    accounts.message = '重新登录任务已提交，可在历史任务中查看进度。'
  } catch (error) {
    accounts.error = shortError(error)
    accounts.doing = false
  }
}

export async function removeAccountRefs(refs: string[], batch = false) {
  if (accounts.doing) return
  listRevision++
  accounts.doing = true
  accounts.error = ''
  accounts.message = batch ? '正在批量删除已选账号…' : '正在删除账号…'
  let removed = 0
  let failure = ''
  try {
    for (let offset = 0; offset < refs.length; offset += 100) {
      const group = refs.slice(offset, offset + 100)
      const result = await manage<{ removed?: number }>('/api/accounts', { method: 'DELETE', body: { tokens: group }, timeoutMs: 30_000 })
      removed += Math.min(group.length, Math.max(0, Number(result?.removed) || 0))
      accounts.message = `正在删除：已确认移除 ${removed}/${refs.length} 个账号…`
    }
  } catch (error) {
    failure = shortError(error)
  }
  try {
    await listAccounts()
    accounts.error = [failure, accounts.error].filter(Boolean).join('；')
    accounts.message =
      `${batch ? '批量删除' : '删除'}${failure ? '未完成' : '完成'}：已确认删除 ${removed} 个账号。` +
      (failure || removed < refs.length ? '请核对列表，仍在号池中的已选账号会保留勾选。' : '')
  } finally {
    accounts.doing = false
  }
}

export async function deleteAccount(item: AccountItem) {
  const token = accountToken(item)
  if (token) await removeAccountRefs([token])
}

export async function refreshAccount(item: AccountItem) {
  const ref = accountToken(item)
  if (ref) await startQuotaTask({ ref })
}

export async function addAccount(token: string) {
  const value = token.trim()
  if (!value) {
    accounts.error = '请填写你有权使用的账号 access_token'
    return
  }
  if (value.length > 12_000) {
    accounts.error = '账号凭据长度不合法'
    return
  }
  accounts.doing = true
  accounts.error = ''
  accounts.message = '正在导入并验证账号…'
  try {
    const result = await manage<{ added?: number }>('/api/accounts', { method: 'POST', body: { tokens: [value] }, timeoutMs: 160_000 })
    accounts.message = `导入完成：新增 ${result?.added ?? '—'} 个；请刷新查看状态。`
    await listAccounts()
  } catch (error) {
    accounts.error = shortError(error)
  } finally {
    accounts.doing = false
  }
}

/** Progress messages written by the task tracker while quota/relogin run. */
export function noteActiveTask(kind: 'quota' | 'relogin', task: Task) {
  if (kind === 'quota') {
    accounts.message = `额度刷新${TASK_STATUSES[task.status] || ''}：${task.progress?.processed || 0}/${task.progress?.total || '?'}…`
  } else {
    accounts.message = `重新登录${TASK_STATUSES[task.status] || ''}：${taskSummary(task)}…`
  }
}