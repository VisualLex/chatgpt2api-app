<script setup lang="ts">
import { ref, watch } from 'vue'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

const props = defineProps<{ open: boolean; name: string }>()
const emit = defineEmits<{ 'update:open': [value: boolean]; confirm: [value: string] }>()

const value = ref('')

watch(() => props.open, open => {
  if (open) value.value = ''
})

function submit() {
  emit('confirm', value.value.trim())
  emit('update:open', false)
}
</script>

<template>
  <Dialog :open="props.open" @update:open="emit('update:open', $event)">
    <DialogContent class="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>设置自定义 API Key</DialogTitle>
        <DialogDescription>
          为「{{ props.name }}」设置自定义 API Key（留空将自动生成随机 sk- 密钥）。
        </DialogDescription>
      </DialogHeader>
      <div class="grid gap-2">
        <Label for="custom-key" class="text-[12px] font-medium text-muted-foreground">自定义密钥</Label>
        <Input
          id="custom-key"
          v-model="value"
          type="text"
          autocomplete="off"
          spellcheck="false"
          placeholder="sk-…（留空自动生成）"
          @keydown.enter="submit()"
        />
      </div>
      <DialogFooter>
        <Button variant="outline" @click="emit('update:open', false)">取消</Button>
        <Button @click="submit()">设置密钥</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>