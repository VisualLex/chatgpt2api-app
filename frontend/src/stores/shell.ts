import { reactive, watch } from 'vue'
import { ApiError, sessionApi } from '@/lib/api'
import { takeLoginToken } from '@/lib/session'
import { applyTheme, readTheme, storeTheme, type Theme } from '@/lib/theme'
import type { RuntimeStatus, TabId } from '@/lib/types'

export interface ShellState {
  authenticated: boolean | null
  busy: boolean
  message: string
  runtime: RuntimeStatus | null
  runtimeError: string
  retrying: boolean
  tab: TabId
  theme: Theme
}

export const shell = reactive<ShellState>({
  authenticated: null,
  busy: false,
  message: '',
  runtime: null,
  runtimeError: '',
  retrying: false,
  tab: 'overview',
  theme: readTheme(),
})

/** Per-tab scroll offsets, kept for the whole client session like the legacy panelStore. */
export const tabScroll = new Map<TabId, number>()

const guard = { live: false, revision: 0 }
let runtimeTimer: ReturnType<typeof setTimeout> | undefined
let stopAuthWatch: (() => void) | undefined

export async function authenticateSession(value: string) {
  // Any session call marks the shell live; startShell() does the same on mount
  // and unmount disarms the guard so late responses are dropped.
  guard.live = true
  const revision = ++guard.revision
  const current = () => guard.live && revision === guard.revision
  shell.busy = true
  shell.message = ''
  try {
    const result = value
      ? await sessionApi<{ authenticated?: boolean }>('/api/session', { method: 'POST', body: { token: value } })
      : await sessionApi<{ authenticated?: boolean }>('/api/session')
    if (current()) shell.authenticated = result.authenticated === true
  } catch (error) {
    if (current()) {
      shell.authenticated = false
      shell.runtime = null
      shell.message = (error as Error).message
    }
  } finally {
    if (current()) shell.busy = false
  }
}

function startRuntimePolling() {
  const poll = async () => {
    const revision = guard.revision
    try {
      const status = await sessionApi<RuntimeStatus>('/api/runtime')
      if (guard.live && revision === guard.revision) {
        shell.runtime = status
        shell.runtimeError = ''
      }
    } catch (error) {
      if (!guard.live || revision !== guard.revision) return
      if ((error as ApiError).status === 401) {
        shell.authenticated = false
        shell.runtime = null
      } else {
        shell.runtimeError = (error as Error).message
      }
    } finally {
      if (guard.live) runtimeTimer = setTimeout(poll, 2000)
    }
  }
  void poll()
}

function stopRuntimePolling() {
  clearTimeout(runtimeTimer)
}

export async function logout() {
  shell.busy = true
  try {
    await sessionApi('/api/logout', { method: 'POST', body: {} })
    // Clear the in-memory drafts and keys on logout, like the legacy shell.
    window.location.reload()
  } catch (error) {
    shell.runtimeError = (error as Error).message
    shell.busy = false
  }
}

export async function retryRuntime() {
  shell.retrying = true
  shell.runtimeError = ''
  try {
    await sessionApi('/api/runtime/retry', { method: 'POST', body: {} })
    shell.runtime = await sessionApi<RuntimeStatus>('/api/runtime')
  } catch (error) {
    shell.runtimeError = (error as Error).message
  } finally {
    shell.retrying = false
  }
}

export function toggleTheme() {
  const next: Theme = shell.theme === 'dark' ? 'light' : 'dark'
  shell.theme = next
  applyTheme(next)
  storeTheme(next)
}

export function startShell() {
  guard.live = true
  const onHashChange = () => {
    const value = takeLoginToken(window.location, window.history)
    if (value) void authenticateSession(value)
  }
  window.addEventListener('hashchange', onHashChange)
  void authenticateSession(takeLoginToken(window.location, window.history))
  stopAuthWatch = watch(
    () => shell.authenticated,
    authenticated => {
      if (authenticated) startRuntimePolling()
      else stopRuntimePolling()
    },
    { immediate: true },
  )
  return () => {
    guard.live = false
    guard.revision += 1
    window.removeEventListener('hashchange', onHashChange)
    stopAuthWatch?.()
    stopRuntimePolling()
  }
}