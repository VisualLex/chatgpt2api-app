<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Trash2 } from 'lucide-vue-next'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import EmptyBlock from '@/components/EmptyBlock.vue'
import HistoryDetailDialog from '@/components/history/HistoryDetailDialog.vue'
import PageHeader from '@/components/PageHeader.vue'
import StatusBadge from '@/components/StatusBadge.vue'
import { formatKeyDate } from '@/lib/format'
import { TASK_STATUSES, TASK_TYPES, taskDuration, taskFinished, taskKind, taskSummary } from '@/lib/tasks'
import {
  closeHistoryDetail,
  deleteHistoryTask,
  history,
  loadHistoryDetail,
  loadTaskHistory,
  openHistoryDetail,
  resetTaskFilters,
} from '@/stores/history'
import type { Task } from '@/lib/types'

const ALL = '__all__'

const typeModel = computed({
  get: () => history.filters.type || ALL,
  set: value => {
    history.filters.type = value === ALL ? '' : value
    history.page = 1
    void loadTaskHistory()
  },
})

const statusModel = computed({
  get: () => history.filters.status || ALL,
  set: value => {
    history.filters.status = value === ALL ? '' : value
    history.page = 1
    void loadTaskHistory()
  },
})

const pageSizeModel = computed({
  get: () => String(history.pageSize),
  set: value => {
    history.pageSize = Number(value)
    history.page = 1
    void loadTaskHistory()
  },
})

function setDate(key: 'from' | 'to', value: string) {
  history.filters[key] = value
  history.page = 1
  void loadTaskHistory()
}

function reset() {
  resetTaskFilters()
  void loadTaskHistory()
}

function changePage(page: number) {
  history.page = Math.min(Math.max(1, page), Math.max(1, history.pageCount))
  void loadTaskHistory()
}

const confirmDeleteId = ref('')
const deleteOpen = computed({
  get: () => !!confirmDeleteId.value,
  set: value => {
    if (!value) confirmDeleteId.value = ''
  },
})
const pendingDelete = computed(() => history.items.find(task => task.id === confirmDeleteId.value) ?? null)

async function runDelete(task: Task) {
  confirmDeleteId.value = ''
  await deleteHistoryTask(task)
}

let timer: ReturnType<typeof setTimeout> | undefined
let live = false

function schedule() {
  clearTimeout(timer)
  if (live) timer = setTimeout(poll, 3000)
}

async function poll() {
  await Promise.all([
    loadTaskHistory({ silent: true }),
    history.detailId ? loadHistoryDetail(history.detailId, { silent: true }) : Promise.resolve(),
  ])
  schedule()
}

onMounted(() => {
  live = true
  void loadTaskHistory()
  schedule()
})

onBeforeUnmount(() => {
  live = false
  clearTimeout(timer)
})

watch(
  () => [history.filters.type, history.filters.status, history.filters.from, history.filters.to, history.page, history.pageSize, history.detailId],
  () => {
    if (!live) return
    clearTimeout(timer)
    void loadTaskHistory({ silent: true })
    schedule()
  },
)
</script>

