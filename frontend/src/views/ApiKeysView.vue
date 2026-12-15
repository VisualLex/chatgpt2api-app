<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Check, Eye, EyeOff, KeyRound, RefreshCw, Trash2 } from 'lucide-vue-next'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import CopyField from '@/components/CopyField.vue'
import CustomKeyDialog from '@/components/keys/CustomKeyDialog.vue'
import PageHeader from '@/components/PageHeader.vue'
import StatusBadge from '@/components/StatusBadge.vue'
import { formatKeyDate } from '@/lib/format'
import { useCopyFeedback } from '@/composables/useClipboard'
import { createUserKey, loadUserKeys, resetUserKey, revokeUserKey, toggleReveal, userKeys } from '@/stores/userKeys'
import { health } from '@/stores/health'

const { copiedId, copy } = useCopyFeedback()

const endpoint = computed(() => health.baseUrl + '/v1')

const customKeyTarget = ref<{ id: string; name: string } | null>(null)
const customKeyOpen = computed({
  get: () => !!customKeyTarget.value,
  set: value => {
    if (!value) customKeyTarget.value = null
  },
})
const confirmRevokeId = ref('')
const revokeOpen = computed({
  get: () => !!confirmRevokeId.value,
  set: value => {
    if (!value) confirmRevokeId.value = ''
  },
})

function maskedKey(key: string): string {
  return key.length > 12 ? key.slice(0, 6) + '••••••••' + key.slice(-4) : '••••••••'
}

async function create() {
  const key = await createUserKey()
  if (key) await copy(key, 'new-key')
}

async function reset(id: string | number | undefined) {
  const key = await resetUserKey(id ?? '')
  if (key) await copy(key, 'new-key')
}

async function setCustom(value: string) {
  const target = customKeyTarget.value
  if (!target) return
  const key = await resetUserKey(target.id, value || null)
  if (key) await copy(key, 'new-key')
}

async function revoke() {
  const id = confirmRevokeId.value
  confirmRevokeId.value = ''
  await revokeUserKey(id)
}

onMounted(() => {
  if (!userKeys.loaded) void loadUserKeys()
})
</script>

<template>
  <div class="grid gap-4">
    <PageHeader title="通用 API 接入" description="本机 OpenAI 兼容客户端可以通过独立 API Key 连接本服务。" />

    <Card class="rounded-xl">
      <CardHeader class="px-5 pt-4"><CardTitle class="text-[14px] font-semibold">第三方软件连接参数</CardTitle></CardHeader>
      <CardContent class="grid gap-2.5 px-5 pb-5">
        <p class="text-[12px] leading-5 text-muted-foreground">推荐只连接本机软件。远程机器需要自行配置认证、HTTPS 反向代理和访问限制。</p>
        <Label class="text-[12px] font-medium text-muted-foreground">OpenAI 兼容 API Base URL</Label>
        <CopyField :value="endpoint" copy-id="base-url" label="复制 URL" />
        <Label class="text-[12px] font-medium text-muted-foreground">认证方式</Label>
        <code class="rounded-md border bg-muted px-2.5 py-1.5 font-mono text-[12px]">Authorization: Bearer &lt;你创建的用户 API Key&gt;</code>
        <Label class="text-[12px] font-medium text-muted-foreground">可用接口</Label>
        <code class="whitespace-pre rounded-md border bg-muted px-2.5 py-1.5 font-mono text-[12px]">GET /v1/models
