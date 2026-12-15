<script setup lang="ts">
import { computed } from 'vue'
import { Moon, Sun } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { SidebarTrigger } from '@/components/ui/sidebar'
import { health } from '@/stores/health'
import { shell, toggleTheme } from '@/stores/shell'

const version = computed(() => (health.data?.version ? 'v' + health.data.version : '—'))

const dotClass = computed(() => {
  if (health.error) return 'bg-status-warning'
  if (shell.runtime?.phase === 'ready') return 'bg-status-success'
  return 'bg-status-neutral'
})

const healthLabel = computed(() => {
  if (health.loading && !health.updatedAt) return '等待首次检查'
  if (health.error) return '检查失败'
  if (!health.updatedAt) return '等待首次检查'
  return '最近检查 ' + new Date(health.updatedAt).toLocaleTimeString('zh-CN', { hour12: false })
})
</script>

<template>
  <header class="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-3 border-b bg-background/95 px-4 backdrop-blur md:px-6">
    <SidebarTrigger class="-ml-1 md:hidden" />
    <div class="ml-auto flex items-center gap-2">
      <span class="hidden items-center gap-1.5 text-[12px] text-muted-foreground sm:flex" role="status">
        <span class="size-2 rounded-full" :class="dotClass" />
        <span class="tabular-nums">{{ healthLabel }}</span>
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        :aria-label="shell.theme === 'dark' ? '切换为浅色主题' : '切换为暗色主题'"
        :title="shell.theme === 'dark' ? '切换为浅色主题' : '切换为暗色主题'"
        @click="toggleTheme()"
      >
        <Sun v-if="shell.theme === 'dark'" :stroke-width="1.75" />
        <Moon v-else :stroke-width="1.75" />
      </Button>
      <span class="rounded-md border px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">{{ version }}</span>
    </div>
  </header>
</template>