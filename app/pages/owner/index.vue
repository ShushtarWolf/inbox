<script setup lang="ts">
/**
 * OTP/login may land on /owner (AuthFlowModal fallback + QA matrix).
 * Canonical desk is calendar — do not open «بیشتر» here (sheet is ?more=1 from subpages only).
 * Redirect before rendering this page: redirecting during page setup can freeze
 * client-side navigation while the page transition is in progress.
 */
definePageMeta({
  layout: 'dashboard-owner',
  middleware: [
    'auth',
    'role',
    (to) => {
      const english = to.path === '/en' || to.path.startsWith('/en/')
      return navigateTo(english ? '/en/owner/calendar' : '/owner/calendar', { replace: true })
    },
  ],
  role: 'CLUB_ADMIN',
  ssr: false,
})
</script>

<template>
  <div />
</template>
