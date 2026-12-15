<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Download, RotateCcw, Trash2 } from 'lucide-vue-next'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Progress } from '@/components/ui/progress'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import LongTextBlock from '@/components/LongTextBlock.vue'
import StatusBadge from '@/components/StatusBadge.vue'
import { formatKeyDate } from '@/lib/format'
import { TASK_STATUSES, TASK_TYPES, taskDuration, taskFinished, taskKind, taskParamRows, taskPrompt, taskPromptLabel, taskSummary } from '@/lib/tasks'
import { closeHistoryDetail, deleteHistoryTask, loadHistoryDetail, reuseImageTask, retryHistoryTask, history } from '@/stores/history'
import { accounts } from '@/stores/accounts'

const props = defineProps<{ id: string }>()
const emit = defineEmits<{ 'update:open': [value: boolean] }>()

watch(() => props.id, id => { if (id) void loadHistoryDetail(id) }, { immediate: true })

const task = computed(() => history.detail.item)
const kind = computed(() => taskKind(task.value))
const accountTask = computed(() => ['quota', 'relogin'].includes(task.value?.type ?? ''))
const progressTotal = computed(() => Number(task.value?.progress?.total) || 0)
const progressValue = computed(() => Math.min(Number(task.value?.progress?.processed) || 0, progressTotal.value || 0))
const percent = computed(() => (progressTotal.value ? Math.round((progressValue.value / progressTotal.value) * 100) : 0))
const errors = computed(() => (task.value?.result?.errors ?? []) as Array<{ line?: number; reason?: string; error?: string }>)
const files = computed(() => [
  ...((task.value?.params?.referenceFiles ?? []) as Array<{ id: string }>),
  ...((task.value?.result?.files ?? []) as Array<{ id: string }>),
])

/**
 * The list and the dialog header only carry `summary` (a 100-character excerpt
 * written by the task service), so the dialog reads the stored prompt and
 * request text from `params` and quotes them in full.
 */
const promptText = computed(() => taskPrompt(task.value))
const promptLabel = computed(() => taskPromptLabel(task.value))
const promptCopyId = computed(() => 'task-prompt-' + (task.value?.id ?? ''))
const paramRows = computed(() => taskParamRows(task.value))

const canRetry = computed(() => {
  const t = task.value
  if (!t || t.type === 'api_request') return false
  if (!['failed', 'partial', 'interrupted'].includes(t.status)) return false
  if (t.type === 'authorize' && !((t.result?.failures as unknown[])?.length || t.status === 'interrupted')) return false
  return true
})

const confirmRetry = ref(false)
const confirmDelete = ref(false)

function close() {
  // The parent clears the store (closeHistoryDetail) on this event.
  emit('update:open', false)
}

async function runRetry() {
  confirmRetry.value = false
  if (task.value) await retryHistoryTask(task.value)
}

async function runDelete() {
  confirmDelete.value = false
  if (task.value) await deleteHistoryTask(task.value)
}

function downloadName(file: { id: string }): string {
  return task.value?.type === 'gif' ? 'chatgpt2api-gif-' + file.id : 'chatgpt2api-image-' + file.id
}
</script>

