<script setup lang="ts">
import { onMounted } from 'vue'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import CopyField from '@/components/CopyField.vue'
import PageHeader from '@/components/PageHeader.vue'
import { loadAccountRecovery, recovery, saveAccountRecovery } from '@/stores/recovery'
import { health } from '@/stores/health'
import { loadProxy } from '@/stores/proxy'
import { shell } from '@/stores/shell'

onMounted(() => {
  void loadProxy()
  void loadAccountRecovery()
})
</script>

<template>
  <div class="grid gap-4">
    <PageHeader title="运行设置" description="查看连接信息，进入代理与额度排查。" />

    <Card class="rounded-xl">
      <CardHeader class="px-5 pt-4"><CardTitle class="text-[14px] font-semibold">账号凭证恢复</CardTitle></CardHeader>
      <CardContent class="grid gap-2.5 px-5 pb-5">
        <p class="max-w-[72ch] text-[12px] leading-5 text-muted-foreground">
          异常和限流账号保留在号池中，凭证失效时标记异常。优先使用 Refresh Token 自动续期；失效后，使用已保存的邮箱、密码和二次验证资料尝试恢复。
        </p>
        <div class="flex flex-wrap items-center gap-3">
          <Label class="flex items-center gap-2 text-[13px]">
            <Switch
              :model-value="recovery.autoRecover"
              :disabled="recovery.busy || !recovery.loaded"
              aria-label="自动恢复账号凭证"
              @update:model-value="recovery.autoRecover = $event === true"
            />
            自动恢复账号凭证
          </Label>
          <Button size="sm" :disabled="recovery.busy || !recovery.loaded" @click="saveAccountRecovery()">保存恢复设置</Button>
          <Button size="sm" variant="outline" :disabled="recovery.busy" @click="loadAccountRecovery()">读取恢复设置</Button>
        </div>
        <p class="max-w-[72ch] text-[12px] leading-5 text-muted-foreground">
          恢复失败时保留异常账号，间隔一段时间后再试。缺少登录资料，或需要邮箱验证码、人工验证时，请手动重新登录并更新凭证。
        </p>
        <Alert v-if="recovery.error" variant="destructive">
          <AlertDescription>{{ recovery.error }}</AlertDescription>
        </Alert>
        <div v-if="recovery.message" role="status" class="rounded-lg border border-status-info-line bg-status-info-bg px-3 py-2 text-[12px] text-status-info">
          {{ recovery.message }}
        </div>
      </CardContent>
    </Card>

    <Card class="rounded-xl">
      <CardHeader class="px-5 pt-4"><CardTitle class="text-[14px] font-semibold">跨平台 无 Docker 运行方式</CardTitle></CardHeader>
      <CardContent class="grid gap-2.5 px-5 pb-5">
        <p class="max-w-[72ch] text-[12px] leading-5 text-muted-foreground">
          程序优先复用系统 Python 3.13，依赖安装在隔离环境；未检测到可用 Python 时自动下载托管环境。账号数据保留在本机数据目录。
        </p>
        <div class="rounded-lg border border-status-info-line bg-status-info-bg px-3 py-2 text-[12px] leading-5 text-status-info">
          支持 Windows、macOS 或 Linux（x64/ARM64）。优先复用系统已有环境以节省下载流量与磁盘占用。不会自动获取账号或绕过任何上游额度限制。
        </div>
        <p class="max-w-[72ch] text-[12px] leading-5 text-muted-foreground">
          管理页面通过启动终端的登录链接建立会话。第三方应用使用单独创建的用户 API Key。
        </p>
        <Label class="text-[12px] font-medium text-muted-foreground">查看 本机运行状态</Label>
        <code class="rounded-md border bg-muted px-2.5 py-1.5 font-mono text-[12px]">node scripts/manage-backend.mjs status</code>
        <Label class="text-[12px] font-medium text-muted-foreground">程序启动与自检</Label>
        <code class="whitespace-pre rounded-md border bg-muted px-2.5 py-1.5 font-mono text-[12px]">npm start
npm run check
npm run repair
npm run diagnose</code>
      </CardContent>
    </Card>

    <Card class="rounded-xl">
      <CardHeader class="px-5 pt-4"><CardTitle class="text-[14px] font-semibold">额度为 0 时的排查提示</CardTitle></CardHeader>
      <CardContent class="grid gap-2.5 px-5 pb-5">
        <p class="max-w-[72ch] text-[12px] leading-5 text-muted-foreground">
          如果账号已经导入，但剩余额度持续为 0，请去「号池管理」检查代理、运行测试并刷新全部账号的额度。
        </p>
        <div class="flex gap-2">
          <Button size="sm" @click="shell.tab = 'accounts'">打开代理与额度</Button>
          <Button size="sm" variant="outline" @click="shell.tab = 'accounts'">前往号池管理</Button>
        </div>
      </CardContent>
    </Card>

    <Card class="rounded-xl">
      <CardHeader class="px-5 pt-4"><CardTitle class="text-[14px] font-semibold">本机接口地址</CardTitle></CardHeader>
      <CardContent class="grid gap-2.5 px-5 pb-5">
        <p class="max-w-[72ch] text-[12px] leading-5 text-muted-foreground">
          服务绑定本机回环端口；修改 API 端口可用 npm start -- --port 38660，修改管理页端口可用 --web-port 38661。
        </p>
        <CopyField :value="health.baseUrl + '/v1'" copy-id="settings-endpoint" label="复制地址" />
      </CardContent>
    </Card>

    <Card class="rounded-xl">
      <CardHeader class="px-5 pt-4"><CardTitle class="text-[14px] font-semibold">注意事项</CardTitle></CardHeader>
      <CardContent class="px-5 pb-5">
        <p class="max-w-[72ch] text-[12px] leading-5 text-muted-foreground">
          chatgpt2api 是对网站接口的逆向研究，可能失效或导致账号受限。仅使用你本人有权限使用的账号，并遵循上游项目和平台的规则。
        </p>
      </CardContent>
    </Card>
  </div>
</template>