<template>
  <div class="grid gap-4">
    <PageHeader title="历史任务" description="查看生成、账号授权、额度刷新任务和第三方 API 请求记录。">
      <template #actions>
        <Button size="sm" variant="outline" :disabled="history.loading" @click="loadTaskHistory()">
          {{ history.loading ? '加载中…' : '刷新任务' }}
        </Button>
      </template>
    </PageHeader>

    <Card class="rounded-xl">
      <CardHeader class="px-5 pt-4">
        <CardTitle class="text-[14px] font-semibold">任务记录</CardTitle>
      </CardHeader>
      <CardContent class="grid gap-3 px-5 pb-5">
        <div class="flex flex-wrap items-end gap-3">
          <div class="grid gap-1">
            <Label class="text-[12px] font-medium text-muted-foreground">任务类型</Label>
            <Select v-model="typeModel">
              <SelectTrigger class="w-[140px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem :value="ALL">全部类型</SelectItem>
                <SelectItem v-for="[value, label] in Object.entries(TASK_TYPES)" :key="value" :value="value">{{ label }}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div class="grid gap-1">
            <Label class="text-[12px] font-medium text-muted-foreground">任务状态</Label>
            <Select v-model="statusModel">
              <SelectTrigger class="w-[140px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem :value="ALL">全部状态</SelectItem>
                <SelectItem v-for="[value, label] in Object.entries(TASK_STATUSES)" :key="value" :value="value">{{ label }}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div class="grid gap-1">
            <Label class="text-[12px] font-medium text-muted-foreground">开始日期</Label>
            <Input type="date" class="w-[150px]" :value="history.filters.from" @update:model-value="setDate('from', String($event))" />
          </div>
          <div class="grid gap-1">
            <Label class="text-[12px] font-medium text-muted-foreground">结束日期</Label>
            <Input type="date" class="w-[150px]" :value="history.filters.to" @update:model-value="setDate('to', String($event))" />
          </div>
          <Button size="sm" variant="outline" @click="reset()">重置筛选</Button>
        </div>

        <Alert v-if="history.error" variant="destructive">
          <AlertDescription>{{ history.error }}</AlertDescription>
        </Alert>

        <div v-if="history.items.length" class="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow class="bg-muted/60">
                <TableHead>任务</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>创建时间</TableHead>
                <TableHead>耗时</TableHead>
                <TableHead>结果</TableHead>
                <TableHead class="text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow v-for="task in history.items" :key="task.id">
                <TableCell class="max-w-[320px]">
                  <strong class="block text-[13px] font-medium">{{ TASK_TYPES[task.type] ?? task.type }}</strong>
                  <small class="block truncate text-[11px] text-muted-foreground" :title="task.summary">{{ task.summary || task.id }}</small>
                </TableCell>
                <TableCell><StatusBadge :kind="taskKind(task)">{{ TASK_STATUSES[task.status] ?? task.status }}</StatusBadge></TableCell>
                <TableCell class="font-mono text-[12px] tabular-nums text-muted-foreground">{{ formatKeyDate(task.createdAt) }}</TableCell>
                <TableCell class="font-mono text-[12px] tabular-nums text-muted-foreground">{{ taskDuration(task) }}</TableCell>
                <TableCell class="max-w-[240px] truncate text-[12px] text-muted-foreground" :title="taskSummary(task)">{{ taskSummary(task) }}</TableCell>
                <TableCell class="text-right">
                  <div class="flex justify-end gap-1">
                    <Button size="sm" variant="outline" @click="openHistoryDetail(task.id)">详情</Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      class="text-muted-foreground hover:text-status-danger"
                      :disabled="!taskFinished(task) || !!history.busy"
                      title="删除记录"
                      aria-label="删除记录"
                      @click="confirmDeleteId = task.id"
                    >
                      <Trash2 :stroke-width="1.75" class="size-3.5" />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
        <div v-else-if="history.loading" class="grid gap-2">
          <div v-for="i in 5" :key="i" class="h-12 animate-pulse rounded-lg bg-muted" />
        </div>
        <EmptyBlock v-else title="没有符合条件的任务" description="新提交的任务会记录在这里。" />

        <div class="flex flex-wrap items-center justify-between gap-2 text-[12px] text-muted-foreground">
          <span>共 {{ history.total }} 条任务 · 第 {{ history.page }} / {{ history.pageCount }} 页</span>
          <div class="flex items-center gap-2">
            <Label class="text-[12px]">每页</Label>
            <Select v-model="pageSizeModel">
              <SelectTrigger class="w-[90px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem v-for="size in [10, 20, 50]" :key="size" :value="String(size)">{{ size }} 条</SelectItem>
              </SelectContent>
            </Select>
            <Button size="sm" variant="outline" :disabled="history.loading || history.page <= 1" @click="changePage(history.page - 1)">上一页</Button>
            <Button size="sm" variant="outline" :disabled="history.loading || history.page >= history.pageCount" @click="changePage(history.page + 1)">下一页</Button>
          </div>
        </div>
      </CardContent>
    </Card>

    <HistoryDetailDialog v-if="history.detailId" :id="history.detailId" @update:open="value => { if (!value) closeHistoryDetail() }" />

    <ConfirmDialog
      v-model:open="deleteOpen"
      title="删除历史记录"
      description="确认删除这条历史记录？已生成的图片文件会保留。"
      confirm-label="删除记录"
      destructive
      :busy="!!history.busy"
      @confirm="pendingDelete && runDelete(pendingDelete)"
    />
  </div>
</template>