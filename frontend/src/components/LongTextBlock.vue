<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Check, ChevronsDown, ChevronsUp, Copy } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { useCopyFeedback } from '@/composables/useClipboard'
import { cn } from '@/lib/utils'

/**
 * Shows a stored text in full: prompts and request texts are quoted verbatim,
 * never cut to a "…" excerpt. Long text starts in a scrolling block with a
 * character count, so the reader can see how much was kept, scroll it, or
 * expand it to full height and copy the whole value.
 */
const props = withDefaults(defineProps<{
  value?: string | null
  label?: string
  copyId?: string
  /** Text longer than this starts collapsed behind a scrolling block. */
  collapseAt?: number
  emptyText?: string
  class?: string
}>(), {
  value: '',
  label: '',
  copyId: 'long-text',
  collapseAt: 260,
  emptyText: '未保存内容',
})

const { copiedId, copy } = useCopyFeedback()
const expanded = ref(false)
const text = computed(() => String(props.value ?? ''))
const collapsible = computed(() => text.value.length > props.collapseAt)
const clipped = computed(() => collapsible.value && !expanded.value)
const copied = computed(() => copiedId.value === props.copyId)
const counter = computed(() => (text.value ? `共 ${text.value.length.toLocaleString('zh-CN')} 字符` : '无内容'))

watch(text, () => { expanded.value = false })
</script>

<template>
  <div :class="cn('grid gap-1.5', props.class)">
    <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <h4 v-if="props.label" class="text-[12px] font-semibold text-muted-foreground">{{ props.label }}</h4>
      <div class="ml-auto flex flex-wrap items-center gap-1.5">
        <span class="font-mono text-[11px] tabular-nums text-muted-foreground">{{ counter }}</span>
        <Button v-if="collapsible" size="sm" variant="ghost" :aria-expanded="expanded" @click="expanded = !expanded">
          <ChevronsUp v-if="expanded" :stroke-width="1.75" class="size-3.5" />
          <ChevronsDown v-else :stroke-width="1.75" class="size-3.5" />
          {{ expanded ? '收起' : '展开全部' }}
        </Button>
        <Button
          size="sm"
          variant="outline"
          :disabled="!text"
          :aria-label="copied ? '已复制完整内容' : '复制完整内容'"
          @click="copy(text, props.copyId)"
        >
          <Check v-if="copied" :stroke-width="2" class="size-3.5" />
          <Copy v-else :stroke-width="1.75" class="size-3.5" />
          {{ copied ? '已复制' : '复制' }}
        </Button>
      </div>
    </div>
    <div :class="cn('rounded-md border bg-muted/40', !text && 'border-dashed')">
      <p
        class="whitespace-pre-wrap break-words px-3 py-2 text-[13px] leading-6"
        :class="[!text && 'text-[12px] text-muted-foreground', clipped && 'max-h-52 overflow-y-auto']"
        :tabindex="clipped ? 0 : undefined"
      >{{ text || props.emptyText }}</p>
    </div>
  </div>
</template>
