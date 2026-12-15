<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ArrowRight, FileJson, FolderUp } from 'lucide-vue-next'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import PageHeader from '@/components/PageHeader.vue'
import {
  advanced,
  createCpaPool,
  createSubServer,
  importAccountsJson,
  importCpaFiles,
  importSubAccounts,
  loadCpaFiles,
  loadSubAccounts,
  refreshPools,
} from '@/stores/advanced'
import { shell } from '@/stores/shell'

const NONE = '__none__'
const jsonFile = ref<HTMLInputElement | null>(null)
const jsonName = ref('')

// reka-ui Select cannot hold '' as a value cleanly; sentinel maps back to empty.
const cpaPoolModel = computed({
  get: () => advanced.cpaPool || NONE,
  set: value => {
    advanced.cpaPool = value === NONE ? '' : value
    advanced.cpaFiles = []
    advanced.cpaSelection = []
  },
})

const subServerModel = computed({
  get: () => advanced.subServer || NONE,
  set: value => {
    advanced.subServer = value === NONE ? '' : value
    advanced.subAccounts = []
    advanced.subSelection = []
  },
})

async function pickJsonFile(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  ;(event.target as HTMLInputElement).value = ''
  if (!file) return
  if (file.size > 2_000_000) {
    advanced.error = '文件超过 2 MB'
    return
  }
  try {
    advanced.json = await file.text()
    jsonName.value = file.name
    advanced.error = ''
  } catch (error) {
    advanced.error = String((error as Error).message)
  }
}

function cpaFileName(item: unknown): string {
  if (typeof item === 'string') return item
  const record = item as { name?: string; filename?: string }
  return String(record?.name || record?.filename || '')
}

function toggleCpa(name: string, checked: boolean) {
  advanced.cpaSelection = checked
    ? [...new Set([...advanced.cpaSelection, name])]
    : advanced.cpaSelection.filter(item => item !== name)
}

function subAccountId(item: Record<string, unknown>): string {
  return String(item?.id ?? item?.account_id ?? '')
}

function toggleSub(id: string, checked: boolean) {
  advanced.subSelection = checked
    ? [...new Set([...advanced.subSelection, id])]
    : advanced.subSelection.filter(item => item !== id)
}

onMounted(() => {
  if (!advanced.poolsLoaded) void refreshPools({ silent: true })
})
</script>

