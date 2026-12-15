import { reactive } from 'vue'
import { manage } from '@/lib/api'
import { shortError } from '@/lib/format'
import { requestId } from '@/lib/tasks'
import { clearTaskFileCache, loadTaskFile } from '@/lib/taskClient'
import type { Task } from '@/lib/types'
import { accounts } from './accounts'
import { credentials } from './credentials'
import { image } from './image'
import { shell } from './shell'

export interface HistoryFilters {
  type: string
  status: string
  from: string
  to: string
}

export const history = reactive({
  filters: { type: '', status: '', from: '', to: '' } as HistoryFilters,
  items: [] as Task[],
  total: 0,
  page: 1,
  pageSize: 10,
  pageCount: 1,
  loading: false,
  error: '',
  message: '',
  detailId: '',
  detail: { item: null as Task | null, loading: false, error: '' },
  fileUrls: {} as Record<string, string>,
  fileErrors: {} as Record<string, string>,
  busy: '',
})

let listRevision = 0
let detailRevision = 0

export function resetTaskFilters() {
  history.filters = { type: '', status: '', from: '', to: '' }
  history.page = 1
}

export async function loadTaskHistory({ silent = false } = {}) {
  const revision = ++listRevision
  if (!silent) {
    history.loading = true
    history.error = ''
  }
  const filters = { ...history.filters }
  if (filters.from) filters.from = new Date(filters.from + 'T00:00:00').toISOString()
  if (filters.to) filters.to = new Date(filters.to + 'T23:59:59.999').toISOString()
  const query = new URLSearchParams({ ...filters, page: String(history.page), pageSize: String(history.pageSize) })
  try {
    const response = await manage<{ items?: Task[]; total?: number; page?: number; pageCount?: number }>('/local/tasks?' + query, { timeoutMs: 15_000 })
    if (revision !== listRevision) return
    history.items = Array.isArray(response.items) ? response.items : []
    history.total = Number(response.total) || 0
    history.page = Number(response.page) || history.page
    history.pageCount = Number(response.pageCount) || 1
    history.loading = false
    history.error = ''
  } catch (error) {
    if (revision === listRevision) {
      history.loading = false
      history.error = shortError(error)
    }
  }
}

export function openHistoryDetail(id: string) {
  history.detailId = id
  history.fileUrls = {}
  history.fileErrors = {}
  void loadHistoryDetail(id)
}

export function closeHistoryDetail() {
  detailRevision++
  history.detailId = ''
  history.fileUrls = {}
  history.fileErrors = {}
  clearTaskFileCache()
}

export async function loadHistoryDetail(id: string, { silent = false } = {}) {
  const revision = ++detailRevision
  if (!silent) history.detail = { item: null, loading: true, error: '' }
  try {
    const response = await manage<{ task?: Task }>('/local/tasks/' + encodeURIComponent(id), { timeoutMs: 15_000 })
    if (revision !== detailRevision) return
    const task = response.task ?? null
    history.detail = { item: task, loading: false, error: '' }
    const files = [...((task?.params?.referenceFiles ?? []) as Task[] as unknown as { id: string }[]), ...((task?.result?.files ?? []) as { id: string }[])]
    await Promise.all(files.slice(0, 8).map(async file => {
      try {
        const url = await loadTaskFile(file as never)
        if (revision === detailRevision) history.fileUrls[file.id] = url
      } catch (error) {
        if (revision === detailRevision) history.fileErrors[file.id] = shortError(error)
      }
    }))
  } catch (error) {
    if (revision === detailRevision) history.detail = { item: history.detail.item, loading: false, error: shortError(error) }
  }
}

/** The view confirms first; this performs the retry like the legacy handler. */
export async function retryHistoryTask(task: Task) {
  const accountTask = ['quota', 'relogin'].includes(task.type)
  if (history.busy || (accountTask && accounts.doing)) return
  history.busy = task.id
  if (accountTask) accounts.doing = true
  try {
    const response = await manage<{ task?: Task }>('/local/tasks/' + encodeURIComponent(task.id) + '/retry', { method: 'POST', body: { requestId: requestId() }, timeoutMs: 45_000 })
    const next = response.task
    if (!next) throw new Error('重试未返回任务编号')
    if (['image', 'gif'].includes(next.type)) image.result = { loading: true, taskId: next.id, status: next.status, url: '', error: '', format: next.type === 'gif' ? 'gif' : 'png' }
    else if (next.type === 'authorize') {
      credentials.taskId = next.id
      credentials.busy = true
    } else if (next.type === 'quota') {
      accounts.quotaTaskId = next.id
      accounts.doing = true
    } else if (next.type === 'relogin') {
      accounts.reloginTaskId = next.id
      accounts.doing = true
    }
    await loadTaskHistory()
    openHistoryDetail(next.id)
  } catch (error) {
    const error$ = shortError(error)
    history.error = error$
    history.detail = { ...history.detail, error: error$ }
  } finally {
    history.busy = ''
    if (accountTask) accounts.doing = !!accounts.quotaTaskId || !!accounts.reloginTaskId
  }
}

export async function deleteHistoryTask(task: Task) {
  history.busy = task.id
  try {
    await manage('/local/tasks/' + encodeURIComponent(task.id), { method: 'DELETE' })
    if (history.detailId === task.id) closeHistoryDetail()
    await loadTaskHistory()
  } catch (error) {
    const error$ = shortError(error)
    history.error = error$
    if (history.detailId === task.id) history.detail = { ...history.detail, error: error$ }
  } finally {
    history.busy = ''
  }
}

/** 沿用参数：re-hydrate reference files into the image view and switch tabs. */
export async function reuseImageTask(task: Task) {
  history.busy = task.id
  try {
    const params = (task.params ?? {}) as Record<string, any>
    const files = await Promise.all(((params.referenceFiles ?? []) as { id: string }[]).map(async file => {
      const result = await manage<{ mimeType?: string; b64_json?: string }>('/local/task-files/' + encodeURIComponent(file.id), { timeoutMs: 30_000 })
      const bytes = Uint8Array.from(atob(result.b64_json ?? ''), character => character.charCodeAt(0))
      return new File([bytes], 'reference-' + file.id, { type: result.mimeType || 'image/png' })
    }))
    const missing = Number(params.referenceCount || 0) > files.length
    if (typeof params.prompt === 'string') image.prompt = params.prompt
    if (typeof params.model === 'string') image.model = params.model
    image.files = files.slice(0, 5)
    image.missingReferenceFiles = missing
    closeHistoryDetail()
    shell.tab = 'image'
  } finally {
    history.busy = ''
  }
}