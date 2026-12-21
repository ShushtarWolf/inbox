<script setup lang="ts">
import type { RoleBookingHistoryItem } from '~/components/RoleBookingHistory.vue'

definePageMeta({ layout: 'dashboard-owner', middleware: ['auth', 'role'], role: 'CLUB_ADMIN', ssr: false })

const { t } = useI18n()
const { data, pending, error } = await useAuthedFetch<{ items?: RoleBookingHistoryItem[] }>('/api/owner/bookings')

function openDeskTo(item: RoleBookingHistoryItem) {
  return { path: '/owner/calendar', query: { date: item.date } }
}
</script>

<template>
  <div class="venus-page-stack">
    <RoleBookingHistory
      :items="data?.items || []"
      :pending="pending"
      :error="error"
      :title="t('owner.bookingsTitle')"
      :open-desk-label="t('owner.bookingsOpenCalendar')"
      :open-desk-to="openDeskTo"
    />
  </div>
</template>
