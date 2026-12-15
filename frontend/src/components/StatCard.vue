<script setup lang="ts">
import { cn } from '@/lib/utils'

const props = withDefaults(
  defineProps<{ label: string; value: string; suffix?: string; note?: string; alert?: boolean; class?: string }>(),
  { suffix: '', note: '', alert: false },
)
</script>

<template>
  <section :class="cn('rounded-xl border bg-card p-4', props.alert && 'border-status-warning-line', props.class)">
    <div class="flex items-center justify-between gap-2">
      <span class="flex items-center gap-1.5 text-[12px] font-medium text-muted-foreground">
        <slot name="icon" />
        {{ label }}
      </span>
      <slot name="actions" />
    </div>
    <p class="mt-2 font-mono text-[28px] font-semibold leading-9 tabular-nums">
      {{ value }}
      <small v-if="suffix" class="ml-1 font-sans text-[13px] font-normal text-muted-foreground">{{ suffix }}</small>
    </p>
    <p v-if="note" class="mt-1 text-[12px] leading-4 text-muted-foreground">{{ note }}</p>
    <slot />
  </section>
</template>