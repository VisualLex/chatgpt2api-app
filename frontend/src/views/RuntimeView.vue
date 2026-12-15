<script setup lang="ts">
import { computed } from 'vue'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import StatusBadge from '@/components/StatusBadge.vue'
import { retryRuntime, shell } from '@/stores/shell'
import type { StatusKind } from '@/lib/types'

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

const phase = computed(() => shell.runtime?.phase ?? '')
const kind = computed<StatusKind>(() =>
  phase.value === 'ready' ? 'success' : ['error', 'stopped', 'disabled'].includes(phase.value) ? 'danger' : 'neutral',
)
const failed = computed(() => ['error', 'stopped', 'disabled'].includes(phase.value))
</script>

<template>
  <main class="grid min-h-dvh place-items-center p-7">
    <Card class="w-full max-w-[620px] rounded-xl" aria-live="polite">
      <CardContent class="flex flex-col gap-4 p-9">
        <div class="flex items-center gap-2">
          <StatusBadge :kind="kind">{{ PHASE_LABELS[phase] ?? '正在读取运行状态…' }}</StatusBadge>
          <span class="text-[12px] text-muted-foreground">ChatGPT2API · 独立运行</span>
        </div>
        <div>
          <h1 class="text-[25px] font-semibold tracking-tight">{{ PHASE_LABELS[phase] ?? '正在读取运行状态…' }}</h1>
          <p class="mt-2 text-[14px] leading-7 text-muted-foreground">{{ shell.runtime?.message || '管理页面已就绪，正在准备本机号池后端。' }}</p>
        </div>
        <Alert v-if="shell.runtime?.error" variant="destructive">
          <AlertDescription>{{ shell.runtime.error }}</AlertDescription>
        </Alert>
        <p v-if="!failed" class="text-[12px] leading-5 text-muted-foreground">
          首次启动会联网下载固定版本的后端和运行环境，可能需要几分钟。后续启动会复用本机环境。
        </p>
        <div v-else class="grid gap-2">
          <p class="text-[13px] leading-6 text-muted-foreground">检查网络连接后重试。也可以在程序目录执行 npm run check、npm run repair 或 npm run diagnose。</p>
          <Button class="w-fit" :disabled="shell.retrying" @click="retryRuntime()">{{ shell.retrying ? '正在重试…' : '重试启动后端' }}</Button>
        </div>
        <dl v-if="shell.runtime?.dataDir" class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 border-t pt-4 text-[12px]">
          <dt class="text-muted-foreground">数据目录</dt>
          <dd class="break-all font-mono">{{ shell.runtime.dataDir }}</dd>
          <dt class="text-muted-foreground">后端日志</dt>
          <dd class="break-all font-mono">{{ shell.runtime.logFile || shell.runtime.logs || shell.runtime.dataDir.replace(/[\\/]$/, '') + '/backend.log' }}</dd>
          <dt class="text-muted-foreground">API 地址</dt>
          <dd class="break-all font-mono">{{ shell.runtime.apiBaseUrl || shell.runtime.baseUrl + '/v1' }}</dd>
        </dl>
      </CardContent>
    </Card>
  </main>
</template>