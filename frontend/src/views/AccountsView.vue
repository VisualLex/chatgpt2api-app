<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Check, Minus, Plus, RefreshCw, Trash2 } from 'lucide-vue-next'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import EmptyBlock from '@/components/EmptyBlock.vue'
import PageHeader from '@/components/PageHeader.vue'
import StatusBadge from '@/components/StatusBadge.vue'
import AccountImportDialog from '@/components/accounts/AccountImportDialog.vue'
import AccountPendingDialog from '@/components/accounts/AccountPendingDialog.vue'
import ProxyQuotaDialog from '@/components/accounts/ProxyQuotaDialog.vue'
import { accountToken, maskToken, number } from '@/lib/format'
import type { AccountItem } from '@/lib/types'
import {
  accountKind,
  accountPageCount,
  accountPageNumbers,
  accountPageStart,
  accountStatuses,
  accounts,
  allPageSelected,
  changeAccountPage,
  clearAccountSelection,
  currentAccountPage,
  deleteAccount,
  filteredAccounts,
  listAccounts,
  refreshAccount,
  refreshAllAccounts,
  refreshAllCount,
  refreshSelectedAccounts,
  reloginSelectedAccounts,
  selectAccount,
  selectPage,
  selectedAccountRefs,
  setAccountPageSize,
  setAccountStatusFilter,
  somePageSelected,
  visibleAccounts,
  visibleAccountRefs,
  removeAccountRefs,
} from '@/stores/accounts'
import { credentials, listCredentials } from '@/stores/credentials'
import { loadProxy } from '@/stores/proxy'

onMounted(() => {
  void listAccounts({ silent: accounts.loaded })
  void listCredentials()
  void loadProxy()
})

const accountDialog = ref<'' | 'import' | 'pending' | 'proxy'>('')

const allQuotaZero = computed(
  () => accounts.loaded && accounts.items.length > 0 && accounts.items.every(a => Number(a?.quota ?? a?.image_quota ?? 0) === 0),
)

function refreshList() {
  void listAccounts()
  void listCredentials()
}

/** Header checkbox: reka-ui Checkbox takes 'indeterminate' through modelValue. */
const headerCheckboxValue = computed(() => (allPageSelected.value ? true : somePageSelected.value ? 'indeterminate' : false))

function onHeaderToggle(value: boolean | 'indeterminate') {
  selectPage(value === true)
}

// Confirmations live here, like the legacy window.confirm calls.
const confirmDeleteSelected = ref(false)
const confirmRefreshSelected = ref(false)
const confirmReloginSelected = ref(false)
const confirmRefreshAll = ref(false)
const deleteTarget = ref<AccountItem | null>(null)
const deleteTargetOpen = computed({
  get: () => !!deleteTarget.value,
  set: value => {
    if (!value) deleteTarget.value = null
  },
})

async function confirmDeleteSelectedAccounts() {
  confirmDeleteSelected.value = false
  await removeAccountRefs([...selectedAccountRefs.value], true)
}

async function confirmRefreshSelectedAccounts() {
  confirmRefreshSelected.value = false
  await refreshSelectedAccounts()
}

async function confirmReloginSelectedAccounts() {
  confirmReloginSelected.value = false
  await reloginSelectedAccounts()
}

async function confirmRefreshAllQuota() {
  confirmRefreshAll.value = false
  await refreshAllAccounts()
}

async function confirmDeleteOne() {
  const item = deleteTarget.value
  deleteTarget.value = null
  if (item) await deleteAccount(item)
}
</script>

