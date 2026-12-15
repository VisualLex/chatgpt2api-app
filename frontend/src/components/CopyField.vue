<script setup lang="ts">
import { Check } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { useCopyFeedback } from '@/composables/useClipboard'
import { cn } from '@/lib/utils'

const props = withDefaults(defineProps<{ value: string; copyId: string; label?: string; class?: string }>(), { label: '复制' })

const { copiedId, copy } = useCopyFeedback()
</script>

<template>
  <div :class="cn('flex items-center gap-2', props.class)">
    <code class="min-w-0 flex-1 truncate rounded-md border bg-muted px-2.5 py-1.5 font-mono text-[12px] text-foreground" :title="props.value">
      {{ props.value }}
    </code>
    <Button type="button" size="sm" variant="outline" :disabled="!props.value" @click="copy(props.value, props.copyId)">
      <Check v-if="copiedId === props.copyId" :stroke-width="2" class="size-3.5" />
      {{ copiedId === props.copyId ? '已复制' : props.label }}
    </Button>
  </div>
</template>