<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  Activity,
  ArrowLeftRight,
  ArrowRight,
  DatabaseZap,
  Film,
  Gauge,
  History,
  ImagePlus,
  KeyRound,
  RefreshCw,
  TriangleAlert,
  UsersRound,
} from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import CopyField from '@/components/CopyField.vue'
import EmptyBlock from '@/components/EmptyBlock.vue'
import PageHeader from '@/components/PageHeader.vue'
import StatCard from '@/components/StatCard.vue'
import StatusBadge from '@/components/StatusBadge.vue'
import { number } from '@/lib/format'
import { TASK_TYPES, taskDuration, taskKind } from '@/lib/tasks'
import type { Task } from '@/lib/types'
import { acc, attentionCount, health } from '@/stores/health'
import { accounts, refreshAllAccounts, refreshAllCount } from '@/stores/accounts'
import { overview, refreshOverviewNow, startOverviewPolling, stopOverviewPolling } from '@/stores/overview'
import { openHistoryDetail } from '@/stores/history'
import { shell } from '@/stores/shell'
import type { StatusKind } from '@/lib/types'

onMounted(() => startOverviewPolling())
onBeforeUnmount(() => stopOverviewPolling())

const online = computed(() => shell.runtime?.phase === 'ready' && !health.error)
const ready = computed(() => shell.runtime?.phase === 'ready')
const hasAccounts = computed(() => Number(acc.value.total) > 0)
// First-use means the pool really is empty: only judge once a health check
// has landed, or the onboarding card flashes before the first response.
const firstUse = computed(() => !!health.data && !health.error && Number(acc.value.total || 0) === 0)

const apiBaseUrl = computed(() => shell.runtime?.apiBaseUrl || health.baseUrl + '/v1')

const recentIssues = computed(() => overview.items.filter(task => ['failed', 'partial', 'interrupted'].includes(task.status)))

const confirmQuota = ref(false)

function viewTask(id: string) {
  shell.tab = 'history'
  openHistoryDetail(id)
}

const TYPE_ICONS: Record<string, unknown> = {
  image: ImagePlus,
  gif: Film,
  api_request: ArrowLeftRight,
  authorize: DatabaseZap,
  quota: RefreshCw,
}
const typeIcon = (task: Task) => TYPE_ICONS[task.type] ?? History

const ONBOARDING = [
  { title: '导入账号', description: '添加你有权使用的账号。', label: '导入账号', tab: 'accounts' as const, primary: true },
  { title: '检查额度', description: '导入后查询账号可用额度。', label: '检查额度', tab: 'accounts' as const, primary: false },
  { title: '创建密钥', description: '为第三方客户端配置 API Key。', label: '创建密钥', tab: 'api' as const, primary: false },
]

async function confirmRefreshAll() {
  confirmQuota.value = false
  await refreshAllAccounts()
}
</script>

