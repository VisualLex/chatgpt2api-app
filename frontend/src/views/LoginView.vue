<script setup lang="ts">
import { ref } from 'vue'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import LogoMark from '@/components/LogoMark.vue'
import { authenticateSession, shell } from '@/stores/shell'

const token = ref('')

async function login(event: Event) {
  event.preventDefault()
  if (!token.value.trim() || shell.busy) return
  await authenticateSession(token.value.trim())
}
</script>

<template>
  <main class="grid min-h-dvh place-items-center p-7">
    <Card class="w-full max-w-[560px] rounded-xl">
      <CardContent class="flex flex-col gap-4 p-9">
        <LogoMark :size="48" />
        <div>
          <h1 class="mt-4 text-[25px] font-semibold tracking-tight">ChatGPT2API · 本机号池</h1>
          <p class="mt-2 text-[14px] leading-7 text-muted-foreground">
            请打开启动终端中显示的管理页登录链接。也可以将链接中 token= 后面的本次登录口令粘贴到下方。
          </p>
        </div>
        <form class="grid gap-2.5" @submit="login">
          <Label for="login-token" class="text-[13px] font-semibold">本次登录口令</Label>
          <Input
            id="login-token"
            v-model="token"
            type="password"
            autocomplete="off"
            spellcheck="false"
            required
            placeholder="粘贴本次登录口令"
          />
          <Button type="submit" :disabled="shell.busy || !token.trim()">{{ shell.busy ? '验证中…' : '打开管理页面' }}</Button>
        </form>
        <Alert v-if="shell.message" variant="destructive">
          <AlertDescription>{{ shell.message }}</AlertDescription>
        </Alert>
        <p class="text-[12px] leading-5 text-muted-foreground">
          口令随程序重启更新，仅用于本机管理会话。第三方客户端使用在「API 接入」创建的用户 Key。
        </p>
      </CardContent>
    </Card>
  </main>
</template>