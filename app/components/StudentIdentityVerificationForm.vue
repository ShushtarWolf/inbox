<script setup lang="ts">
import type { StudentCardClubRef } from '#shared/studentCardCopy.ts'

const props = defineProps<{
  programId: string
  programPercent: number
  club?: StudentCardClubRef | null
  disabled?: boolean
  initialStatus?: string | null
  /** Owner rejection note — shown when initialStatus is REJECTED. */
  initialRejectReason?: string | null
  backTo?: string
}>()

const emit = defineEmits<{
  submitted: []
}>()

const { t } = useI18n()
const { formatNumber } = useFormatters()
const clubRef = computed(() => props.club ?? null)
const { cardImageLabel } = useStudentCardCopy(clubRef)
const { fetchErrorMessage } = useFetchError()

const fullName = ref('')
const studentNumber = ref('')
useAsciiDigits(studentNumber)
const proofUrl = ref('')
const ownershipConfirmed = ref(false)
const submitting = ref(false)
const formError = ref('')
const success = ref(false)

const blocked = computed(() =>
  props.disabled
  || props.initialStatus === 'PENDING'
  || props.initialStatus === 'APPROVED'
  || success.value,
)

const isReviewing = computed(() =>
  success.value || props.initialStatus === 'PENDING',
)

async function submit() {
  if (blocked.value || submitting.value) return
  formError.value = ''
  if (!ownershipConfirmed.value) {
    formError.value = t('studentVerify.errors.ownership')
    return
  }
  if (!fullName.value.trim()) {
    formError.value = t('studentVerify.errors.fullName')
    return
  }
  if (!studentNumber.value.trim()) {
    formError.value = t('studentVerify.errors.studentNumber')
    return
  }
  if (!proofUrl.value) {
    formError.value = t('studentVerify.errors.proof')
    return
  }

  submitting.value = true
  try {
    await $fetch('/api/discount-applications', {
      method: 'POST',
      body: {
        programId: props.programId,
        proofUrls: [proofUrl.value],
        fullName: fullName.value.trim(),
        studentNumber: studentNumber.value.trim(),
        ownershipConfirmed: ownershipConfirmed.value,
      },
    })
    success.value = true
    emit('submitted')
  }
  catch (err) {
    const msg = fetchErrorMessage(err, t('common.error'))
    const statusMessage = typeof err === 'object' && err && 'data' in err
      ? (err as { data?: { statusMessage?: string } }).data?.statusMessage
      : undefined
    if (statusMessage === 'STUDENT_NUMBER_ALREADY_APPROVED') {
      formError.value = t('studentVerify.errors.duplicateStudentNumber')
    }
    else if (statusMessage === 'DISCOUNT_APPLICATION_RATE_LIMITED') {
      formError.value = t('studentVerify.errors.rateLimited')
    }
    else if (statusMessage === 'OWNERSHIP_REQUIRED') {
      formError.value = t('studentVerify.errors.ownership')
    }
    else if (statusMessage === 'Application already pending') {
      formError.value = t('studentVerify.status.pending')
    }
    else {
      formError.value = msg
    }
  }
  finally {
    submitting.value = false
  }
}
</script>

<template>
  <form class="venus-form-stack space-y-3 text-start" @submit.prevent="submit">
    <p class="text-xs text-brand-gray-600">
      {{ t('studentVerify.formIntro', { percent: formatNumber(programPercent) }) }}
    </p>

    <AppFormField :label="t('studentVerify.fullName')">
      <input
        v-model="fullName"
        class="neo-input"
        autocomplete="name"
        :disabled="blocked || submitting"
        :placeholder="t('studentVerify.fullNamePlaceholder')"
      >
    </AppFormField>

    <AppFormField :label="t('studentVerify.studentNumber')">
      <input
        v-model="studentNumber"
        class="neo-input tabular-nums"
        dir="ltr"
        inputmode="numeric"
        autocomplete="off"
        :disabled="blocked || submitting"
        :placeholder="t('studentVerify.studentNumberPlaceholder')"
      >
    </AppFormField>

    <fieldset :disabled="blocked || submitting" class="contents">
      <AppImageUpload
        :model-value="proofUrl"
        :label="cardImageLabel"
        label-test-id="student-card-upload-label"
        @update:model-value="(url) => { proofUrl = url }"
      />
    </fieldset>
    <p class="text-xs text-brand-gray-600">{{ t('studentVerify.cardImageHint') }}</p>

    <div
      v-if="isReviewing"
      class="space-y-2 border border-[rgba(182,138,59,.35)] bg-[#f3e9d3] px-3 py-3 text-start"
      role="status"
    >
      <p class="text-sm font-bold text-brand-navy">{{ t('studentVerify.status.reviewing') }}</p>
      <p class="text-xs text-brand-gray-600">{{ t('studentVerify.status.pending') }}</p>
    </div>
    <p v-else-if="initialStatus === 'APPROVED'" class="text-sm font-bold text-emerald-800" role="status">
      {{ t('studentVerify.status.approved', { percent: formatNumber(programPercent) }) }}
    </p>
    <div
      v-else-if="initialStatus === 'REJECTED'"
      class="space-y-1 text-start"
      role="status"
      data-testid="student-verify-rejected"
    >
      <p class="text-sm text-brand-primary">{{ t('studentVerify.status.rejected') }}</p>
      <p
        v-if="initialRejectReason?.trim()"
        class="text-xs text-brand-gray-600"
        data-testid="student-verify-reject-reason"
      >
        <span class="font-bold text-brand-navy">{{ t('studentVerify.rejectReasonLabel') }}</span>
        {{ initialRejectReason.trim() }}
      </p>
    </div>

    <p v-if="formError" class="venus-alert-error" role="alert">{{ formError }}</p>

    <label
      v-if="!isReviewing"
      for="student-verify-ownership"
      class="flex items-start gap-2 text-sm leading-relaxed text-brand-navy"
    >
      <input
        id="student-verify-ownership"
        v-model="ownershipConfirmed"
        type="checkbox"
        class="mt-0.5 size-4 shrink-0 accent-brand-primary"
        :disabled="blocked || submitting"
        :aria-invalid="Boolean(formError) && !ownershipConfirmed"
      >
      <span>{{ t('studentVerify.ownershipConfirm') }}</span>
    </label>

    <button
      v-if="!isReviewing"
      type="submit"
      class="canva-black-cta"
      :disabled="blocked || submitting || !ownershipConfirmed"
    >
      {{ submitting ? t('common.loading') : t('studentVerify.submit') }}
    </button>

    <NuxtLink
      v-if="backTo && (isReviewing || initialStatus === 'APPROVED')"
      :to="backTo"
      class="canva-gate-btn-secondary block w-full text-center"
    >
      {{ t('studentVerify.backHome') }}
    </NuxtLink>
  </form>
</template>
