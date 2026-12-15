import { reactive } from 'vue'
import { ApiError, manage } from '@/lib/api'
import { shortError } from '@/lib/format'
import { mergeUserKeysWithLocal, removeLocalUserKey, saveLocalUserKey } from '@/lib/localKeys'
import type { UserKeyItem } from '@/lib/types'

/** Panel label used when the name field is empty or left at its default. */
export const DEFAULT_KEY_NAME = '本机应用'

export const userKeys = reactive({
  items: [] as UserKeyItem[],
  loaded: false,
  busy: false,
  error: '',
  /** Plaintext of the key just created/reset, shown until dismissed. */
  plain: '',
  revealed: {} as Record<string, boolean>,
  name: DEFAULT_KEY_NAME,
  custom: '',
})

interface ManagedKeyResponse {
  id?: string
  key?: string
  item?: UserKeyItem
  items?: UserKeyItem[]
}

function generateRandomApiKey(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  let s = ''
  if (globalThis.crypto?.getRandomValues) {
    const b = new Uint8Array(28)
    globalThis.crypto.getRandomValues(b)
    for (let i = 0; i < 28; i++) s += chars[b[i] % chars.length]
  } else {
    for (let i = 0; i < 28; i++) s += chars[Math.floor(Math.random() * chars.length)]
  }
  return 'sk-' + s
}

/**
 * The pool requires a unique name per key, so the panel's default label is a
 * template: an existing "本机应用" becomes "本机应用 2", then 3, and so on.
 */
export function uniqueKeyName(base: string, taken: Iterable<unknown>): string {
  const used = new Set(
    Array.from(taken)
      .map(value => String(value ?? '').trim())
      .filter(Boolean),
  )
  if (!used.has(base)) return base
  let index = 2
  while (used.has(`${base} ${index}`)) index += 1
  return `${base} ${index}`
}

/** The pool explains a duplicate name with a 400; retrying needs that signal. */
function isKeyNameConflict(error: unknown): boolean {
  return error instanceof ApiError && error.status === 400 && /名称/.test(error.message)
}

function keyNameOf(items: unknown): string[] {
  return Array.isArray(items) ? items.map(item => String((item as UserKeyItem)?.name ?? '')) : []
}

export async function loadUserKeys({ silent = false } = {}) {
  if (!silent) userKeys.busy = true
  userKeys.error = ''
  try {
    const json = await manage<{ items?: UserKeyItem[] }>('/api/auth/users', { timeoutMs: 15_000 })
    userKeys.items = mergeUserKeysWithLocal(json?.items)
    userKeys.loaded = true
  } catch (error) {
    userKeys.error = shortError(error)
  } finally {
    if (!silent) userKeys.busy = false
  }
}

/** A rejected custom key must not leave a half-configured random key behind. */
async function discardUserKey(id: string) {
  try {
    const json = await manage<{ items?: UserKeyItem[] }>('/api/auth/users/' + encodeURIComponent(id), { method: 'DELETE', timeoutMs: 15_000 })
    removeLocalUserKey(id)
    userKeys.items = mergeUserKeysWithLocal(json?.items)
  } catch {
    await loadUserKeys({ silent: true })
  }
}

export async function createUserKey() {
  const typed = userKeys.name.trim()
  // Only the panel's own label is numbered; a name the user typed is sent as-is
  // so a real duplicate surfaces instead of being silently renamed.
  const autoName = !typed || typed === DEFAULT_KEY_NAME
  const taken = keyNameOf(userKeys.items)
  let name = autoName ? uniqueKeyName(DEFAULT_KEY_NAME, taken) : typed
  const customKey = userKeys.custom.trim()
  userKeys.busy = true
  userKeys.error = ''
  userKeys.plain = ''
  try {
    let json: ManagedKeyResponse
    try {
      json = await manage<ManagedKeyResponse>('/api/auth/users', { method: 'POST', body: { name }, timeoutMs: 15_000 })
    } catch (error) {
      // The name list can be stale (another window, or the first list request
      // failed): walk to the next free default label once instead of failing.
      if (!autoName || !isKeyNameConflict(error)) throw error
      name = uniqueKeyName(DEFAULT_KEY_NAME, [...taken, name])
      json = await manage<ManagedKeyResponse>('/api/auth/users', { method: 'POST', body: { name }, timeoutMs: 15_000 })
    }
    const rawItems = Array.isArray(json.items) ? json.items : []
    const newId = String(json.id || json.item?.id || rawItems.find(x => x.name === name)?.id || '')
    let finalKey = String(json.key || '')
    if (customKey && newId) {
      try {
        const upd = await manage<{ items?: UserKeyItem[] }>('/api/auth/users/' + encodeURIComponent(newId), { method: 'POST', body: { key: customKey }, timeoutMs: 15_000 })
        finalKey = customKey
        saveLocalUserKey(newId, finalKey, name)
        userKeys.items = mergeUserKeysWithLocal(upd?.items)
      } catch (error) {
        await discardUserKey(newId)
        throw error
      }
    } else {
      if (newId && finalKey) saveLocalUserKey(newId, finalKey, name)
      userKeys.items = mergeUserKeysWithLocal(rawItems)
    }
    userKeys.plain = finalKey
    userKeys.custom = ''
    return finalKey
  } catch (error) {
    userKeys.error = shortError(error)
    return ''
  } finally {
    userKeys.busy = false
  }
}

export async function resetUserKey(id: string | number, customKey: string | null = null) {
  let nextKey = customKey ? String(customKey).trim() : ''
  if (!nextKey) nextKey = generateRandomApiKey()
  userKeys.busy = true
  userKeys.error = ''
  try {
    const json = await manage<{ items?: UserKeyItem[] }>('/api/auth/users/' + encodeURIComponent(String(id)), { method: 'POST', body: { key: nextKey }, timeoutMs: 15_000 })
    saveLocalUserKey(id, nextKey, userKeys.items.find(x => String(x.id) === String(id))?.name ?? '')
    userKeys.plain = nextKey
    userKeys.items = mergeUserKeysWithLocal(json?.items)
    return nextKey
  } catch (error) {
    userKeys.error = shortError(error)
    return ''
  } finally {
    userKeys.busy = false
  }
}

/** Confirm lives in the view (AlertDialog). */
export async function revokeUserKey(id: string | number) {
  userKeys.busy = true
  userKeys.error = ''
  try {
    const json = await manage<{ items?: UserKeyItem[] }>('/api/auth/users/' + encodeURIComponent(String(id)), { method: 'DELETE', timeoutMs: 15_000 })
    removeLocalUserKey(id)
    userKeys.items = mergeUserKeysWithLocal(json?.items)
    if (userKeys.plain && !userKeys.items.some(x => x.key === userKeys.plain)) userKeys.plain = ''
  } catch (error) {
    userKeys.error = shortError(error)
  } finally {
    userKeys.busy = false
  }
}

export function toggleReveal(id: string) {
  userKeys.revealed[id] = !userKeys.revealed[id]
}
