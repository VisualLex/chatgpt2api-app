export function number(v: unknown): string {
  const n = Number(v)
  return Number.isFinite(n) ? n.toLocaleString('zh-CN') : '—'
}

export function maskToken(v: unknown): string {
  if (typeof v !== 'string' || !v) return '—'
  return v.slice(0, 5) + '••••' + v.slice(-4)
}

export function accountToken(a: Record<string, unknown> | null | undefined): string {
  return String(a?.ref ?? '')
}

export function accountStatus(a: Record<string, unknown> | null | undefined): string {
  return String(a?.status ?? '—').trim().toLowerCase() || '—'
}

export function shortError(e: unknown): string {
  return String((e as Error)?.message ?? e ?? '请求失败').slice(0, 260)
}

export function formatKeyDate(str: unknown): string {
  if (!str) return '—'
  try {
    const d = new Date(String(str))
    if (Number.isNaN(d.getTime())) return String(str).slice(0, 19).replace('T', ' ')
    const p = (n: number) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
  } catch {
    return String(str).slice(0, 19)
  }
}

/** Only bare http(s) origins survive: copyable Base URLs, no userinfo or paths. */
export function urlClean(value: unknown): string | null {
  try {
    const u = new URL(String(value).trim())
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || u.pathname !== '/' || u.search || u.hash) return null
    return u.origin
  } catch {
    return null
  }
}