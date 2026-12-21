<script setup lang="ts">
definePageMeta({ layout: 'dashboard-coach', middleware: ['auth', 'role'], role: 'COACH', ssr: false })
</script>

<template>
  <ChatInboxList panel="COACH" back-to="/coach" />
</template>
