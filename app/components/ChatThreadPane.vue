<script setup lang="ts">
import { chatInboxPath, type ChatPanelRole } from '#shared/chat.ts'
import { fetchErrorMessage } from '~/composables/useFetchError'

const props = defineProps<{
  panel: ChatPanelRole
}>()

const { t } = useI18n()
const route = useRoute()
const { formatTimeLabel } = useFormatters()
const conversationId = computed(() => String(route.params.id || ''))

type ChatThreadMessage = {
  id: string
  body: string
  createdAt: string
  mine: boolean
  senderName: string
}

type ChatThreadResponse = {
  conversation: { id: string; title: string; closed: boolean; canPost: boolean }
  messages: ChatThreadMessage[]
}

const { data, pending, error, refresh } = useAuthedFetch(
  () => (conversationId.value ? `/api/chats/${conversationId.value}` : ''),
  { key: `chat-thread-${conversationId.value}` },
) as { data: Ref<ChatThreadResponse | null>; pending: Ref<boolean>; error: Ref<unknown>; refresh: () => Promise<void> }

const draft = ref('')
const sending = ref(false)
const sendError = ref('')
const listEl = ref<HTMLElement | null>(null)

async function scrollBottom() {
  await nextTick()
  if (listEl.value) listEl.value.scrollTop = listEl.value.scrollHeight
}

watch(() => data.value?.messages.length, () => { scrollBottom() })

let pollTimer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  scrollBottom()
  pollTimer = setInterval(() => { refresh() }, 4000)
})
onUnmounted(() => {
  if (pollTimer) clearInterval(pollTimer)
})

async function send() {
  const body = draft.value.trim()
  if (!body || sending.value || !data.value?.conversation.canPost) return
  sending.value = true
  sendError.value = ''
  try {
    await $fetch(`/api/chats/${conversationId.value}/messages`, {
      method: 'POST',
      body: { body },
    })
    draft.value = ''
    await refresh()
    await scrollBottom()
  } catch (err) {
    sendError.value = fetchErrorMessage(err, t('chat.sendFailed'), t)
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <div class="venus-page-stack flex min-h-[70vh] flex-col">
    <CanvaSubpageHeader
      :to="chatInboxPath(panel)"
      :title="data?.conversation.title || t('chat.title')"
      :subtitle="data?.conversation.closed ? t('chat.closed') : t('chat.threadSubtitle')"
    />
    <AppAsyncState :pending="pending" :error="error" skeleton-variant="default" @retry="refresh">
      <div
        ref="listEl"
        class="min-h-0 flex-1 space-y-2 overflow-y-auto border border-brand-gray-200 bg-white p-3"
        style="border-radius: var(--sz-canva-radius);"
      >
        <p v-if="!data?.messages.length" class="py-8 text-center text-sm text-brand-gray-600">
          {{ t('chat.noMessages') }}
        </p>
        <article
          v-for="msg in data?.messages || []"
          :key="msg.id"
          class="max-w-[85%] px-3 py-2 text-start text-sm"
          :class="msg.mine
            ? 'ms-auto bg-[#C41E1E] text-white'
            : 'me-auto bg-[#f4efe9] text-brand-navy'"
          style="border-radius: var(--sz-canva-radius);"
        >
          <p v-if="!msg.mine" class="mb-1 text-[11px] font-bold opacity-70">{{ msg.senderName }}</p>
          <p class="whitespace-pre-wrap break-words">{{ msg.body }}</p>
          <p class="mt-1 text-[10px] tabular-nums opacity-70">
            <bdi dir="ltr">{{ formatTimeLabel(new Date(msg.createdAt).toTimeString().slice(0, 5)) }}</bdi>
          </p>
        </article>
      </div>
      <p v-if="sendError" class="text-sm text-brand-primary" role="alert">{{ sendError }}</p>
      <form
        v-if="data?.conversation.canPost"
        class="mt-3 flex items-end gap-2"
        @submit.prevent="send"
      >
        <label class="sr-only" for="chat-draft">{{ t('chat.placeholder') }}</label>
        <textarea
          id="chat-draft"
          v-model="draft"
          rows="2"
          maxlength="4000"
          class="canva-input min-h-[44px] flex-1"
          :placeholder="t('chat.placeholder')"
        />
        <button
          type="submit"
          class="canva-cta px-4 py-2 text-sm font-bold"
          style="border-radius: var(--sz-canva-radius);"
          :disabled="sending || !draft.trim()"
        >
          {{ sending ? t('common.loading') : t('chat.send') }}
        </button>
      </form>
      <p v-else-if="data" class="mt-3 text-sm text-brand-gray-600">{{ t('chat.readOnly') }}</p>
    </AppAsyncState>
  </div>
</template>
