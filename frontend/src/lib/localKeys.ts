import type { UserKeyItem } from './types'

/**
 * Plaintext API keys never come back from the backend (only hashes do), so the
 * legacy client mirrored them in localStorage under this key. Preserved verbatim.
 */
export const LOCAL_USER_KEYS_KEY = 'c2a_saved_user_keys_v1'

interface LocalKeyEntry { key: string; name: string; time: number }

export function getLocalUserKeys(): Record<string, LocalKeyEntry> {
  try {
    const raw = globalThis.localStorage?.getItem(LOCAL_USER_KEYS_KEY)
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

export function saveLocalUserKey(id: unknown, key: string, name: string) {
  if (!id || !key) return
  try {
    const cur = getLocalUserKeys()
    cur[String(id)] = { key: String(key), name: String(name || ''), time: Date.now() }
    globalThis.localStorage?.setItem(LOCAL_USER_KEYS_KEY, JSON.stringify(cur))
  } catch { /* storage unavailable */ }
}

export function removeLocalUserKey(id: unknown) {
  if (!id) return
  try {
    const cur = getLocalUserKeys()
    delete cur[String(id)]
    globalThis.localStorage?.setItem(LOCAL_USER_KEYS_KEY, JSON.stringify(cur))
  } catch { /* storage unavailable */ }
}

export function mergeUserKeysWithLocal(items: unknown): UserKeyItem[] {
  const local = getLocalUserKeys()
  const list = Array.isArray(items) ? items : []
  return list.map(item => {
    const typed = item as UserKeyItem
    const id = String(typed.id ?? '')
    const k = String(typed.key ?? local[id]?.key ?? '')
    if (typed.key && !local[id]?.key) saveLocalUserKey(id, typed.key, String(typed.name ?? ''))
    return { ...typed, key: k }
  })
}