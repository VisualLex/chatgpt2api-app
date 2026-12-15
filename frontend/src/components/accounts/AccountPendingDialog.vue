<script setup lang="ts">
import { computed, ref } from 'vue'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import EmptyBlock from '@/components/EmptyBlock.vue'
import StatusBadge from '@/components/StatusBadge.vue'
import { credentials, authenticateAllCredentials, authenticateCredential, deleteCredential } from '@/stores/credentials'
import type { CredentialItem } from '@/lib/types'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ 'update:open': [value: boolean] }>()

/** Legacy credentialFeedback summary wording (dashboard.js 1231-1239). */
function feedbackText(feedback: Record<string, any>): string {
  if (feedback.succeeded !== undefined) {
    const skipped = (feedback.poolSkipped || 0) + (feedback.enrolled?.skipped || 0) + (feedback.duplicates || 0)
    if (feedback.total > 0 && feedback.succeeded === 0 && feedback.failed === 0 && skipped) {
      return `全部账号（共 ${feedback.total} 个）均已在号池中（状态正常）或已重复，已自动跳过，无需重复导入。`
    }
    return (
      `完成：成功授权并入池 ${feedback.succeeded || 0} 个账号（新增 ${feedback.enrolled?.added || 0}，刷新 ${feedback.enrolled?.refreshed || 0}` +
      `${skipped ? `，重复跳过 ${skipped}` : ''}）；失败 ${feedback.failed || 0} 个。`
    )
  }
  return `加密暂存 ${feedback.added || 0} 条；重复跳过 ${feedback.skipped || 0} 条；格式错误 ${feedback.invalid || 0} 行。`
}

const deleteTarget = ref<CredentialItem | null>(null)
const deleteTargetOpen = computed({
  get: () => !!deleteTarget.value,
  set: value => {
    if (!value) deleteTarget.value = null
  },
})

async function confirmDeleteCredential() {
  const item = deleteTarget.value
  deleteTarget.value = null
  if (item) await deleteCredential(item)
}
</script>

<template>
  <Dialog :open="props.open" @update:open="emit('update:open', $event)">
    <DialogContent class="sm:max-w-3xl max-h-[85dvh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>待授权记录（{{ credentials.items.length }}）</DialogTitle>
        <DialogDescription class="sr-only">本机加密暂存、尚未成功授权入池的账号。</DialogDescription>
      </DialogHeader>

      <div class="grid gap-3">
        <p class="text-[12px] leading-5 text-muted-foreground">
          此处显示本机加密暂存、尚未成功授权入池的账号，密码和 2FA 密钥不会回显。
        </p>

        <p
          v-if="credentials.busy"
          role="status"
          class="rounded-lg border bg-muted/60 px-3 py-2 text-[12px]"
        >
          正在登录并换取 Token，请稍候。关闭弹窗不影响任务执行。
        </p>

        <div class="flex flex-wrap items-center justify-between gap-2">
          <h4 class="text-[14px] font-semibold">本地待授权记录（{{ credentials.items.length }}）</h4>
          <Button
            v-if="credentials.items.length"
            size="sm"
            variant="outline"
            :disabled="credentials.busy"
            @click="authenticateAllCredentials()"
          >
            {{ credentials.busy ? '处理中…' : '全部授权入池' }}
          </Button>
        </div>

        <div v-if="credentials.items.length" class="overflow-x-auto">
          <Table class="text-[13px]">
            <TableHeader>
              <TableRow>
                <TableHead>邮箱</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow v-for="item in credentials.items.slice(0, 300)" :key="item.id">
                <TableCell>
                  <strong class="block text-[13px] font-medium">{{ item.email || '—' }}</strong>
                  <small v-if="item.lastError" class="block text-[12px] text-status-danger">{{ item.lastError }}</small>
                </TableCell>
                <TableCell>
                  <StatusBadge :kind="item.state === 'auth_failed' ? 'danger' : 'warning'">
                    {{ item.state === 'auth_failed' ? '授权失败' : '待授权' }}
                  </StatusBadge>
                </TableCell>
                <TableCell>
                  <div class="flex items-center justify-end gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      :disabled="credentials.busy"
                      @click="authenticateCredential(item)"
                    >
                      授权入池
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      class="border-status-danger-line text-status-danger"
                      :disabled="credentials.busy"
                      @click="deleteTarget = item"
                    >
                      删除
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>

        <EmptyBlock v-else title="没有待授权记录。" description="成功授权的账号已进入「可用 Token 号池」。密码及第三字段不会在页面中回显。" />

        <Alert v-if="credentials.error" variant="destructive" class="px-3 py-2">
          <AlertDescription class="text-[12px]">{{ credentials.error }}</AlertDescription>
        </Alert>
        <div
          v-if="credentials.feedback"
          role="status"
          class="rounded-lg border border-status-info-line bg-status-info-bg px-3 py-2 text-[12px] text-status-info"
        >
          <p>{{ feedbackText(credentials.feedback) }}</p>
          <ul v-if="Array.isArray(credentials.feedback.errors) && credentials.feedback.errors.length" class="mt-1 grid gap-0.5">
            <li v-for="(item, index) in credentials.feedback.errors" :key="index">第 {{ item.line }} 行：{{ item.reason }}</li>
          </ul>
          <ul v-if="Array.isArray(credentials.feedback.failures) && credentials.feedback.failures.length" class="mt-1 grid gap-0.5">
            <li v-for="(item, index) in credentials.feedback.failures" :key="index">{{ item.email }}：{{ item.error }}</li>
          </ul>
        </div>
      </div>

      <ConfirmDialog
        v-model:open="deleteTargetOpen"
        title="删除暂存记录"
        :description="`确认删除 ${deleteTarget?.email || '该账号'} 的本地加密暂存记录？`"
        confirm-label="确认删除"
        destructive
        :busy="credentials.busy"
        @confirm="confirmDeleteCredential()"
      />
    </DialogContent>
  </Dialog>
</template>