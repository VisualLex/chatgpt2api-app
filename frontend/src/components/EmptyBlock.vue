<script setup lang="ts">
defineProps<{ title: string; description?: string }>()
</script>

<template>
  <div class="flex flex-col items-center gap-2 rounded-lg border border-dashed px-6 py-10 text-center">
    <span v-if="$slots.icon" class="text-muted-foreground"><slot name="icon" /></span>
    <h4 class="text-[14px] font-semibold">{{ title }}</h4>
    <p v-if="description" class="max-w-[48ch] text-[12px] leading-5 text-muted-foreground">{{ description }}</p>
    <div v-if="$slots.cta" class="mt-1"><slot name="cta" /></div>
  </div>
</template>