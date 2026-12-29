<script setup lang="ts">
import type { ClubSocialKind } from '#shared/clubSocialLinks.ts'

defineProps<{
  kind: ClubSocialKind
}>()
</script>

<template>
  <span class="club-social-link-icon" aria-hidden="true">
  <!-- eslint-disable max-len -->
    <svg v-if="kind === 'instagram'" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect x="3" y="3" width="18" height="18" rx="5" stroke="currentColor" stroke-width="1.8" />
      <circle cx="12" cy="12" r="4.2" stroke="currentColor" stroke-width="1.8" />
      <circle cx="17.2" cy="6.8" r="1.1" fill="currentColor" />
    </svg>
    <svg v-else-if="kind === 'telegram'" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
      <path d="M21.8 4.2 2.9 11.3c-.9.35-.88 1.63.04 1.95l4.87 1.6 1.86 5.95c.28.88 1.44 1.05 1.97.3l2.74-3.76 5.05 3.72c.75.55 1.82.14 2.01-.82L23 6.1c.2-1.05-.88-1.83-1.2-1.9ZM8.6 13.2l9.4-5.9-7.4 6.8-.3 3.4 3.1-2.1-4.8-2.2Z" />
    </svg>
    <svg v-else-if="kind === 'whatsapp'" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
      <path d="M12 2a10 10 0 0 0-8.7 14.9L2 22l5.3-1.3A10 10 0 1 0 12 2Zm5.4 14.1c-.2.6-1.2 1.1-1.7 1.1-.4 0-1-.2-2.4-.8-2.1-.9-3.5-3-3.6-3.1-.1-.2-1.4-1.9-1.4-3.5 0-1.4.7-2 1-2.3.2-.3.6-.3.8-.3h.6c.2 0 .4 0 .6.5.2.5.7 1.7.8 1.8.1.1.1.3 0 .5-.1.2-.2.2-.4.4-.2.2-.4.3-.5.5-.2.2 0 .5.1.6.4.5 1.6 2.5 3.4 3.4 1.3.7 1.7.8 2 .7.3-.1 1-.4 1.1-.8.1-.4.1-.7.1-.8 0-.1-.2-.1-.4-.2Z" />
    </svg>
    <svg v-else-if="kind === 'website'" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.8" />
      <path d="M3 12h18M12 3c2.5 2.8 3.8 6.2 3.8 9s-1.3 6.2-3.8 9M12 3c-2.5 2.8-3.8 6.2-3.8 9s1.3 6.2 3.8 9" stroke="currentColor" stroke-width="1.8" />
    </svg>
    <svg v-else viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm6 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" stroke="currentColor" stroke-width="1.8" />
      <path d="M10.7 8.3 13.3 5.7M10.7 15.7 13.3 18.3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
    </svg>
  <!-- eslint-enable max-len -->
  </span>
</template>

<style scoped>
.club-social-link-icon {
  display: inline-flex;
  width: 1rem;
  height: 1rem;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  color: currentColor;
}
.club-social-link-icon svg {
  width: 1rem;
  height: 1rem;
  display: block;
}
</style>