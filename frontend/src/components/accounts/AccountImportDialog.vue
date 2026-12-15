<script setup lang="ts">
import { ref } from 'vue'
import { ClipboardList } from 'lucide-vue-next'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { accounts, addAccount, listAccounts } from '@/stores/accounts'
import { credentials, importAndAuthenticate, importCredentialLines, listCredentials, loadCredentialFile } from '@/stores/credentials'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ 'update:open': [value: boolean] }>()

const importMode = ref<'token' | 'email'>('token')
const newToken = ref('')
const fileInput = ref<HTMLInputElement | null>(null)
const fileName = ref('')

const CREDENTIAL_PLACEHOLDER = 'first@example.com----your-password----2fa-secret\nsecond@example.com----your-password----2fa-secret'

const FORMAT_GUIDE: { badge: string; tone: 'accent' | 'muted'; code: string; note: string }[] = [
  {
    badge: '格式 1 标准三字段',
    tone: 'accent',
    code: '邮箱----密码----2FA密钥',
    note: '（自动通过 OAuth + TOTP 登录换取 Token 加入号池）',
  },
  {
    badge: '格式 2 卡密带邮箱链接',
    tone: 'accent',
    code: '邮箱----密码----2FA密钥----https://mail.xxx.store/...',
    note: '（第四字段为网页邮箱/接码链接，系统自动识别并使用前三项自动登录）',
  },
  {
    badge: '格式 3 带已生成 Token',
    tone: 'accent',
    code: '邮箱----密码----2FA密钥----eyJhbGci...',
    note: '（第四字段为有效 access_token 时优先直接复用入池，过期会自动重新登录）',
  },
  {
    badge: '文本文件导入',
    tone: 'muted',
    code: '',
    note: '点击下方「选择账号文本文件（.txt）」可直接选择包含上述格式的本地 txt 文件，自动加载入框。',
  },
]

/** Legacy credentialFeedback summary wording (dashboard.js 1201-1210). */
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

async function submitToken() {
  await addAccount(newToken.value)
  if (!accounts.error) newToken.value = ''
}

function pickFile() {
  fileInput.value?.click()
}

async function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  fileName.value = file?.name ?? ''
  await loadCredentialFile(file)
  input.value = ''
}

function clearInput() {
  credentials.text = ''
  credentials.feedback = null
  credentials.error = ''
}

function refreshLists() {
  void listCredentials()
  void listAccounts()
}
</script>

<template>
  <Dialog :open="props.open" @update:open="emit('update:open', $event)">
    <DialogContent class="sm:max-w-3xl max-h-[85dvh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>导入账号</DialogTitle>
        <DialogDescription class="sr-only">导入 Access Token，或按邮箱 / 密码 / 第三字段批量导入账号。</DialogDescription>
      </DialogHeader>

      <Tabs v-model="importMode" aria-label="账号导入方式" class="gap-3">
        <TabsList>
          <TabsTrigger value="token">Access Token</TabsTrigger>
          <TabsTrigger value="email">邮箱 / TXT 批量导入</TabsTrigger>
        </TabsList>

        <!-- Access Token panel -->
        <TabsContent value="token" class="grid gap-3">
          <h3 class="text-[14px] font-semibold">导入一个账号</h3>
          <div class="flex flex-wrap items-center gap-2">
            <Input
              v-model="newToken"
              type="password"
              placeholder="粘贴你有权使用的 access_token"
              aria-label="账号 access_token"
              autocomplete="off"
              class="min-w-[240px] flex-1 font-mono text-[12px]"
            />
            <Button :disabled="accounts.doing" @click="submitToken()">{{ accounts.doing ? '处理中…' : '导入并检测' }}</Button>
          </div>
          <p class="text-[12px] leading-5 text-muted-foreground">
            单账号导入后由上游服务完成有效性检查；CPA、sub2api 等复杂导入请使用「高级导入」页面。
          </p>
          <Alert v-if="accounts.error" variant="destructive" class="px-3 py-2">
            <AlertDescription class="text-[12px]">{{ accounts.error }}</AlertDescription>
          </Alert>
          <p v-if="accounts.message" role="status" class="rounded-lg border border-status-info-line bg-status-info-bg px-3 py-2 text-[12px] text-status-info">
            {{ accounts.message }}
          </p>
        </TabsContent>

        <!-- Email / TXT batch panel -->
        <TabsContent value="email" class="grid gap-3">
          <h3 class="text-[14px] font-semibold">邮箱 / 密码 / 第三字段批量导入（每行一条）</h3>

          <dl class="grid gap-2 rounded-lg border bg-muted/40 px-4 py-3 text-[12px] leading-5 text-muted-foreground">
            <p class="flex items-center gap-1.5 text-[12px] font-semibold text-foreground"><ClipboardList :stroke-width="1.75" class="size-3.5" />支持导入的账号格式规范（每行一条，分隔符支持 ---- 或 ---）：</p>
            <div v-for="row in FORMAT_GUIDE" :key="row.badge" class="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <dt>
                <span
                  :class="
                    row.tone === 'accent'
                      ? 'rounded bg-accent px-1.5 py-0.5 text-[11px] font-semibold text-accent-foreground'
                      : 'rounded bg-secondary px-1.5 py-0.5 text-[11px] font-semibold text-secondary-foreground'
                  "
                >
                  {{ row.badge }}
                </span>
              </dt>
              <dd v-if="row.code" class="m-0">
                <code class="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">{{ row.code }}</code>
              </dd>
              <dd class="m-0">{{ row.note }}</dd>
            </div>
          </dl>

          <div class="grid gap-1.5">
            <Label class="text-[12px] font-medium text-muted-foreground">选择账号文本文件（.txt）：</Label>
            <div class="flex flex-wrap items-center gap-2">
              <input
                ref="fileInput"
                type="file"
                accept=".txt,text/plain"
                aria-label="导入账号文本文件"
                class="hidden"
                @change="onFileChange"
              />
              <Button size="sm" variant="outline" @click="pickFile()">选择账号文本文件（.txt）</Button>
              <span v-if="fileName" class="text-[12px] text-muted-foreground">已选择：{{ fileName }}</span>
            </div>
          </div>

          <Textarea
            v-model="credentials.text"
            :rows="5"
            :placeholder="CREDENTIAL_PLACEHOLDER"
            spellcheck="false"
            autocomplete="off"
            aria-label="一行一条账号凭据文本"
            class="font-mono text-[12px]"
            @update:model-value="credentials.feedback = null"
          />

          <div class="flex flex-wrap items-center gap-2">
            <Button
              :disabled="credentials.busy || !credentials.text.trim()"
              @click="importAndAuthenticate()"
            >
              {{ credentials.busy ? '正在登录并换取 Token…' : '导入并授权入池' }}
            </Button>
            <Button size="sm" variant="outline" :disabled="credentials.busy || !credentials.text.trim()" @click="importCredentialLines()">
              仅加密暂存
            </Button>
            <Button size="sm" variant="outline" @click="clearInput()">清空输入</Button>
            <Button size="sm" variant="outline" :disabled="credentials.busy" @click="refreshLists()">刷新列表</Button>
          </div>
        </TabsContent>
      </Tabs>

      <!-- Credential feedback / error (shared across tabs, like the legacy modal) -->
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
    </DialogContent>
  </Dialog>
</template>