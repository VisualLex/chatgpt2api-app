<script setup lang="ts">
import { LogOut, DatabaseZap, History, ImagePlus, KeyRound, LayoutDashboard, PackageOpen, Settings2 } from 'lucide-vue-next'
import { computed } from 'vue'
import { Button } from '@/components/ui/button'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar'
import LogoMark from '@/components/LogoMark.vue'
import StatusBadge from '@/components/StatusBadge.vue'
import { logout, shell } from '@/stores/shell'
import type { StatusKind, TabId } from '@/lib/types'

interface NavItem { id: TabId; label: string; icon: typeof LayoutDashboard }

const GROUPS: Array<{ label: string; items: NavItem[] }> = [
  {
    label: '运行',
    items: [
      { id: 'overview', label: '总览', icon: LayoutDashboard },
      { id: 'accounts', label: '号池管理', icon: DatabaseZap },
    ],
  },
  {
    label: '服务',
    items: [
      { id: 'api', label: 'API 接入', icon: KeyRound },
      { id: 'image', label: '图片生成', icon: ImagePlus },
      { id: 'history', label: '历史任务', icon: History },
    ],
  },
  {
    label: '系统',
    items: [
      { id: 'advanced', label: '高级导入', icon: PackageOpen },
      { id: 'settings', label: '运行设置', icon: Settings2 },
    ],
  },
]

const phase = computed(() => shell.runtime?.phase ?? '')

const sessionKind = computed<StatusKind>(() => {
  if (phase.value === 'ready') return 'success'
  if (['error', 'stopped', 'disabled'].includes(phase.value)) return 'danger'
  return 'neutral'
})

const PHASE_LABELS: Record<string, string> = {
  idle: '准备启动',
  downloading: '下载运行环境',
  installing: '安装 Python 依赖',
  repairing: '修复运行环境',
  starting: '启动号池',
  restarting: '重启号池',
  ready: '号池运行中',
  error: '后端启动失败',
  stopped: '后端已停止',
  disabled: '自动启动已关闭',
}
</script>

<template>
  <Sidebar collapsible="none" class="border-r border-sidebar-border bg-sidebar">
    <SidebarHeader>
      <div class="flex items-center gap-2.5 px-2 py-1.5">
        <LogoMark :size="30" />
        <div class="grid leading-tight">
          <span class="text-[13px] font-semibold text-sidebar-foreground">ChatGPT2API · 号池</span>
          <span class="text-[11px] text-muted-foreground">本机号池 · OpenAI 兼容接口</span>
        </div>
      </div>
    </SidebarHeader>
    <SidebarContent>
      <SidebarGroup v-for="group in GROUPS" :key="group.label">
        <SidebarGroupLabel>{{ group.label }}</SidebarGroupLabel>
        <SidebarGroupContent>
          <SidebarMenu>
            <SidebarMenuItem v-for="item in group.items" :key="item.id">
              <SidebarMenuButton
                :is-active="shell.tab === item.id"
                :tooltip="item.label"
                @click="shell.tab = item.id"
              >
                <component :is="item.icon" :stroke-width="1.75" />
                <span>{{ item.label }}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    </SidebarContent>
    <SidebarFooter>
      <div class="flex items-center justify-between gap-2 rounded-lg border border-sidebar-border bg-sidebar-accent px-2.5 py-2">
        <div class="flex min-w-0 items-center gap-2">
          <span class="size-2 shrink-0 rounded-full" :class="{ 'bg-status-success': sessionKind === 'success', 'bg-status-danger': sessionKind === 'danger', 'bg-status-neutral': sessionKind === 'neutral' }" />
          <StatusBadge :kind="sessionKind" class="truncate">{{ PHASE_LABELS[phase] ?? '读取运行状态' }}</StatusBadge>
        </div>
        <Button type="button" variant="ghost" size="icon" class="shrink-0 text-muted-foreground" title="退出管理会话" aria-label="退出管理会话" :disabled="shell.busy" @click="logout()">
          <LogOut :stroke-width="1.75" />
        </Button>
      </div>
    </SidebarFooter>
  </Sidebar>
</template>