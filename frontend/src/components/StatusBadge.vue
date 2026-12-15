<script setup lang="ts">
import { computed } from 'vue'
import type { StatusKind } from '@/lib/types'
import { cn } from '@/lib/utils'

const props = withDefaults(defineProps<{ kind?: StatusKind; class?: string }>(), { kind: 'neutral' })

const STAMPS: Record<StatusKind, string> = {
  success: 'border-status-success-line bg-status-success-bg text-status-success',
  warning: 'border-status-warning-line bg-status-warning-bg text-status-warning',
  danger: 'border-status-danger-line bg-status-danger-bg text-status-danger',
  info: 'border-status-info-line bg-status-info-bg text-status-info',
  neutral: 'border-status-neutral-line bg-status-neutral-bg text-status-neutral',
}

const stamp = computed(() => STAMPS[props.kind] ?? STAMPS.neutral)
</script>

<template>
  <span :class="cn('inline-flex items-center gap-1 whitespace-nowrap rounded-[6px] border px-1.5 py-0.5 text-[11px] font-semibold leading-4', stamp, props.class)">
    <slot />
  </span>
</template>