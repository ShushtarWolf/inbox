<script setup lang="ts">
definePageMeta({ layout: 'dashboard-owner', middleware: ['auth', 'role'], role: 'CLUB_ADMIN', ssr: false })
</script>

<template>
  <ChatInboxList panel="CLUB_ADMIN" back-to="/owner/calendar" />
</template>
