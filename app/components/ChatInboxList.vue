<script setup lang="ts">
import { chatThreadPath, type ChatPanelRole } from '#shared/chat.ts'

const props = defineProps<{
  panel: ChatPanelRole
  backTo: string
}>()

const { t } = useI18n()
const localePath = useLocalePath()
const { formatDateTime } = useFormatters()

type ChatInboxResponse = {
  conversations: Array<{
    id: string
    type: string
    title: string
    subtitle: string
    lastBody: string
    lastAt: string
    unread: boolean
    closed: boolean
  }>
}

const inbox = useAuthedFetch(`/api/chats?panel=${props.panel}`, {
  key: `chats-inbox-${props.panel}`,
})
const data = computed(() => inbox.data.value as ChatInboxResponse | null)
const pending = inbox.pending
const error = inbox.error
const refresh = inbox.refresh

let pollTimer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  pollTimer = setInterval(() => { refresh() }, 8000)
})
onUnmounted(() => {
  if (pollTimer) clearInterval(pollTimer)
})
</script>

<template>
  <div class="venus-page-stack">
    <CanvaSubpageHeader :to="backTo" :title="t('chat.title')" :subtitle="t('chat.subtitle')" />
    <AppAsyncState :pending="pending" :error="error" skeleton-variant="default" @retry="refresh">
      <div v-if="!data?.conversations.length" class="canva-panel text-center text-sm text-brand-gray-600">
        {{ t('chat.empty') }}
      </div>
      <ul v-else class="space-y-2">
        <li v-for="row in data.conversations" :key="row.id">
          <NuxtLink
            :to="localePath(chatThreadPath(panel, row.id))"
            class="canva-list-card block text-start"
            :class="{ 'border-brand-primary/40 bg-brand-primary-soft/40': row.unread }"
          >
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <p class="font-bold text-brand-navy">{{ row.title }}</p>
                <p v-if="row.subtitle" class="mt-0.5 text-xs text-brand-gray-500">{{ row.subtitle }}</p>
                <p class="mt-1 truncate text-sm text-brand-gray-700">{{ row.lastBody || t('chat.noMessages') }}</p>
              </div>
              <div class="shrink-0 text-end">
                <p class="text-[11px] text-brand-gray-500 tabular-nums">{{ formatDateTime(row.lastAt) }}</p>
                <p v-if="row.closed" class="mt-1 text-[11px] font-bold text-brand-gray-500">{{ t('chat.closed') }}</p>
                <p v-else-if="row.unread" class="mt-1 text-[11px] font-bold text-brand-primary">{{ t('chat.unread') }}</p>
              </div>
            </div>
          </NuxtLink>
        </li>
      </ul>
    </AppAsyncState>
  </div>
</template>
