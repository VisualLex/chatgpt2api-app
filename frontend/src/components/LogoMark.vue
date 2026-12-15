<script setup lang="ts">
withDefaults(defineProps<{ size?: number }>(), { size: 30 })
</script>

<template>
  <svg :width="size" :height="size" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
    <rect width="64" height="64" rx="16" fill="#15232b" />
    <path d="M8 12H34V24H20V40H8Z M56 52H30V40H44V24H56Z" fill="#55d9b0" />
  </svg>
</template>