<script setup lang="ts">
defineProps<{
  title: string
  hint?: string
}>()
</script>

<template>
  <div class="space-y-1">
    <p
      class="owner-package-section-heading border-s-2 border-[#c41e1e] ps-2 text-sm font-bold text-brand-navy"
    >
      {{ title }}
    </p>
    <p v-if="hint" class="text-xs font-medium text-brand-gray-600">{{ hint }}</p>
  </div>
</template>