import { ref } from 'vue'

/** navigator.clipboard with the legacy execCommand textarea fallback. */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (!text) return false
  const fallback = () => {
    try {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.setAttribute('readonly', '')
      ta.style.position = 'fixed'
      ta.style.top = '-9999px'
      ta.style.left = '-9999px'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      ta.setSelectionRange(0, 99999)
      const ok = document.execCommand('copy')
      document.body.removeChild(ta)
      return ok
    } catch {
      return false
    }
  }
  try {
    if (globalThis.navigator?.clipboard?.writeText) {
      await globalThis.navigator.clipboard.writeText(text)
      return true
    }
  } catch { /* fall through to execCommand */ }
  return fallback()
}

/** Module-level singleton so every view shares one "✓ 已复制" identity. */
const copiedId = ref<string | null>(null)
let timer: ReturnType<typeof setTimeout> | undefined

export function useCopyFeedback() {
  async function copy(text: string, id: string) {
    const ok = await copyToClipboard(text)
    if (ok) {
      copiedId.value = id
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (copiedId.value === id) copiedId.value = null
      }, 2000)
    }
    return ok
  }
  return { copiedId, copy }
}