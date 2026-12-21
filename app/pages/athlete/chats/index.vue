<script setup lang="ts">
definePageMeta({ layout: 'dashboard-athlete', middleware: ['auth', 'role'], role: 'ATHLETE', ssr: false })
</script>

<template>
  <ChatInboxList panel="ATHLETE" back-to="/athlete" />
</template>
