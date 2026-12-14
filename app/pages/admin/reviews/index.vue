<script setup lang="ts">
definePageMeta({ layout: 'dashboard-admin', ssr: false })

const { t } = useI18n()
const { secret, clearSecret, adminFetch } = useAdminSecret()
const { formatNumber, formatIsoDate } = useFormatters()

type AdminReview = {
  id: string
  rating: number
  body: string
  authorName: string
  publishedAt: string
  hiddenAt: string | null
  club: { slug: string; nameFa: string }
}

const reviews = ref<AdminReview[]>([])
const pending = ref(false)
const loadError = ref('')
const hiddenOnly = ref(false)
const actionId = ref<string | null>(null)
const actionError = ref('')

async function load() {
  if (!secret.value) return
  pending.value = true
  loadError.value = ''
  actionError.value = ''
  try {
    const params = new URLSearchParams()
    if (hiddenOnly.value) params.set('hidden', '1')
    const data = await adminFetch<{ reviews: AdminReview[] }>(`/api/admin/reviews?${params}`)
    reviews.value = data.reviews
  }
  catch (err: unknown) {
    const status = (err as { statusCode?: number })?.statusCode
    if (status === 403) {
      loadError.value = t('admin.invalidSecret')
      clearSecret()
    }
    else {
      loadError.value = t('common.error')
    }
  }
  finally {
    pending.value = false
  }
}

watch([secret, hiddenOnly], () => { void load() }, { immediate: true })

async function moderate(row: AdminReview, action: 'hide' | 'unhide') {
  if (!secret.value || actionId.value) return
  actionId.value = row.id
  actionError.value = ''
  try {
    await adminFetch(`/api/admin/reviews/${row.id}`, {
      method: 'POST',
      body: { action },
    })
    await load()
  }
  catch {
    actionError.value = t('common.error')
  }
  finally {
    actionId.value = null
  }
}
</script>

<template>
  <div class="space-y-4 p-4 md:p-6">
    <header>
      <h1 class="tail-page-title">{{ t('reviews.admin.title') }}</h1>
      <p class="text-sm text-brand-gray-600">{{ t('reviews.admin.subtitle') }}</p>
    </header>

    <label class="flex items-center gap-2 text-sm text-brand-navy">
      <input v-model="hiddenOnly" type="checkbox" class="size-4">
      {{ t('reviews.admin.filterHidden') }}
    </label>

    <p v-if="loadError" class="canva-flash-error">{{ loadError }}</p>
    <p v-if="actionError" class="canva-flash-error">{{ actionError }}</p>

    <AppAsyncState :pending="pending" :error="loadError" :empty="Boolean(secret) && !pending && !reviews.length">
      <ul class="space-y-3">
        <li v-for="row in reviews" :key="row.id" class="ios-card p-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p class="font-bold text-brand-navy">{{ row.club.nameFa }}</p>
              <p class="text-xs text-brand-gray-500">{{ row.authorName }} · ★ {{ formatNumber(row.rating) }}</p>
            </div>
            <span
              v-if="row.hiddenAt"
              class="rounded-none bg-brand-gray-100 px-2 py-1 text-xs font-bold text-brand-gray-700"
            >{{ t('reviews.admin.hiddenBadge') }}</span>
          </div>
          <p class="mt-2 text-sm text-brand-gray-600 text-start">{{ row.body }}</p>
          <p class="mt-1 text-xs text-brand-gray-500">{{ formatIsoDate(row.publishedAt.slice(0, 10)) }}</p>
          <button
            type="button"
            class="canva-gate-btn-secondary mt-3 text-xs"
            :disabled="actionId === row.id"
            @click="moderate(row, row.hiddenAt ? 'unhide' : 'hide')"
          >
            {{ row.hiddenAt ? t('reviews.admin.unhide') : t('reviews.admin.hide') }}
          </button>
        </li>
      </ul>
    </AppAsyncState>
  </div>
</template>