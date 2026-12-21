<script setup lang="ts">
import { markAllNotificationsSequential } from '#shared/notificationMarkReadFlow.ts'
import { fetchErrorMessage } from '~/composables/useFetchError'

definePageMeta({ layout: 'dashboard-athlete', middleware: ['auth', 'role'], role: 'ATHLETE', ssr: false })

const { t } = useI18n()
const localePath = useLocalePath()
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
const markingAll = ref(false)
const actionError = ref('')

function clearActionError() {
  actionError.value = ''
}

async function markRead(id: string) {
  if (markingAll.value) return
  marking.value = id
  clearActionError()
  try {
    await $fetch(`/api/notifications/${id}/read`, { method: 'PATCH' })
    await refresh()
  } catch (err) {
    actionError.value = fetchErrorMessage(err, t('notifications.markReadFailed'), t)
  } finally {
    marking.value = null
  }
}

async function markAllRead() {
  if (markingAll.value || marking.value) return
  const unread = data.value?.notifications.filter((n) => !n.readAt) || []
  if (!unread.length) return

  markingAll.value = true
  clearActionError()
  try {
    const result = await markAllNotificationsSequential(unread.map((n) => n.id), (id) =>
      $fetch(`/api/notifications/${id}/read`, { method: 'PATCH' }),
    )
    if (result.ok) {
      await refresh()
      return
    }
    if (result.partial) {
      actionError.value = t('notifications.markAllPartial', {
        done: result.markedCount,
        total: result.total,
      })
      await refresh()
      return
    }
    actionError.value = fetchErrorMessage(result.error, t('notifications.markAllFailed'), t)
  } finally {
    markingAll.value = false
  }
}
</script>

<template>
  <div class="venus-page-stack">
    <CanvaSubpageHeader to="/athlete" :title="t('notifications.title')" :subtitle="t('notifications.subtitle')" />
    <section class="canva-dash-hero canva-notif-hero-sot">
      <div class="flex items-end justify-between gap-3">
        <div>
          <p class="text-xs text-white/80">{{ t('notifications.title') }}</p>
          <h1 class="mt-1 text-2xl font-bold">
            {{ data?.unreadCount ? t('notifications.unreadCount', { count: data.unreadCount }) : t('notifications.title') }}
          </h1>
        </div>
        <button
          v-if="data?.unreadCount"
          type="button"
          class="bg-white/15 px-3 py-1.5 text-xs font-bold backdrop-blur disabled:opacity-50"
          style="border-radius: var(--sz-canva-radius);"
          :disabled="markingAll"
          @click="markAllRead"
        >
          {{ t('notifications.markAllRead') }}
        </button>
      </div>
    </section>

    <p v-if="actionError" class="text-sm text-brand-primary" role="alert">
      {{ actionError }}
    </p>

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
                class="shrink-0 text-xs font-bold text-brand-primary disabled:opacity-50"
                :disabled="marking === item.id || markingAll"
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