<script setup lang="ts">
type PublicReview = {
  id: string
  rating: number
  body: string
  authorName: string
  publishedAt: string
  ownerReply?: string | null
  ownerRepliedAt?: string | null
}

const props = defineProps<{
  slug: string
  reviewSummary?: { count: number; average: number }
  initialReviews?: PublicReview[]
  canSubmit: boolean
  eligibilityCode: string | null
  eligibleBookingId: string | null
  clubName: string
}>()

const emit = defineEmits<{ refreshed: [] }>()

const { t } = useI18n()
const { formatNumber, formatIsoDate } = useFormatters()

const reviews = ref<PublicReview[]>([...(props.initialReviews || [])])
const total = ref(props.reviewSummary?.count ?? reviews.value.length)
const page = ref(1)
const loadingMore = ref(false)
const sheetOpen = ref(false)

const summary = computed(() => {
  const raw = props.reviewSummary ?? { count: total.value, average: 0 }
  const average = typeof raw.average === 'number' && Number.isFinite(raw.average) ? raw.average : 0
  return { count: raw.count, average }
})

watch(() => props.initialReviews, (rows) => {
  reviews.value = [...(rows || [])]
})

async function loadMore() {
  if (loadingMore.value) return
  loadingMore.value = true
  try {
    const nextPage = page.value + 1
    const data = await $fetch<{
      reviews: PublicReview[]
      total: number
      hasMore: boolean
    }>(`/api/clubs/${props.slug}/reviews`, { query: { page: nextPage } })
    reviews.value = [...reviews.value, ...data.reviews]
    total.value = data.total
    page.value = nextPage
  }
  finally {
    loadingMore.value = false
  }
}

const hasMore = computed(() => reviews.value.length < total.value)

function onSubmitted() {
  emit('refreshed')
}
</script>

<template>
  <section class="canva-club-detail-section canva-club-detail-reviews">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h2 class="canva-club-detail-section-title !mb-0">{{ t('clubs.athleteReviews') }}</h2>
      <p v-if="summary.count > 0 && summary.average > 0" class="text-sm text-brand-navy tabular-nums">
        <span class="canva-court-card-star" aria-hidden="true">★</span>
        {{ formatNumber(Number(summary.average.toFixed(1))) }}
        ·
        {{ t('reviews.countLabel', { count: formatNumber(summary.count) }) }}
      </p>
    </div>

    <button
      v-if="canSubmit"
      type="button"
      class="canva-gate-btn-secondary mt-3 w-full sm:w-auto"
      @click="sheetOpen = true"
    >
      {{ t('reviews.submitCta') }}
    </button>
    <p
      v-else-if="eligibilityCode && eligibilityCode !== 'eligible'"
      class="mt-2 text-sm text-brand-gray-600 text-start"
    >
      {{ t(`reviews.eligibility.${eligibilityCode}`) }}
    </p>

    <div v-if="reviews.length" class="canva-club-reviews mt-4">
      <article v-for="item in reviews" :key="item.id" class="canva-club-review">
        <div class="flex items-center justify-between gap-3">
          <p class="text-sm font-bold text-brand-navy">{{ item.authorName }}</p>
          <p class="canva-court-card-rating !mt-0 text-brand-navy">
            <span class="canva-court-card-star" aria-hidden="true">★</span>
            {{ formatNumber(item.rating) }}
          </p>
        </div>
        <p v-if="item.body" class="mt-1 text-sm text-brand-gray-600 text-start">{{ item.body }}</p>
        <p v-if="item.publishedAt" class="mt-1 text-xs text-brand-gray-500">
          {{ formatIsoDate(item.publishedAt.slice(0, 10)) }}
        </p>
        <div v-if="item.ownerReply" class="mt-2 border-s-2 border-brand-mustard ps-3 text-start">
          <p class="text-xs font-bold text-brand-navy">{{ t('reviews.ownerReplyLabel') }}</p>
          <p class="text-sm text-brand-gray-600">{{ item.ownerReply }}</p>
        </div>
      </article>
    </div>
    <div v-else class="canva-club-reviews-empty">
      {{ t('clubs.reviewsEmpty') }}
    </div>

    <button
      v-if="hasMore"
      type="button"
      class="canva-gate-btn-secondary mt-4 w-full"
      :disabled="loadingMore"
      @click="loadMore"
    >
      {{ loadingMore ? t('common.loading') : t('reviews.loadMore') }}
    </button>

    <ClubReviewSubmitSheet
      :open="sheetOpen"
      :club-name="clubName"
      :booking-id="eligibleBookingId"
      :eligibility-code="(eligibilityCode as any) || null"
      @close="sheetOpen = false"
      @submitted="onSubmitted"
    />
  </section>
</template>