<template>
  <div class="grid gap-5">
    <PageHeader
      title="运行总览"
      :description="health.error ? health.error : firstUse ? '完成账号和密钥配置，开始连接本机客户端。' : online && !ready ? '后端已连接，请检查账号状态及可用额度。' : '查看账号池、任务进度和本机 API 连接信息。'"
    >
      <template #actions>
        <span class="flex items-center gap-1.5 text-[12px] text-muted-foreground">
          <span class="size-2 rounded-full" :class="health.error ? 'bg-status-warning' : 'bg-status-success'" />
          {{ health.updatedAt ? '最近检查 ' + new Date(health.updatedAt).toLocaleTimeString('zh-CN', { hour12: false }) : health.error ? '尚无成功检查' : '等待首次检查' }}
        </span>
      </template>
    </PageHeader>

    <!-- First-use onboarding -->
    <Card v-if="firstUse && ready" class="rounded-xl border-status-info-line bg-status-info-bg">
      <CardContent class="grid gap-4 p-5">
        <div>
          <h2 class="text-[15px] font-semibold">开始使用本机号池</h2>
          <p class="mt-0.5 text-[12px] text-muted-foreground">后端已连接，接下来完成这三步。</p>
        </div>
        <ol class="grid gap-3 sm:grid-cols-3">
          <li v-for="(step, index) in ONBOARDING" :key="step.title" class="flex items-start gap-2.5 rounded-lg border bg-card p-3">
            <span class="grid size-6 shrink-0 place-items-center rounded-md bg-primary font-mono text-[12px] font-semibold text-primary-foreground">{{ index + 1 }}</span>
            <div class="grid gap-1">
              <strong class="text-[13px] font-semibold">{{ step.title }}</strong>
              <small class="text-[12px] leading-4 text-muted-foreground">{{ step.description }}</small>
              <Button
                size="sm"
                :variant="step.primary ? 'default' : 'outline'"
                class="mt-1 w-fit"
                @click="shell.tab = step.tab"
              >
                {{ step.label }}
              </Button>
            </div>
          </li>
        </ol>
      </CardContent>
    </Card>

    <!-- Ledger stats -->
    <section class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="号池关键数据">
      <StatCard label="可用账号" :value="online ? number(acc.active) : '—'" :suffix="online ? ' / ' + number(acc.total) : ''" :note="online ? '可用 / 已导入账号' : '等待服务连接'">
        <template #icon><UsersRound :stroke-width="1.75" class="size-3.5" /></template>
      </StatCard>
      <StatCard
        label="剩余额度"
        :value="online ? number(acc.total_quota) : '—'"
        note="来自最近一次账号额度查询"
        :alert="!!accounts.error"
      >
        <template #icon><Gauge :stroke-width="1.75" class="size-3.5" /></template>
        <template #actions>
          <Button size="sm" variant="ghost" :disabled="accounts.doing || !online || !hasAccounts" :title="accounts.doing ? '刷新中…' : '刷新全部账号额度'" @click="confirmQuota = true">
            <RefreshCw :stroke-width="1.75" class="size-3.5" />
            刷新
          </Button>
        </template>
        <p v-if="accounts.error" class="mt-1 text-[12px] text-status-danger" role="alert">{{ accounts.error }}</p>
      </StatCard>
      <StatCard
        label="进行中任务"
        :value="overview.activeCount === null ? '—' : number(overview.activeCount)"
        :note="overview.countError ? '任务计数暂不可用' : '含排队与执行中的全部任务'"
      >
        <template #icon><Activity :stroke-width="1.75" class="size-3.5" /></template>
      </StatCard>
      <StatCard label="需关注账号" :value="online ? number(attentionCount) : '—'" note="限流、异常及已禁用账号" :alert="online && attentionCount > 0">
        <template #icon><TriangleAlert :stroke-width="1.75" class="size-3.5" /></template>
      </StatCard>
    </section>

    <div class="grid gap-4 xl:grid-cols-[1fr_360px]">
      <!-- Recent tasks ledger -->
      <Card class="rounded-xl">
        <CardHeader class="flex-row items-center justify-between space-y-0 px-5 pt-4">
          <CardTitle class="text-[14px] font-semibold">最近任务</CardTitle>
          <Button size="sm" variant="ghost" @click="shell.tab = 'history'">
            全部任务<ArrowRight :stroke-width="1.75" class="size-3.5" />
          </Button>
        </CardHeader>
        <CardContent class="grid gap-2 px-5 pb-5">
          <div v-if="overview.error" role="alert" class="rounded-lg border border-status-warning-line bg-status-warning-bg px-3 py-2 text-[12px] text-status-warning">
            <p>{{ overview.loaded ? '任务刷新失败，以下为上次结果：' : '任务读取失败：' }}{{ overview.error }}</p>
            <Button size="sm" variant="outline" class="mt-1.5" @click="refreshOverviewNow()">重试读取任务</Button>
          </div>
          <p v-if="overview.countError" class="text-[12px] text-muted-foreground" role="status">进行中任务计数暂不可用：{{ overview.countError }}</p>
          <div v-if="overview.loading && !overview.loaded" role="status" class="grid gap-2">
            <div v-for="i in 4" :key="i" class="h-12 animate-pulse rounded-lg bg-muted" />
          </div>
          <template v-else-if="overview.items.length">
            <button
              v-for="task in overview.items"
              :key="task.id"
              type="button"
              class="grid grid-cols-[auto_1fr_auto] items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors hover:bg-accent"
              @click="viewTask(task.id)"
            >
              <span class="grid size-8 place-items-center rounded-md border bg-muted text-muted-foreground">
                <component :is="typeIcon(task)" :stroke-width="1.75" class="size-4" />
              </span>
              <span class="grid min-w-0 gap-0.5">
                <strong class="truncate text-[13px] font-medium">{{ task.summary || TASK_TYPES[task.type] || '任务记录' }}</strong>
                <small class="text-[11px] text-muted-foreground">{{ TASK_TYPES[task.type] || task.type }} · {{ new Date(task.createdAt ?? '').toLocaleString('zh-CN', { hour12: false }) }}</small>
              </span>
              <span class="flex items-center gap-2">
                <StatusBadge :kind="taskKind(task)">{{ { queued: '排队中', running: '进行中', succeeded: '成功', partial: '部分成功', failed: '失败', interrupted: '已中断' }[task.status] ?? task.status }}</StatusBadge>
                <small class="hidden text-[11px] tabular-nums text-muted-foreground sm:block">{{ taskDuration(task) }}</small>
              </span>
            </button>
          </template>
          <EmptyBlock v-else-if="overview.loaded" title="还没有任务记录" description="图片生成、账号授权、额度刷新及 API 请求会记录在这里。">
            <template #cta>
              <Button size="sm" variant="outline" @click="shell.tab = 'image'">前往图片生成</Button>
            </template>
          </EmptyBlock>
        </CardContent>
      </Card>

      <div class="grid content-start gap-4">
        <!-- API connection -->
        <Card class="rounded-xl">
          <CardHeader class="px-5 pt-4"><CardTitle class="text-[14px] font-semibold">API 接入</CardTitle></CardHeader>
          <CardContent class="grid gap-2.5 px-5 pb-5">
            <p class="text-[12px] leading-5 text-muted-foreground">将以下地址填入 Cherry Studio 等客户端。</p>
            <span class="text-[12px] font-medium text-muted-foreground">OpenAI 兼容 Base URL</span>
            <CopyField :value="apiBaseUrl" copy-id="overview-url" label="复制地址" />
            <p class="text-[12px] leading-5 text-muted-foreground">API Key 请在「API 接入」中创建和管理。</p>
            <div class="flex gap-2">
              <Button size="sm" variant="outline" @click="shell.tab = 'api'">管理 API Key</Button>
              <Button size="sm" variant="outline" @click="shell.tab = 'api'">接入说明</Button>
            </div>
          </CardContent>
        </Card>

        <!-- Attention list -->
        <Card class="rounded-xl">
          <CardHeader class="px-5 pt-4"><CardTitle class="text-[14px] font-semibold">待处理事项</CardTitle></CardHeader>
          <CardContent class="grid gap-2.5 px-5 pb-5">
            <div v-if="health.error" role="alert" class="rounded-lg border border-status-warning-line bg-status-warning-bg px-3 py-2.5">
              <strong class="text-[12px] font-semibold text-status-warning">服务连接异常</strong>
              <p class="mt-0.5 text-[12px] leading-5 text-muted-foreground">{{ health.error }}</p>
              <Button size="sm" variant="outline" class="mt-1.5" @click="shell.tab = 'settings'">查看运行设置</Button>
            </div>
            <div v-if="firstUse" class="rounded-lg border bg-muted/60 px-3 py-2.5">
              <strong class="text-[12px] font-semibold">尚未导入账号</strong>
              <p class="mt-0.5 text-[12px] leading-5 text-muted-foreground">添加账号后可查询额度并使用接口。</p>
              <Button size="sm" variant="outline" class="mt-1.5" @click="shell.tab = 'accounts'">添加账号</Button>
            </div>
            <div v-if="online && hasAccounts && !ready" role="alert" class="rounded-lg border border-status-warning-line bg-status-warning-bg px-3 py-2.5">
              <strong class="text-[12px] font-semibold text-status-warning">暂无可用账号</strong>
              <p class="mt-0.5 text-[12px] leading-5 text-muted-foreground">后端已连接，请检查账号状态及可用额度。</p>
              <Button size="sm" variant="outline" class="mt-1.5" @click="shell.tab = 'accounts'">检查账号池</Button>
            </div>
            <div v-if="online && attentionCount > 0" role="alert" class="rounded-lg border border-status-warning-line bg-status-warning-bg px-3 py-2.5">
              <strong class="text-[12px] font-semibold text-status-warning">{{ number(attentionCount) }} 个账号需要关注</strong>
              <p class="mt-0.5 text-[12px] leading-5 text-muted-foreground">限流 {{ number(acc.limited ?? 0) }} · 异常 {{ number(acc.abnormal ?? 0) }} · 已禁用 {{ number(acc.disabled ?? 0) }}</p>
              <Button size="sm" variant="outline" class="mt-1.5" @click="shell.tab = 'accounts'">查看账号</Button>
            </div>
            <div v-if="online && hasAccounts && Number(acc.total_quota) === 0" role="alert" class="rounded-lg border border-status-warning-line bg-status-warning-bg px-3 py-2.5">
              <strong class="text-[12px] font-semibold text-status-warning">额度需要确认</strong>
              <p class="mt-0.5 text-[12px] leading-5 text-muted-foreground">查询结果为 0，请核对查询是否成功、代理连接和账号权限。</p>
              <Button size="sm" variant="outline" class="mt-1.5" @click="shell.tab = 'accounts'">检查代理与额度</Button>
            </div>
            <div v-if="recentIssues.length" role="alert" class="rounded-lg border border-status-warning-line bg-status-warning-bg px-3 py-2.5">
              <strong class="text-[12px] font-semibold text-status-warning">最近任务有待核对结果</strong>
              <p class="mt-0.5 text-[12px] leading-5 text-muted-foreground">最近 5 条记录中有 {{ recentIssues.length }} 条失败、部分成功或结果未知的任务。</p>
              <Button size="sm" variant="outline" class="mt-1.5" @click="viewTask(recentIssues[0].id)">查看任务详情</Button>
            </div>
            <div v-if="online && ready && !attentionCount && Number(acc.total_quota) > 0 && !recentIssues.length" class="rounded-lg border border-status-success-line bg-status-success-bg px-3 py-2.5">
              <strong class="text-[12px] font-semibold text-status-success">账号池暂无异常</strong>
              <p class="mt-0.5 text-[12px] leading-5 text-muted-foreground">任务与额度以最近查询结果为准。</p>
            </div>
            <div v-if="!online && !health.error" role="status" class="rounded-lg border bg-muted/60 px-3 py-2.5">
              <strong class="text-[12px] font-semibold">正在检查服务状态</strong>
              <p class="mt-0.5 text-[12px] leading-5 text-muted-foreground">连接后会显示账号池需要处理的事项。</p>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>

    <div class="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-[12px] text-muted-foreground">
      <span>{{ online ? `后端累计调用：成功 ${number(acc.total_success)} · 失败 ${number(acc.total_fail)}` : '后端调用统计暂不可用' }}</span>
      <small>服务状态每 15 秒检查 · 任务每 5 秒更新</small>
    </div>

    <ConfirmDialog
      v-model:open="confirmQuota"
      title="刷新全部账号额度"
      :description="`确定刷新全部 ${refreshAllCount()} 个账号的额度？这会向上游发起网络请求。`"
      confirm-label="开始刷新"
      :busy="accounts.doing"
      @confirm="confirmRefreshAll()"
    />
  </div>
</template>