<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { SidebarProvider } from '@/components/ui/sidebar'
import { Toaster } from '@/components/ui/sonner'
import AppSidebar from '@/components/AppSidebar.vue'
import TopBar from '@/components/TopBar.vue'
import { useScrollMemory } from '@/composables/useScrollMemory'
import { startHealthPolling, stopHealthPolling } from '@/stores/health'
import LoginView from '@/views/LoginView.vue'
import RuntimeView from '@/views/RuntimeView.vue'
import OverviewView from '@/views/OverviewView.vue'
import AccountsView from '@/views/AccountsView.vue'
import ApiKeysView from '@/views/ApiKeysView.vue'
import ImageView from '@/views/ImageView.vue'
import HistoryView from '@/views/HistoryView.vue'
import AdvancedView from '@/views/AdvancedView.vue'
import SettingsView from '@/views/SettingsView.vue'
import { startShell } from '@/stores/shell'
import { shell } from '@/stores/shell'
import { startTaskTracking, stopTaskTracking } from '@/stores/taskTracker'

const mainEl = ref<HTMLElement | null>(null)
const scrollMemory = useScrollMemory(mainEl)

let stopShell: (() => void) | undefined
let stopTrack: (() => void) | undefined
let stopTrackWatch: (() => void) | undefined

const authenticated = () => shell.authenticated === true
const ready = () => authenticated() && shell.runtime?.phase === 'ready'

onMounted(() => {
  stopShell = startShell()
  stopTrackWatch = watch(
    authenticated,
    value => {
      if (value) {
        startHealthPolling()
        stopTrack = startTaskTracking()
      } else {
        stopHealthPolling()
        stopTrack?.()
        stopTrack = undefined
      }
    },
    { immediate: true },
  )
  scrollMemory.attach()
})

onBeforeUnmount(() => {
  scrollMemory.detach()
  stopTrackWatch?.()
  stopTrack?.()
  stopShell?.()
})
</script>

<template>
  <div v-if="shell.authenticated === null" class="grid min-h-dvh place-items-center">
    <p role="status" class="animate-pulse text-[13px] text-muted-foreground">正在验证本机管理会话…</p>
  </div>

  <LoginView v-else-if="!authenticated()" />

  <RuntimeView v-else-if="shell.runtime?.phase !== 'ready'" />

  <SidebarProvider v-else>
    <AppSidebar />
    <!-- Fixed viewport-height column: the top bar stays put and only the main
         pane scrolls. With min-h-svh the column grew with its content, so the
         whole page scrolled instead of the content area. -->
    <div class="flex h-svh w-full flex-1 flex-col overflow-hidden">
      <TopBar />
      <div ref="mainEl" class="flex-1 overflow-y-auto">
        <div class="mx-auto w-full max-w-[1400px] px-4 py-6 md:px-6">
          <OverviewView v-if="shell.tab === 'overview'" />
          <AccountsView v-else-if="shell.tab === 'accounts'" />
          <ApiKeysView v-else-if="shell.tab === 'api'" />
          <ImageView v-else-if="shell.tab === 'image'" />
          <HistoryView v-else-if="shell.tab === 'history'" />
          <AdvancedView v-else-if="shell.tab === 'advanced'" />
          <SettingsView v-else />
        </div>
      </div>
    </div>
    <Toaster position="top-center" :rich-colors="false" />
  </SidebarProvider>
</template>