<template>
  <Dialog :open="!!props.id" @update:open="value => { if (!value) close() }">
    <DialogContent class="sm:max-w-3xl max-h-[85dvh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle class="flex flex-wrap items-center gap-2">
          <span>{{ TASK_TYPES[task?.type ?? ''] ?? task?.type ?? '任务记录' }}</span>
          <StatusBadge :kind="kind">{{ TASK_STATUSES[task?.status ?? ''] ?? task?.status ?? '—' }}</StatusBadge>
        </DialogTitle>
        <DialogDescription class="break-all">{{ task?.summary || task?.id || '' }}</DialogDescription>
      </DialogHeader>

      <div v-if="history.detail.loading" class="grid gap-2">
        <div v-for="i in 3" :key="i" class="h-10 animate-pulse rounded-lg bg-muted" />
      </div>

      <div v-else-if="task" class="grid gap-4">
        <Alert v-if="history.detail.error" variant="destructive">
          <AlertDescription>{{ history.detail.error }}</AlertDescription>
        </Alert>

        <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[12px]">
          <dt class="text-muted-foreground">创建时间</dt>
          <dd class="font-mono tabular-nums">{{ formatKeyDate(task.createdAt) }}</dd>
          <dt class="text-muted-foreground">耗时</dt>
          <dd class="font-mono tabular-nums">{{ taskDuration(task) }}</dd>
          <dt class="text-muted-foreground">任务 ID</dt>
          <dd class="break-all font-mono text-[11px]">{{ task.id }}</dd>
        </dl>

        <section v-if="promptText || paramRows.length" class="grid gap-2">
          <LongTextBlock
            v-if="promptText"
            :value="promptText"
            :label="promptLabel"
            :copy-id="promptCopyId"
          />
          <dl v-if="paramRows.length" class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[12px]">
            <template v-for="row in paramRows" :key="row.key">
              <dt class="text-muted-foreground">{{ row.label }}</dt>
              <dd class="break-all font-mono">{{ row.value }}</dd>
            </template>
          </dl>
          <p v-if="task.type === 'api_request'" class="text-[11px] leading-5 text-muted-foreground">
            第三方请求只保存有限长度的请求文本，不保存完整对话、凭据、原始响应和图片 Base64。
          </p>
        </section>

        <div v-if="accountTask && progressTotal > 0" class="grid gap-1.5">
          <div class="flex items-center justify-between text-[12px] text-muted-foreground">
            <span>{{ task.type === 'relogin' ? '账号重新登录进度' : '账号额度刷新进度' }}</span>
            <span class="font-mono tabular-nums">{{ progressValue }} / {{ progressTotal }}</span>
          </div>
          <Progress :model-value="percent" class="h-2" />
        </div>

        <section class="grid gap-1.5">
          <h4 class="text-[12px] font-semibold text-muted-foreground">结果</h4>
          <p class="text-[13px]">{{ taskSummary(task) }}</p>
        </section>

        <section v-if="errors.length" class="grid gap-1.5">
          <h4 class="text-[12px] font-semibold text-muted-foreground">异常明细</h4>
          <ul class="grid gap-1 text-[12px] text-muted-foreground">
            <li v-for="(error, index) in errors" :key="index">
              {{ task.type === 'relogin' ? error.error || '未返回具体原因' : `第 ${error.line} 行：${error.reason}` }}
            </li>
          </ul>
        </section>

        <section v-if="files.length" class="grid gap-2">
          <h4 class="text-[12px] font-semibold text-muted-foreground">关联文件（{{ files.length }}）</h4>
          <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div v-for="file in files.slice(0, 8)" :key="file.id" class="grid gap-1">
              <a
                v-if="history.fileUrls[file.id]"
                :href="history.fileUrls[file.id]"
                target="_blank"
                rel="noreferrer"
                class="block overflow-hidden rounded-lg border"
              >
                <img :src="history.fileUrls[file.id]" :alt="'任务文件 ' + file.id" class="aspect-square w-full object-cover" />
              </a>
              <div v-else class="grid aspect-square place-items-center rounded-lg border bg-muted text-[11px] text-muted-foreground">
                {{ history.fileErrors[file.id] ? '读取失败' : '读取中…' }}
              </div>
              <div class="flex items-center justify-between gap-1">
                <span class="truncate font-mono text-[10px] text-muted-foreground" :title="file.id">{{ file.id }}</span>
                <Button
                  v-if="history.fileUrls[file.id]"
                  as="a"
                  variant="ghost"
                  size="icon"
                  class="text-muted-foreground"
                  :href="history.fileUrls[file.id]"
                  :download="downloadName(file)"
                  title="下载文件"
                  aria-label="下载文件"
                >
                  <Download :stroke-width="1.75" class="size-3" />
                </Button>
              </div>
              <p v-if="history.fileErrors[file.id]" class="text-[11px] text-status-danger">{{ history.fileErrors[file.id] }}</p>
            </div>
          </div>
        </section>

        <div class="flex flex-wrap items-center gap-2 border-t pt-3">
          <template v-if="canRetry">
            <Button size="sm" @click="confirmRetry = true">
              <RotateCcw :stroke-width="1.75" class="size-3.5" />
              {{ task.type === 'authorize' ? '重试失败项' : '创建重试任务' }}
            </Button>
            <Button
              v-if="['image', 'gif'].includes(task.type)"
              size="sm"
              variant="outline"
              :disabled="!!history.busy"
              @click="reuseImageTask(task)"
            >
              沿用参数
            </Button>
          </template>
          <Button
            size="sm"
            variant="outline"
            class="border-status-danger-line text-status-danger"
            :disabled="!taskFinished(task) || !!history.busy"
            @click="confirmDelete = true"
          >
            <Trash2 :stroke-width="1.75" class="size-3.5" />
            删除记录
          </Button>
          <span v-if="accountTask && accounts.doing" class="text-[12px] text-muted-foreground">账号任务执行中，重试将等待当前任务。</span>
        </div>
      </div>

      <ConfirmDialog
        v-model:open="confirmRetry"
        title="创建重试任务"
        :description="['image', 'gif'].includes(task?.type ?? '')
          ? '确认创建新的生成任务？这会再次向上游发起请求。'
          : '确认创建新任务并重试未成功的项目？'"
        confirm-label="创建重试任务"
        @confirm="runRetry()"
      />
      <ConfirmDialog
        v-model:open="confirmDelete"
        title="删除历史记录"
        description="确认删除这条历史记录？已生成的图片文件会保留。"
        confirm-label="删除记录"
        destructive
        @confirm="runDelete()"
      />
    </DialogContent>
  </Dialog>
</template>