import { watch, type Ref } from 'vue'
import { shell, tabScroll } from '@/stores/shell'

/**
 * Restores and remembers the scroll offset of the main pane per tab, like the
 * legacy panel: leaving a tab and coming back keeps the position. Re-applies
 * once on the next frame because restored images can grow the page after layout.
 */
export function useScrollMemory(el: Ref<HTMLElement | null>) {
  let raf: number | undefined
  let fallback: ReturnType<typeof setTimeout> | undefined

  const onScroll = () => {
    if (raf !== undefined || fallback !== undefined) return
    const owner = shell.tab
    const top = el.value?.scrollTop ?? 0
    const remember = () => {
      raf = undefined
      fallback = undefined
      tabScroll.set(owner, top)
    }
    if (typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(remember)
    else fallback = setTimeout(remember, 80)
  }

  const restore = () => {
    const node = el.value
    if (!node) return
    const top = tabScroll.get(shell.tab) || 0
    node.scrollTop = top
    if (top && typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        if (node.isConnected) node.scrollTop = top
      })
    }
  }

  watch(
    () => shell.tab,
    () => restore(),
    { immediate: true },
  )

  return {
    attach() {
      el.value?.addEventListener('scroll', onScroll, { passive: true })
    },
    detach() {
      el.value?.removeEventListener('scroll', onScroll)
      if (raf !== undefined) cancelAnimationFrame(raf)
      if (fallback !== undefined) clearTimeout(fallback)
      raf = undefined
      fallback = undefined
    },
  }
}