<template>
  <div class="grid gap-4">
    <PageHeader title="高级账号导入" description="管理已授权的账号来源，可导入 JSON、CPA 或 sub2api 账号。">
      <template #actions>
        <Button size="sm" variant="outline" :disabled="advanced.busy" @click="refreshPools()">
          {{ advanced.busy ? '处理中…' : '刷新连接' }}
        </Button>
      </template>
    </PageHeader>

    <div class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-status-info-line bg-status-info-bg px-3 py-2.5">
      <div>
        <strong class="text-[12px] font-semibold text-status-info">想导入「邮箱---密码---2FA」文本或选择 .txt 文件？</strong>
        <p class="mt-0.5 text-[12px] leading-5 text-muted-foreground">
          当前页面为 CPA / sub2api / JSON 格式的高级导入；常规账号批量导入及 TXT 文件选择请前往「号池管理 / 导入」页面。
        </p>
      </div>
      <Button size="sm" @click="shell.tab = 'accounts'">
        前往账号导入（支持 TXT）<ArrowRight :stroke-width="1.75" class="size-3.5" />
      </Button>
    </div>

    <Alert v-if="advanced.error" variant="destructive">
      <AlertDescription>{{ advanced.error }}</AlertDescription>
    </Alert>
    <div v-if="advanced.message" class="rounded-lg border border-status-info-line bg-status-info-bg px-3 py-2 text-[12px] text-status-info" role="status">
      {{ advanced.message }}
    </div>

    <Card class="rounded-xl">
      <CardHeader class="px-5 pt-4">
        <CardTitle class="flex items-center gap-1.5 text-[14px] font-semibold"><FileJson :stroke-width="1.75" class="size-4" />导入 CPA / OAuth JSON 文件</CardTitle>
      </CardHeader>
      <CardContent class="grid gap-2.5 px-5 pb-5">
        <input ref="jsonFile" type="file" accept=".json,application/json" class="hidden" @change="pickJsonFile" />
        <div class="flex items-center gap-2">
          <Button size="sm" variant="outline" @click="jsonFile?.click()">选择 JSON 文件</Button>
          <span class="truncate text-[12px] text-muted-foreground">{{ jsonName || '未选择文件' }}</span>
        </div>
        <Textarea
          v-model="advanced.json"
          :rows="4"
          class="font-mono text-[12px]"
          placeholder='粘贴 {"accounts":[{"access_token":"...","refresh_token":"..."}]} 或含 access_token 的对象数组'
        />
        <div>
          <Button :disabled="advanced.busy || !advanced.json.trim()" @click="importAccountsJson()">导入 JSON 账号</Button>
        </div>
        <p class="text-[12px] leading-5 text-muted-foreground">仅从你有权使用的账号文件导入。账号信息提交至本机后端；导入成功后清空浏览器输入。</p>
      </CardContent>
    </Card>

    <Card class="rounded-xl">
      <CardHeader class="px-5 pt-4">
        <CardTitle class="flex items-center gap-1.5 text-[14px] font-semibold"><FolderUp :stroke-width="1.75" class="size-4" />CPA 服务器导入</CardTitle>
      </CardHeader>
      <CardContent class="grid gap-2.5 px-5 pb-5">
        <p class="text-[12px] leading-5 text-muted-foreground">添加已授权的 CPA 连接，获取远程文件并选择导入。</p>
        <div class="flex flex-wrap items-center gap-2">
          <Input v-model="advanced.cpaDraft.name" placeholder="连接名称" class="w-[180px]" />
          <Input v-model="advanced.cpaDraft.base_url" placeholder="CPA 服务器 https://..." class="min-w-[240px] flex-1" />
          <Input v-model="advanced.cpaDraft.secret_key" type="password" placeholder="CPA Secret Key" class="w-[200px]" />
          <Button size="sm" variant="outline" :disabled="advanced.busy" @click="createCpaPool()">保存连接</Button>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <Select v-model="cpaPoolModel">
            <SelectTrigger class="w-[240px]"><SelectValue placeholder="选择 CPA 连接" /></SelectTrigger>
            <SelectContent>
              <SelectItem :value="NONE">选择 CPA 连接</SelectItem>
              <SelectItem v-for="pool in advanced.cpaPools" :key="pool.id" :value="String(pool.id)">{{ pool.name || pool.base_url || pool.id }}</SelectItem>
            </SelectContent>
          </Select>
          <Button size="sm" variant="outline" :disabled="!advanced.cpaPool || advanced.busy" @click="loadCpaFiles()">获取远程文件</Button>
        </div>
        <div v-if="advanced.cpaFiles.length" class="grid gap-1.5">
          <label v-for="name in advanced.cpaFiles.slice(0, 100).map(cpaFileName).filter(Boolean)" :key="name" class="flex items-center gap-2 text-[13px]">
            <Checkbox
              :model-value="advanced.cpaSelection.includes(name)"
              @update:model-value="toggleCpa(name, $event === true)"
            />
            {{ name }}
          </label>
        </div>
        <div>
          <Button :disabled="!advanced.cpaSelection.length || advanced.busy" @click="importCpaFiles()">导入已选文件（{{ advanced.cpaSelection.length }}）</Button>
        </div>
      </CardContent>
    </Card>

    <Card class="rounded-xl">
      <CardHeader class="px-5 pt-4">
        <CardTitle class="text-[14px] font-semibold">sub2api 账号导入</CardTitle>
      </CardHeader>
      <CardContent class="grid gap-2.5 px-5 pb-5">
        <p class="text-[12px] leading-5 text-muted-foreground">输入你有权使用的 sub2api 服务地址与 API Key，再选择账号导入。</p>
        <div class="flex flex-wrap items-center gap-2">
          <Input v-model="advanced.subDraft.name" placeholder="连接名称" class="w-[180px]" />
          <Input v-model="advanced.subDraft.base_url" placeholder="sub2api 服务 https://..." class="min-w-[240px] flex-1" />
          <Input v-model="advanced.subDraft.api_key" type="password" placeholder="sub2api API Key" class="w-[200px]" />
          <Button size="sm" variant="outline" :disabled="advanced.busy" @click="createSubServer()">保存连接</Button>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <Select v-model="subServerModel">
            <SelectTrigger class="w-[240px]"><SelectValue placeholder="选择 sub2api 连接" /></SelectTrigger>
            <SelectContent>
              <SelectItem :value="NONE">选择 sub2api 连接</SelectItem>
              <SelectItem v-for="server in advanced.subServers" :key="server.id" :value="String(server.id)">{{ server.name || server.base_url || server.id }}</SelectItem>
            </SelectContent>
          </Select>
          <Button size="sm" variant="outline" :disabled="!advanced.subServer || advanced.busy" @click="loadSubAccounts()">获取远程账号</Button>
        </div>
        <div v-if="advanced.subAccounts.length" class="grid gap-1.5">
          <label v-for="account in advanced.subAccounts.slice(0, 100)" :key="subAccountId(account)" class="flex items-center gap-2 text-[13px]">
            <Checkbox
              :model-value="advanced.subSelection.includes(subAccountId(account))"
              @update:model-value="toggleSub(subAccountId(account), $event === true)"
            />
            {{ account.email || account.name || subAccountId(account) }}
          </label>
        </div>
        <div>
          <Button :disabled="!advanced.subSelection.length || advanced.busy" @click="importSubAccounts()">导入已选账号（{{ advanced.subSelection.length }}）</Button>
        </div>
      </CardContent>
    </Card>
  </div>
</template>