<template>
  <div class="grid gap-4">
    <PageHeader title="账号池管理" description="本机管理已启用 · 无需管理员密码 · 仅导入你有权使用的账号。">
      <template #actions>
        <Button @click="accountDialog = 'import'">
          <Plus :stroke-width="2" class="size-4" />
          导入账号
        </Button>
        <Button size="sm" variant="outline" @click="accountDialog = 'pending'">待授权记录（{{ credentials.items.length }}）</Button>
        <Button size="sm" variant="outline" @click="accountDialog = 'proxy'">代理与额度</Button>
        <Button size="sm" variant="outline" :disabled="accounts.loading || accounts.doing" @click="refreshList()">
          {{ accounts.loading ? '加载中…' : '刷新账号列表' }}
        </Button>
      </template>
    </PageHeader>

    <!-- Quota-zero notice -->
    <div
      v-if="allQuotaZero"
      role="alert"
      class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-status-warning-line bg-status-warning-bg px-3 py-2 text-[12px] text-status-warning"
    >
      <span>当前所有账号的额度均显示为 0，请检查网络、代理及账号权限。</span>
      <Button size="sm" variant="outline" @click="accountDialog = 'proxy'">检查代理与额度</Button>
    </div>

    <Alert v-if="accounts.error" variant="destructive">
      <AlertDescription class="text-[12px]">{{ accounts.error }}</AlertDescription>
    </Alert>
    <p v-if="accounts.message" role="status" class="rounded-lg border border-status-info-line bg-status-info-bg px-3 py-2 text-[12px] text-status-info">
      {{ accounts.message }}
    </p>

    <!-- Background authorization progress -->
    <div
      v-if="credentials.busy && accountDialog !== 'import' && accountDialog !== 'pending'"
      role="status"
      class="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/60 px-3 py-2 text-[12px]"
    >
      <span>账号授权正在后台执行…</span>
      <Button size="sm" variant="outline" @click="accountDialog = 'pending'">查看进度</Button>
    </div>

    <Card class="rounded-xl">
      <CardHeader class="flex-row flex-wrap items-end justify-between space-y-0 px-5 pt-4">
        <CardTitle class="text-[14px] font-semibold">可用 Token 号池（{{ accounts.items.length }}）</CardTitle>
        <div class="flex flex-wrap items-end gap-2">
          <div class="grid gap-1">
            <Label class="text-[12px] font-medium text-muted-foreground">账号状态</Label>
            <Select
              :model-value="accounts.statusFilter || '__all__'"
              :disabled="accounts.doing || accounts.loading"
              @update:model-value="setAccountStatusFilter($event === '__all__' ? '' : String($event))"
            >
              <SelectTrigger size="sm" class="h-8 w-[140px] text-[12px]">
                <SelectValue placeholder="全部状态" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">全部状态</SelectItem>
                <SelectItem v-for="status in accountStatuses" :key="status" :value="status">{{ status }}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button
            size="sm"
            variant="outline"
            class="border-status-danger-line text-status-danger"
            :disabled="accounts.doing || accounts.loading || !selectedAccountRefs.length"
            @click="confirmDeleteSelected = true"
          >
            批量删除（{{ selectedAccountRefs.length }}）
          </Button>
          <Button
            size="sm"
            variant="outline"
            :disabled="accounts.doing || accounts.loading || !selectedAccountRefs.length || selectedAccountRefs.length > 200"
            @click="confirmRefreshSelected = true"
          >
            刷新选中（{{ selectedAccountRefs.length }}）
          </Button>
          <Button
            size="sm"
            variant="outline"
            :disabled="accounts.doing || accounts.loading || !selectedAccountRefs.length || selectedAccountRefs.length > 200"
            @click="confirmReloginSelected = true"
          >
            重新登录选中（{{ selectedAccountRefs.length }}）
          </Button>
          <Button
            size="sm"
            variant="outline"
            :disabled="accounts.doing || !accounts.items.length"
            @click="confirmRefreshAll = true"
          >
            刷新全部额度
          </Button>
        </div>
      </CardHeader>
      <CardContent class="grid gap-3 px-5 pb-5">
        <!-- Selection bar -->
        <div v-if="selectedAccountRefs.length" class="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/60 px-3 py-2 text-[12px]">
          <span role="status">
            已选 {{ selectedAccountRefs.length }} 个账号（跨页、跨筛选保留）{{
              selectedAccountRefs.length > 200 ? '；刷新和重新登录单次最多 200 个，请减少选择。' : ''
            }}
          </span>
          <Button size="sm" variant="ghost" :disabled="accounts.doing || accounts.loading" @click="clearAccountSelection()">清空选择</Button>
        </div>

        <!-- Loading skeleton -->
        <div v-if="accounts.loading && !accounts.loaded" role="status" class="grid gap-2">
          <div v-for="i in 4" :key="i" class="h-12 animate-pulse rounded-lg bg-muted" />
        </div>

        <!-- Account table -->
        <div v-else-if="filteredAccounts.length" class="overflow-x-auto">
          <Table class="text-[13px]">
            <TableHeader>
              <TableRow>
                <TableHead class="w-10">
                  <Checkbox
                    :model-value="headerCheckboxValue"
                    aria-label="选择本页全部账号"
                    title="仅选择或取消选择当前页"
                    :disabled="accounts.doing || accounts.loading || !visibleAccountRefs.length"
                    @update:model-value="onHeaderToggle"
                  >
                    <Minus v-if="headerCheckboxValue === 'indeterminate'" class="size-3.5" />
                    <Check v-else class="size-3.5" />
                  </Checkbox>
                </TableHead>
                <TableHead>账号</TableHead>
                <TableHead>类型</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>剩余额度</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow
                v-for="(a, i) in visibleAccounts"
                :key="accountToken(a) || i"
                :class="accounts.selection.has(accountToken(a)) ? 'bg-accent/60' : ''"
              >
                <TableCell>
                  <Checkbox
                    :model-value="accounts.selection.has(accountToken(a))"
                    :aria-label="`选择账号 ${a?.email || a?.name || '账号 ' + (accountPageStart + i + 1)}`"
                    :disabled="accounts.doing || accounts.loading || !accountToken(a)"
                    @update:model-value="selectAccount(accountToken(a), $event === true)"
                  />
                </TableCell>
                <TableCell>
                  <strong class="block text-[13px] font-medium">{{ a?.email || a?.name || '账号 ' + (accountPageStart + i + 1) }}</strong>
                  <small class="font-mono text-[12px] tabular-nums text-muted-foreground">{{ maskToken(accountToken(a)) }}</small>
                </TableCell>
                <TableCell>{{ a?.type || a?.plan || '—' }}</TableCell>
                <TableCell>
                  <StatusBadge :kind="accountKind(a)">{{ String(a?.status || '—') }}</StatusBadge>
                </TableCell>
                <TableCell>
                  <span class="font-mono text-[12px] tabular-nums">{{ number(a?.quota ?? a?.image_quota) }}</span>
                  <small v-if="Number(a?.quota ?? a?.image_quota ?? 0) === 0" class="block text-[12px] text-muted-foreground">
                    {{ a?.quota_check_failed ? '最近查询失败' : '请核对网络/额度' }}
                  </small>
                </TableCell>
                <TableCell>
                  <div class="flex items-center justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      class="text-muted-foreground"
                      title="检测"
                      aria-label="检测"
                      :disabled="accounts.doing || accounts.loading"
                      @click="refreshAccount(a)"
                    >
                      <RefreshCw :stroke-width="1.75" class="size-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      class="text-muted-foreground hover:text-status-danger"
                      title="删除"
                      aria-label="删除"
                      :disabled="accounts.doing || accounts.loading"
                      @click="deleteTarget = a"
                    >
                      <Trash2 :stroke-width="1.75" class="size-3.5" />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>

        <EmptyBlock v-else :title="accounts.statusFilter ? '没有符合当前状态的账号。' : '暂无账号，或尚未刷新列表。'" />

        <!-- Pagination -->
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-[12px] text-muted-foreground">
            共 {{ filteredAccounts.length }} 个账号{{ accounts.statusFilter ? `（全部 ${accounts.items.length} 个）` : '' }} ·
            {{ filteredAccounts.length ? accountPageStart + 1 : 0 }}–{{ Math.min(accountPageStart + accounts.pageSize, filteredAccounts.length) }} 条
          </span>
          <div class="flex flex-wrap items-center gap-1.5">
            <Label class="text-[12px] font-medium text-muted-foreground">每页</Label>
            <Select
              :model-value="String(accounts.pageSize)"
              :disabled="accounts.doing || accounts.loading"
              @update:model-value="setAccountPageSize(Number($event))"
            >
              <SelectTrigger size="sm" class="h-8 w-[84px] text-[12px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem v-for="size in [10, 20, 50, 100]" :key="size" :value="String(size)">{{ size }} 条</SelectItem>
              </SelectContent>
            </Select>
            <Button
              size="sm"
              variant="outline"
              :disabled="accounts.doing || accounts.loading || currentAccountPage <= 1"
              @click="changeAccountPage(currentAccountPage - 1)"
            >
              上一页
            </Button>
            <nav aria-label="号池分页" class="flex items-center gap-1">
              <template v-for="(page, i) in accountPageNumbers" :key="page">
                <span v-if="i > 0 && page - accountPageNumbers[i - 1] > 1" aria-hidden="true" class="px-1 text-[12px] text-muted-foreground">…</span>
                <Button
                  size="sm"
                  :variant="page === currentAccountPage ? 'default' : 'outline'"
                  class="w-8 px-0"
                  :aria-label="`第 ${page} 页`"
                  :aria-current="page === currentAccountPage ? 'page' : undefined"
                  :disabled="accounts.doing || accounts.loading"
                  @click="changeAccountPage(page)"
                >
                  {{ page }}
                </Button>
              </template>
            </nav>
            <Button
              size="sm"
              variant="outline"
              :disabled="accounts.doing || accounts.loading || currentAccountPage >= accountPageCount"
              @click="changeAccountPage(currentAccountPage + 1)"
            >
              下一页
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>

    <!-- Dialogs -->
    <AccountImportDialog :open="accountDialog === 'import'" @update:open="accountDialog = $event ? 'import' : ''" />
    <AccountPendingDialog :open="accountDialog === 'pending'" @update:open="accountDialog = $event ? 'pending' : ''" />
    <ProxyQuotaDialog :open="accountDialog === 'proxy'" @update:open="accountDialog = $event ? 'proxy' : ''" />

    <!-- Confirmations (legacy window.confirm copy) -->
    <ConfirmDialog
      v-model:open="confirmDeleteSelected"
      title="批量删除账号"
      :description="`确认从号池中删除已选的 ${selectedAccountRefs.length} 个账号？包含其他分页及当前筛选外勾选的账号。此操作无法撤销，请确认已备份需要保留的凭据。`"
      confirm-label="确认删除"
      destructive
      :busy="accounts.doing"
      @confirm="confirmDeleteSelectedAccounts()"
    />
    <ConfirmDialog
      v-model:open="confirmRefreshSelected"
      title="刷新选中账号额度"
      :description="`确定刷新已选的 ${selectedAccountRefs.length} 个账号的额度？包含其他分页及当前筛选外勾选的账号。这会向上游发起网络请求。`"
      confirm-label="开始刷新"
      :busy="accounts.doing"
      @confirm="confirmRefreshSelectedAccounts()"
    />
    <ConfirmDialog
      v-model:open="confirmReloginSelected"
      title="重新登录选中账号"
      :description="`确定重新登录已选的 ${selectedAccountRefs.length} 个账号？包含其他分页及当前筛选外勾选的账号。将使用已保存的登录资料更新凭证，缺少资料的账号会跳过。`"
      confirm-label="开始重新登录"
      :busy="accounts.doing"
      @confirm="confirmReloginSelectedAccounts()"
    />
    <ConfirmDialog
      v-model:open="confirmRefreshAll"
      title="刷新全部账号额度"
      :description="`确定刷新全部 ${refreshAllCount()} 个账号的额度？这会向上游发起网络请求。`"
      confirm-label="开始刷新"
      :busy="accounts.doing"
      @confirm="confirmRefreshAllQuota()"
    />
    <ConfirmDialog
      v-model:open="deleteTargetOpen"
      title="移除账号"
      :description="`确认移除 ${deleteTarget?.email || '该账号'}？这会从号池中删除该账号。`"
      confirm-label="确认移除"
      destructive
      :busy="accounts.doing"
      @confirm="confirmDeleteOne()"
    />
  </div>
</template>