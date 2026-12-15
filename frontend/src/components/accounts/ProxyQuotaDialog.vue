<script setup lang="ts">
import { ref } from 'vue'
import { Check } from 'lucide-vue-next'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import { useCopyFeedback } from '@/composables/useClipboard'
import { ZERO_QUOTA_PROMPT } from '@/lib/tasks'
import { accounts, refreshAllAccounts, refreshAllCount } from '@/stores/accounts'
import { loadProxy, proxy, saveProxy, testProxy } from '@/stores/proxy'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ 'update:open': [value: boolean] }>()

const { copiedId, copy } = useCopyFeedback()

const confirmRefreshAll = ref(false)

/** Draft edits clear the previous test result, like the legacy onChange. */
function onDraftInput(value: string | number) {
  proxy.draft = String(value)
  proxy.test = null
}

async function confirmRefreshAllQuota() {
  confirmRefreshAll.value = false
  await refreshAllAccounts()
}
</script>

<template>
  <Dialog :open="props.open" @update:open="emit('update:open', $event)">
    <DialogContent>
      <DialogHeader>
        <DialogTitle>代理与额度</DialogTitle>
        <DialogDescription class="sr-only">配置号池全局代理地址，测试连通性并刷新账号额度。</DialogDescription>
      </DialogHeader>

      <div class="grid gap-3">
        <p class="text-[12px] leading-5 text-muted-foreground">
          如果导入成功却显示额度 0，优先确认 chatgpt.com 能通过代理访问；仅登录成功不等于额度查询成功。请填写你本机实际使用的代理地址，常见端口有 7890、7897、10809（不是统一固定值）。
        </p>

        <div class="flex flex-wrap items-center gap-2">
          <Input
            :model-value="proxy.draft"
            placeholder="例如 http://127.0.0.1:7897"
            aria-label="号池全局代理地址"
            autocomplete="off"
            class="min-w-[220px] flex-1 font-mono text-[12px]"
            @update:model-value="onDraftInput"
          />
          <Button size="sm" variant="outline" :disabled="proxy.busy" @click="testProxy()">
            {{ proxy.busy ? '处理中…' : '测试代理连通性' }}
          </Button>
          <Button size="sm" :disabled="proxy.busy" @click="saveProxy()">保存全局代理</Button>
          <Button size="sm" variant="outline" :disabled="proxy.busy" @click="loadProxy()">读取配置</Button>
        </div>

        <p class="text-[12px] leading-5 text-muted-foreground">
          {{
            proxy.hasCredentials
              ? '当前代理含认证信息，界面不会显示；如需修改，请输入新的无账号密码代理地址。'
              : proxy.configured
                ? '当前已配置全局代理。可先测试，再刷新额度。'
                : '当前未配置全局代理；不需要代理的网络可保持为空。'
          }}
        </p>

        <div
          v-if="proxy.test?.ok"
          role="status"
          class="rounded-lg border border-status-info-line bg-status-info-bg px-3 py-2 text-[12px] text-status-info"
        >
          代理测试通过：HTTP {{ proxy.test.status }}，{{ proxy.test.latency_ms }} ms（仅代表网络连通，不保证额度）
        </div>
        <Alert v-else-if="proxy.test" variant="destructive" class="px-3 py-2">
          <AlertDescription class="text-[12px]">代理测试未通过：{{ proxy.test.error || '连接失败' }}</AlertDescription>
        </Alert>

        <Alert v-if="proxy.error" variant="destructive" class="px-3 py-2">
          <AlertDescription class="text-[12px]">{{ proxy.error }}</AlertDescription>
        </Alert>
        <p
          v-if="proxy.message"
          role="status"
          class="rounded-lg border border-status-info-line bg-status-info-bg px-3 py-2 text-[12px] text-status-info"
        >
          {{ proxy.message }}
        </p>

        <div class="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            :disabled="accounts.doing || !accounts.items.length"
            @click="confirmRefreshAll = true"
          >
            {{ accounts.doing ? '正在刷新…' : '全部刷新额度' }}
          </Button>
          <Button size="sm" variant="outline" :disabled="accounts.doing" @click="copy(ZERO_QUOTA_PROMPT, 'zero-quota')">
            <Check v-if="copiedId === 'zero-quota'" :stroke-width="2" class="size-3.5" />
            {{ copiedId === 'zero-quota' ? '已复制' : '复制排查说明' }}
          </Button>
        </div>

        <p class="text-[12px] leading-5 text-muted-foreground">
          不会伪造或手工修改额度；刷新后仍为 0 时，请排查代理规则、账号权限及上游服务。代理软件必须持续运行。
        </p>
      </div>

      <ConfirmDialog
        v-model:open="confirmRefreshAll"
        title="刷新全部账号额度"
        :description="`确定刷新全部 ${refreshAllCount()} 个账号的额度？这会向上游发起网络请求。`"
        confirm-label="开始刷新"
        :busy="accounts.doing"
        @confirm="confirmRefreshAllQuota()"
      />
    </DialogContent>
  </Dialog>
</template>