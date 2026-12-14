<script setup lang="ts">
definePageMeta({ layout: 'dashboard-owner', middleware: ['auth', 'role'], role: 'CLUB_ADMIN', ssr: false })

const { t } = useI18n()
const { formatNumber, formatIsoDate } = useFormatters()
const { fetchErrorMessage } = useFetchError()

type OwnerReview = {
  id: string
  rating: number
  body: string
  authorName: string
  publishedAt: string
  ownerReply?: string | null
  ownerRepliedAt?: string | null
}

const reviews = ref<OwnerReview[]>([])
const pending = ref(true)
const loadError = ref('')
const replyDraft = ref<Record<string, string>>({})
const actionId = ref<string | null>(null)
const actionError = ref('')

async function load() {
  pending.value = true
  loadError.value = ''
  try {
    const data = await $fetch<{ reviews: OwnerReview[] }>('/api/owner/reviews')
    reviews.value = data.reviews
  }
  catch (err: unknown) {
    loadError.value = fetchErrorMessage(err, t('common.error'))
  }
  finally {
    pending.value = false
  }
}

onMounted(() => { void load() })

async function submitReply(row: OwnerReview) {
  const text = (replyDraft.value[row.id] || '').trim()
  if (!text || actionId.value) return
  actionId.value = row.id
  actionError.value = ''
  try {
    await $fetch(`/api/owner/reviews/${row.id}/reply`, {
      method: 'POST',
      body: { reply: text },
    })
    await load()
  }
  catch (err: unknown) {
    actionError.value = fetchErrorMessage(err, t('common.error'))
  }
  finally {
    actionId.value = null
  }
}
</script>

<template>
  <div class="owner-page space-y-4 p-4 md:p-6">
    <header>
      <h1 class="tail-page-title">{{ t('reviews.owner.title') }}</h1>
      <p class="text-sm text-brand-gray-600">{{ t('reviews.owner.subtitle') }}</p>
    </header>

    <p v-if="loadError" class="canva-flash-error">{{ loadError }}</p>
    <p v-if="actionError" class="canva-flash-error">{{ actionError }}</p>

    <AppAsyncState :pending="pending" :error="loadError" :empty="!pending && !reviews.length">
      <div v-if="!reviews.length" class="ios-card p-6 text-center text-sm text-brand-gray-600">
        {{ t('reviews.owner.empty') }}
      </div>
      <ul v-else class="space-y-3">
        <li v-for="row in reviews" :key="row.id" class="ios-card p-4">
          <div class="flex items-center justify-between gap-2">
            <p class="font-bold text-brand-navy">{{ row.authorName }}</p>
            <p class="text-sm tabular-nums text-brand-navy">
              ★ {{ formatNumber(row.rating) }}
            </p>
          </div>
          <p v-if="row.body" class="mt-2 text-sm text-brand-gray-600 text-start">{{ row.body }}</p>
          <p class="mt-1 text-xs text-brand-gray-500">{{ formatIsoDate(row.publishedAt.slice(0, 10)) }}</p>
          <div v-if="row.ownerReply" class="mt-3 border-s-2 border-brand-mustard ps-3 text-start">
            <p class="text-xs font-bold text-brand-navy">{{ t('reviews.ownerReplyLabel') }}</p>
            <p class="text-sm text-brand-gray-600">{{ row.ownerReply }}</p>
          </div>
          <form
            v-else
            class="mt-3 space-y-2"
            @submit.prevent="submitReply(row)"
          >
            <textarea
              v-model="replyDraft[row.id]"
              class="w-full border border-brand-gray-200 p-2 text-sm"
              rows="3"
              :placeholder="t('reviews.owner.replyPlaceholder')"
            />
            <button
              type="submit"
              class="canva-gate-btn-primary px-4 py-2 text-xs"
              :disabled="actionId === row.id"
            >
              {{ actionId === row.id ? t('common.loading') : t('reviews.owner.replyCta') }}
            </button>
          </form>
        </li>
      </ul>
    </AppAsyncState>
  </div>
</template>