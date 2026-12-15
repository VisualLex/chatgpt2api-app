import { computed, reactive } from 'vue'
import { manage } from '@/lib/api'
import { shortError } from '@/lib/format'
import type { HealthData } from '@/lib/types'

export const health = reactive({
  loading: true,
  data: null as HealthData | null,
  error: '',
  updatedAt: 0,
  baseUrl: 'http://127.0.0.1:38650',
})

/**
 * Account summary lives nested under `accounts` in the health envelope
 * (`{status, healthy, version, accounts, baseUrl}`), like the legacy panel's
 * `data?.accounts || {}`. Reading the envelope itself makes every stat
 * undefined, which fakes the first-use state and blanks the overview cards.
 */
export const acc = computed<Record<string, any>>(() => (health.data?.accounts ?? {}) as Record<string, any>)

export const attentionCount = computed(
  () => (Number(acc.value.limited) || 0) + (Number(acc.value.abnormal) || 0) + (Number(acc.value.disabled) || 0),
)

let timer: ReturnType<typeof setTimeout> | undefined
let live = false

export async function loadHealth() {
  try {
    const result = await manage<HealthData>('/health?format=json', { timeoutMs: 9000 })
    health.loading = false
    health.data = result
    health.error = ''
    health.updatedAt = Date.now()
    health.baseUrl = String(result?.baseUrl || health.baseUrl)
  } catch (error) {
    health.loading = false
    health.error = shortError(error)
  }
}

/** Reload that keeps the previous snapshot visible (overview revalidation). */
export function refreshInBackground() {
  void loadHealth()
}

export function reloadHealth() {
  health.loading = true
  void loadHealth().then(schedulePolling)
}

function schedulePolling() {
  clearTimeout(timer)
  if (!live) return
  timer = setTimeout(poll, 15_000)
}

async function poll() {
  await loadHealth()
  schedulePolling()
}

export function startHealthPolling() {
  live = true
  void loadHealth().then(schedulePolling)
}

export function stopHealthPolling() {
  live = false
  clearTimeout(timer)
}