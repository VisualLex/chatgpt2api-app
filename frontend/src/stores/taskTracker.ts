import { watch } from 'vue'
import { manage } from '@/lib/api'
import { shortError } from '@/lib/format'
import { TASK_STATUSES, imageFailureText, taskFinished, taskSummary } from '@/lib/tasks'
import { loadTaskFile } from '@/lib/taskClient'
import type { Task } from '@/lib/types'
import { listAccounts, accounts, noteActiveTask } from './accounts'
import { listCredentials, credentials } from './credentials'
import { image } from './image'
import { reloadHealth } from './health'

export type TrackedKind = 'image' | 'authorize' | 'quota' | 'relogin'

let timer: ReturnType<typeof setTimeout> | undefined
let live = false
let stopTrackedWatch: (() => void) | undefined

function trackedIds(): Array<[TrackedKind, string]> {
  const tracked: Array<[TrackedKind, string]> = []
  if (image.result.loading && image.result.taskId) tracked.push(['image', image.result.taskId])
  if (credentials.taskId) tracked.push(['authorize', credentials.taskId])
  if (accounts.quotaTaskId) tracked.push(['quota', accounts.quotaTaskId])
  if (accounts.reloginTaskId) tracked.push(['relogin', accounts.reloginTaskId])
  return tracked
}

const trackedKey = () => trackedIds().map(([kind, id]) => kind + ':' + id).join('|')

export async function applyActiveTask(task: Task, kind: TrackedKind, isLive: () => boolean = () => true) {
  if (!task?.id) return
  const ended = taskFinished(task)
  if (kind === 'image') {
    if (image.result.taskId !== task.id) return
    if (!ended) {
      image.result = { ...image.result, status: task.status, error: '' }
      return
    }
    const file = task.result?.files?.[0] || task.files?.find(f => f.role === 'result')
    let url = ''
    let error = task.error || ''
    if (file) {
      try {
        url = await loadTaskFile(file)
      } catch (e) {
        error = shortError(e)
      }
    }
    if (!isLive() || image.result.taskId !== task.id) return
    image.result = {
      loading: false,
      taskId: task.id,
      status: task.status,
      url,
      error: url ? '' : imageFailureText(error || '任务没有可用的结果文件'),
      format: file?.mimeType === 'image/jpeg' ? 'jpg' : file?.mimeType?.split('/')[1] || (task.type === 'gif' ? 'gif' : 'png'),
    }
    reloadHealth()
  } else if (kind === 'authorize') {
    if (credentials.taskId !== task.id || !ended) return
    credentials.taskId = ''
    credentials.feedback = (task.result as Record<string, any>) || null
    await Promise.all([listCredentials(), listAccounts()])
    credentials.error = [task.error, credentials.error].filter(Boolean).join('；')
    credentials.busy = false
  } else if (kind === 'quota') {
    if (accounts.quotaTaskId !== task.id) return
    if (!ended) {
      noteActiveTask('quota', task)
      return
    }
    accounts.quotaTaskId = ''
    await listAccounts()
    accounts.doing = !!accounts.reloginTaskId
    accounts.error = [task.error, accounts.error].filter(Boolean).join('；')
    accounts.message = `额度刷新${TASK_STATUSES[task.status] || '已结束'}：处理 ${task.result?.processed ?? 0}/${task.result?.total ?? '—'}，查询异常 ${task.result?.errorCount ?? 0}。`
  } else if (kind === 'relogin') {
    if (accounts.reloginTaskId !== task.id) return
    if (!ended) {
      noteActiveTask('relogin', task)
      return
    }
    accounts.reloginTaskId = ''
    await listAccounts()
    accounts.doing = !!accounts.quotaTaskId
    const errors = ((task.result?.errors ?? []) as Array<{ error?: string }>).slice(0, 3).map(item => item.error).filter(Boolean)
    accounts.error = [task.error, ...errors, accounts.error].filter(Boolean).join('；')
    accounts.message = `重新登录${TASK_STATUSES[task.status] || '已结束'}：${taskSummary(task)}。凭证更新后，相应账号的勾选会自动取消，请核对最新状态。`
  }
}

export async function restoreActiveTasks() {
  try {
    const responses = await Promise.all(
      ['queued', 'running'].map(status => manage<{ items?: Task[] }>('/local/tasks?status=' + status + '&pageSize=100', { timeoutMs: 15_000 })),
    )
    const items = responses.flatMap(response => response.items || []).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    const imageTask = items.find(task => ['image', 'gif'].includes(task.type))
    if (imageTask && !image.result.taskId && !image.result.loading) {
      image.result = { loading: true, taskId: imageTask.id, status: imageTask.status, url: '', error: '', format: imageTask.type === 'gif' ? 'gif' : 'png' }
    }
    const authorization = items.find(task => task.type === 'authorize')
    if (authorization && !credentials.taskId) {
      credentials.taskId = authorization.id
      credentials.busy = true
    }
    const quota = items.find(task => task.type === 'quota')
    if (quota && !accounts.quotaTaskId) {
      accounts.quotaTaskId = quota.id
      accounts.doing = true
    }
    const relogin = items.find(task => task.type === 'relogin')
    if (relogin && !accounts.reloginTaskId) {
      accounts.reloginTaskId = relogin.id
      accounts.doing = true
    }
  } catch {
    /* Existing history remains queryable after the service reconnects. */
  }
}

export async function restoreLastImageTask() {
  if (image.result.taskId || image.result.loading) return
  try {
    const responses = await Promise.all(['image', 'gif'].map(type => manage<{ items?: Task[] }>('/local/tasks?type=' + type + '&pageSize=1', { timeoutMs: 15_000 })))
    const latest = responses.flatMap(response => response.items || []).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0]
    if (!latest || image.result.taskId || image.result.loading) return
    const response = await manage<{ task?: Task }>('/local/tasks/' + encodeURIComponent(latest.id))
    if (image.result.taskId || image.result.loading) return
    image.result = { loading: true, taskId: latest.id, status: latest.status, url: '', error: '', format: latest.type === 'gif' ? 'gif' : 'png' }
    await applyActiveTask(response.task as Task, 'image')
  } catch {
    /* A new image can still be submitted when no previous result is available. */
  }
}

function runTrackedLoop() {
  clearTimeout(timer)
  const generation = ++loopGeneration
  const poll = async () => {
    if (!live || generation !== loopGeneration) return
    const ids = trackedIds()
    await Promise.all(ids.map(async ([kind, id]) => {
      try {
        const response = await manage<{ task?: Task }>('/local/tasks/' + encodeURIComponent(id), { timeoutMs: 15_000 })
        if (live && generation === loopGeneration) await applyActiveTask(response.task as Task, kind, () => live && generation === loopGeneration)
      } catch (error) {
        if (!live || generation !== loopGeneration) return
        const message = '读取任务状态失败：' + shortError(error) + '。可在历史任务中重新查询。'
        if (kind === 'image') image.result = { ...image.result, error: message }
        else if (kind === 'authorize') credentials.error = message
        else accounts.error = message
      }
    }))
    if (live && generation === loopGeneration) timer = setTimeout(poll, 2000)
  }
  void poll()
}

let loopGeneration = 0

export function stopTaskTracking() {
  live = false
  loopGeneration++
  clearTimeout(timer)
  stopTrackedWatch?.()
}

export function startTaskTracking() {
  live = true
  void restoreActiveTasks()
  stopTrackedWatch = watch(trackedKey, () => {
    if (trackedIds().length) runTrackedLoop()
    else clearTimeout(timer)
  }, { immediate: true })
  return stopTaskTracking
}