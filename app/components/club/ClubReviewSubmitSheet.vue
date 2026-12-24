<script setup lang="ts">
import type { ClubReviewEligibilityCode } from '#shared/clubReview.ts'

const props = defineProps<{
  open: boolean
  clubName: string
  bookingId: string | null
  eligibilityCode: ClubReviewEligibilityCode | null
}>()

const emit = defineEmits<{ close: [] ; submitted: [] }>()

const { t } = useI18n()
const { fetchErrorMessage } = useFetchError()
const rating = ref(5)
const body = ref('')
const pending = ref(false)
const error = ref('')

watch(() => props.open, (open) => {
  if (open) {
    rating.value = 5
    body.value = ''
    error.value = ''
    pending.value = false
  }
})

const hintKey = computed(() => {
  const code = props.eligibilityCode
  if (!code || code === 'eligible') return ''
  return `reviews.eligibility.${code}` as const
})

async function submit() {
  if (!props.bookingId || props.eligibilityCode !== 'eligible' || pending.value) return
  pending.value = true
  error.value = ''
  try {
    await $fetch('/api/reviews', {
      method: 'POST',
      body: {
        bookingId: props.bookingId,
        rating: rating.value,
        body: body.value,
      },
    })
    emit('submitted')
    emit('close')
  }
  catch (err: unknown) {
    error.value = fetchErrorMessage(err, t('common.error'))
  }
  finally {
    pending.value = false
  }
}
</script>

<template>
  <AppModal
    :open="open"
    popup-redesign
    sheet
    max-width-class="canva-phone-shell max-w-sm"
    :title="t('reviews.submitTitle')"
    :subtitle="clubName"
    @close="emit('close')"
  >
    <div class="space-y-4 text-start">
      <p v-if="hintKey" class="text-sm text-brand-gray-600 text-start">
        {{ t(hintKey) }}
      </p>
      <template v-else>
        <div class="popup-redesign-stars-wrap">
          <ClubReviewStars v-model="rating" :label="t('reviews.ratingLabel')" />
        </div>
        <label class="block space-y-2 text-start">
          <span class="text-sm font-bold text-brand-navy">{{ t('reviews.bodyOptionalLabel') }}</span>
          <textarea
            v-model="body"
            class="popup-redesign-review-text w-full border border-brand-gray-200 bg-white p-3 text-sm text-brand-navy"
            rows="3"
            :placeholder="t('reviews.bodyPlaceholder')"
          />
        </label>
        <p v-if="error" role="alert" class="text-sm text-brand-primary text-start">{{ error }}</p>
      </template>
    </div>
    <template v-if="!hintKey" #footer>
      <button
        type="button"
        class="canva-gate-btn-primary w-full"
        :class="{ 'canva-cta-busy': pending }"
        :disabled="pending || eligibilityCode !== 'eligible' || !bookingId"
        @click="submit"
      >
        {{ pending ? t('common.loading') : t('reviews.submit') }}
      </button>
    </template>
  </AppModal>
</template>