POST /v1/chat/completions
POST /v1/responses
POST /v1/images/generations
POST /v1/images/edits</code>
        <p class="text-[12px] leading-5 text-muted-foreground">
          可在 Cherry Studio 等软件中将接口地址设为上述 Base URL，填入下方创建的用户密钥；具体兼容性依模型与客户端而定。
        </p>
      </CardContent>
    </Card>

    <Card class="rounded-xl">
      <CardHeader class="px-5 pt-4"><CardTitle class="text-[14px] font-semibold">创建第三方调用 API Key</CardTitle></CardHeader>
      <CardContent class="grid gap-2.5 px-5 pb-5">
        <div class="flex flex-wrap items-center gap-2">
          <Input v-model="userKeys.name" placeholder="名称，例如：Cherry Studio" class="w-[220px]" aria-label="新 API Key 名称" />
          <Input v-model="userKeys.custom" placeholder="自定义密钥（可选，留空自动生成）" class="min-w-[240px] flex-1" aria-label="自定义密钥（可选）" />
          <Button :disabled="userKeys.busy" @click="create()">{{ userKeys.busy ? '处理中…' : '生成用户密钥' }}</Button>
          <Button size="sm" variant="outline" :disabled="userKeys.busy" @click="loadUserKeys()">刷新密钥列表</Button>
        </div>
        <Alert v-if="userKeys.error" variant="destructive">
          <AlertDescription>{{ userKeys.error }}</AlertDescription>
        </Alert>

        <div v-if="userKeys.plain" class="grid gap-2 rounded-xl border border-status-info-line bg-status-info-bg p-3.5">
          <div class="flex items-center gap-2">
            <KeyRound :stroke-width="1.75" class="size-4 text-status-info" />
            <strong class="text-[14px] font-semibold">新 API Key 生成成功！</strong>
          </div>
          <p class="text-[12px] leading-5 text-muted-foreground">
            已自动同步保存在本机密钥库，并在下方表格常驻展示。您可点击直接复制或全选文本：
          </p>
          <Input
            :value="userKeys.plain"
            readonly
            class="font-mono text-[12px]"
            title="点击可全选密钥"
            @click="($event.target as HTMLInputElement).select()"
          />
          <div class="flex flex-wrap gap-2">
            <Button size="sm" :variant="copiedId === 'new-key' ? 'outline' : 'default'" @click="copy(userKeys.plain, 'new-key')">
              <Check v-if="copiedId === 'new-key'" :stroke-width="2" class="size-3.5" />
              {{ copiedId === 'new-key' ? '已复制到剪贴板' : '复制完整密钥' }}
            </Button>
            <Button size="sm" variant="outline" @click="copy('Bearer ' + userKeys.plain, 'new-key-bearer')">
              <Check v-if="copiedId === 'new-key-bearer'" :stroke-width="2" class="size-3.5" />
              {{ copiedId === 'new-key-bearer' ? '已复制 Bearer' : '复制 Bearer 标头' }}
            </Button>
            <Button size="sm" variant="ghost" @click="userKeys.plain = ''">关闭提示</Button>
          </div>
        </div>

        <div v-if="userKeys.items.length" class="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow class="bg-muted/60">
                <TableHead>名称</TableHead>
                <TableHead>API Key（密钥）</TableHead>
                <TableHead>创建时间</TableHead>
                <TableHead>状态</TableHead>
                <TableHead class="text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow v-for="(item, index) in userKeys.items" :key="String(item.id ?? index)">
                <TableCell>
                  <strong class="block text-[13px] font-medium">{{ item.name || '用户密钥' }}</strong>
                  <small v-if="item.id" class="text-[11px] text-muted-foreground">ID: {{ item.id }}</small>
                </TableCell>
                <TableCell>
                  <div v-if="item.key" class="flex flex-wrap items-center gap-1.5">
                    <code
                      class="rounded-md border bg-muted px-2 py-1 font-mono text-[11px]"
                      :title="userKeys.revealed[String(item.id)] ? '点击隐藏' : '点击显示完整明文'"
                    >
                      {{ userKeys.revealed[String(item.id)] ? item.key : maskedKey(item.key) }}
                    </code>
                    <Button
                      size="sm"
                      variant="ghost"
                      class="text-muted-foreground"
                      @click="toggleReveal(String(item.id))"
                    >
                      <Eye v-if="!userKeys.revealed[String(item.id)]" :stroke-width="1.75" class="size-3" />
                      <EyeOff v-else :stroke-width="1.75" class="size-3" />
                      {{ userKeys.revealed[String(item.id)] ? '隐藏' : '显示' }}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      class="text-muted-foreground"
                      @click="copy(item.key, String(item.id))"
                    >
                      <Check v-if="copiedId === String(item.id)" :stroke-width="2" class="size-3" />
                      {{ copiedId === String(item.id) ? '已复制' : '复制' }}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      class="text-muted-foreground"
                      :disabled="userKeys.busy"
                      title="重新生成随机密钥"
                      @click="reset(item.id)"
                    >
                      重置
                    </Button>
                  </div>
                  <div v-else class="flex flex-wrap items-center gap-1.5">
                    <code
                      class="rounded-md border border-status-warning-line bg-status-warning-bg px-2 py-1 font-mono text-[11px] text-status-warning"
                      title="历史旧版本仅存储了不可逆哈希。点击右侧按钮立即生成新明文并复制！"
                    >
                      sk-•••••••• (历史哈希)
                    </code>
                    <Button size="sm" :disabled="userKeys.busy" @click="reset(item.id)">
                      <RefreshCw :stroke-width="1.75" class="size-3" />
                      <Check v-if="copiedId === String(item.id)" :stroke-width="2" class="size-3" />
                      {{ copiedId === String(item.id) ? '已复制新密钥' : '重新生成并复制' }}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      :disabled="userKeys.busy"
                      title="手动设置自定义密钥或填回已知密钥"
                      @click="customKeyTarget = { id: String(item.id), name: String(item.name || '该密钥') }"
                    >
                      设置密钥
                    </Button>
                  </div>
                </TableCell>
                <TableCell class="text-[11px] text-muted-foreground">{{ formatKeyDate(item.created_at) }}</TableCell>
                <TableCell>
                  <StatusBadge :kind="item.enabled === false ? 'warning' : 'success'">
                    {{ item.enabled === false ? '已禁用' : '可用' }}
                  </StatusBadge>
                </TableCell>
                <TableCell class="text-right">
                  <Button
                    size="icon"
                    variant="ghost"
                    class="text-muted-foreground hover:text-status-danger"
                    :disabled="userKeys.busy"
                    title="吊销"
                    aria-label="吊销"
                    @click="confirmRevokeId = String(item.id)"
                  >
                    <Trash2 :stroke-width="1.75" class="size-3.5" />
                  </Button>
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
        <p v-else class="text-[12px] leading-5 text-muted-foreground">尚未创建第三方 API Key。管理页面本身不需要密钥。</p>
      </CardContent>
    </Card>

    <Card class="rounded-xl">
      <CardHeader class="px-5 pt-4"><CardTitle class="text-[14px] font-semibold">独立接口服务</CardTitle></CardHeader>
      <CardContent class="px-5 pb-5">
        <p class="max-w-[80ch] text-[12px] leading-5 text-muted-foreground">
          在第三方客户端填入上方 Base URL 和用户 API Key。管理页面的登录口令仅用于本机会话，不能作为 API Key 使用。
        </p>
      </CardContent>
    </Card>

    <CustomKeyDialog
      v-model:open="customKeyOpen"
      :name="customKeyTarget?.name ?? ''"
      @confirm="setCustom($event)"
    />

    <ConfirmDialog
      v-model:open="revokeOpen"
      title="吊销 API Key"
      description="确认吊销这个 API Key？使用它的第三方软件会立即无法调用。"
      confirm-label="吊销"
      destructive
      :busy="userKeys.busy"
      @confirm="revoke()"
    />
  </div>
</template>