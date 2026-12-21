<script setup lang="ts">
import type { RoleBookingHistoryItem } from '~/components/RoleBookingHistory.vue'

definePageMeta({ layout: 'dashboard-coach', middleware: ['auth', 'role'], role: 'COACH', ssr: false })

const { t } = useI18n()
const { data, pending, error } = await useAuthedFetch<{ items?: RoleBookingHistoryItem[] }>('/api/coach/bookings')

function openDeskTo(item: RoleBookingHistoryItem) {
  return { path: '/coach/schedule', query: { date: item.date } }
}
</script>

<template>
  <div class="venus-page-stack">
    <CanvaCoachPhotoHero />
    <RoleBookingHistory
      :items="data?.items || []"
      :pending="pending"
      :error="error"
      :title="t('coach.bookingsTitle')"
      :open-desk-label="t('coach.bookingsOpenSchedule')"
      :open-desk-to="openDeskTo"
    />
  </div>
</template>
