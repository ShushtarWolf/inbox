<script setup lang="ts">
definePageMeta({ layout: 'dashboard-coach', middleware: ['auth', 'role'], role: 'COACH', ssr: false })

const localePath = useLocalePath()
const { t } = useI18n()
const { formatDateTime } = useFormatters()
const { data, pending, error, refresh } = await useAuthedFetch<{
  notifications: Array<{
    id: string
    type: string
    title: string
    body: string
    readAt: string | null
    createdAt: string
    href: string | null
  }>
  unreadCount: number
}>('/api/notifications')

const marking = ref<string | null>(null)

async function markRead(id: string) {
  marking.value = id
  try {
    await $fetch(`/api/notifications/${id}/read`, { method: 'PATCH' })
    await refresh()
  } finally {
    marking.value = null
  }
}
</script>

<template>
  <div class="venus-page-stack">
    <CanvaSubpageHeader to="/coach" :title="t('notifications.title')" />
    <AppAsyncState :pending="pending" :error="error" skeleton-variant="default">
      <div v-if="!data?.notifications.length" class="canva-panel text-center text-sm text-brand-gray-600">
        {{ t('notifications.empty') }}
      </div>
      <ul v-else class="space-y-2">
        <li
          v-for="item in data.notifications"
          :key="item.id"
          class="canva-list-card"
          :class="{ 'border-brand-primary/40 bg-brand-primary-soft/40': !item.readAt }"
        >
          <div class="flex items-start justify-between gap-3">
            <div>
              <p class="font-bold text-brand-navy">{{ item.title }}</p>
              <p class="mt-1 text-sm text-brand-gray-700">{{ item.body }}</p>
              <p class="mt-2 text-xs text-brand-gray-500 tabular-nums" dir="ltr">
                {{ formatDateTime(item.createdAt) }}
              </p>
            </div>
            <div class="flex shrink-0 flex-col items-end gap-2">
              <NuxtLink
                v-if="item.href"
                :to="localePath(item.href)"
                class="canva-cta px-3 py-1.5 text-[11px] font-bold"
              >
                {{ t('notifications.openLink') }}
              </NuxtLink>
              <button
                v-if="!item.readAt"
                type="button"
                class="canva-gate-btn-secondary px-3 py-1.5 text-[11px] font-bold"
                :disabled="marking === item.id"
                @click="markRead(item.id)"
              >
                {{ t('notifications.markRead') }}
              </button>
            </div>
          </div>
        </li>
      </ul>
    </AppAsyncState>
  </div>
</template>
