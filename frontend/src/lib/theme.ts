export type Theme = 'light' | 'dark'

export const THEME_KEY = 'chatgpt2api.theme'

export function readTheme(): Theme {
  try {
    const saved = globalThis.localStorage?.getItem(THEME_KEY)
    if (saved === 'light' || saved === 'dark') return saved
  } catch { /* storage unavailable */ }
  return 'dark'
}

export function applyTheme(theme: Theme) {
  if (typeof document !== 'undefined') document.documentElement?.classList.toggle('dark', theme === 'dark')
}

/** Runs before mount: CSP forbids inline scripts, so the entry module bootstraps. */
export function bootstrapTheme(): Theme {
  const theme = readTheme()
  applyTheme(theme)
  return theme
}

export function storeTheme(theme: Theme) {
  try {
    globalThis.localStorage?.setItem(THEME_KEY, theme)
  } catch { /* storage unavailable */ }
}