import { reactive, watch } from 'vue'
import { manage } from '@/lib/api'
import { shortError } from '@/lib/format'
import type { Task } from '@/lib/types'
import { shell } from './shell'

export const overview = reactive({
  items: [] as Task[],
  loaded: false,
  loading: true,
  error: '',
  activeCount: null as number | null,
  countError: '',
})

let timer: ReturnType<typeof setTimeout> | undefined
let live = false
/** Bumped on every start/stop/tab change: a poll that was already in flight
 *  when polling restarts belongs to an older generation and must not resume
 *  the chain or overwrite the shared timer. */
let generation = 0
let stopWatch: (() => void) | undefined

async function poll() {
  const gen = generation
  const [recent, queued, running] = await Promise.allSettled([
    manage<{ items?: Task[]; total?: number }>('/local/tasks?pageSize=5', { timeoutMs: 15_000 }),
    manage<{ total?: number }>('/local/tasks?status=queued&pageSize=1', { timeoutMs: 15_000 }),
    manage<{ total?: number }>('/local/tasks?status=running&pageSize=1', { timeoutMs: 15_000 }),
  ])
  if (!live || gen !== generation) return
  overview.loading = false
  if (recent.status === 'fulfilled') {
    overview.items = Array.isArray(recent.value.items) ? recent.value.items.slice(0, 5) : []
    overview.loaded = true
    overview.error = ''
  } else {
    overview.error = shortError(recent.reason)
  }
  if (queued.status === 'fulfilled' && running.status === 'fulfilled') {
    overview.activeCount = (Number(queued.value.total) || 0) + (Number(running.value.total) || 0)
    overview.countError = ''
  } else {
    const failure =
      queued.status === 'rejected'
        ? queued.reason
        : running.status === 'rejected'
          ? running.reason
          : new Error('unexpected polling state')
    overview.activeCount = null
    overview.countError = shortError(failure)
  }
  if (live && gen === generation) timer = setTimeout(poll, 5000)
}

/** Retry button on the overview error state. */
export function refreshOverviewNow() {
  if (live) clearTimeout(timer)
  void poll()
}

export function startOverviewPolling() {
  generation++
  live = true
  void poll()
  stopWatch = watch(
    () => shell.tab,
    tab => {
      if (tab !== 'overview') {
        generation++
        live = false
        clearTimeout(timer)
      } else {
        generation++
        live = true
        void poll()
      }
    },
  )
}

export function stopOverviewPolling() {
  generation++
  live = false
  clearTimeout(timer)
  stopWatch?.()
}