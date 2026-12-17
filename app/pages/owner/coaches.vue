<script setup lang="ts">
definePageMeta({ layout: 'dashboard-owner', middleware: ['auth', 'role'], role: 'CLUB_ADMIN', ssr: false })

type AffiliatedCoach = {
  id: string
  coachId: string
  nameFa: string
  nameEn: string
  phone: string
  sessionPrice: number
  clubSessionPrice: number | null
  status: 'ACTIVE' | 'PENDING'
  approvalStatus: string
}

const { t } = useI18n()
const { formatPhone, formatCurrency } = useFormatters()
const { fetchErrorMessage } = useFetchError()

const { data, pending, error, refresh } = await useAuthedFetch<AffiliatedCoach[]>('/api/owner/coaches/affiliated')
useOwnerClubRefresh(refresh)

const showModal = ref(false)
const step = ref<'form' | 'otp'>('form')
const invitePhone = ref('')
const inviteName = ref('')
const inviteClubPrice = ref('')
const otpCode = ref('')
const inviteError = ref('')
const inviteSuccess = ref('')
const submitting = ref(false)
const lastMode = ref<'otp' | 'collaboration_request' | null>(null)
const debugOtp = ref<string | undefined>()

watchAsciiDigits(() => invitePhone.value, (next) => { invitePhone.value = next })
watchAsciiDigits(() => otpCode.value, (next) => { otpCode.value = next })

function openAdd() {
  step.value = 'form'
  invitePhone.value = ''
  inviteName.value = ''
  inviteClubPrice.value = ''
  otpCode.value = ''
  inviteError.value = ''
  inviteSuccess.value = ''
  lastMode.value = null
  debugOtp.value = undefined
  showModal.value = true
}

function closeModal() {
  showModal.value = false
}

function statusLabel(row: AffiliatedCoach) {
  const key = `owner.coachesPage.status.${row.status}`
  return t(key)
}

async function submitInvite() {
  inviteError.value = ''
  inviteSuccess.value = ''
  submitting.value = true
  try {
    if (step.value === 'form') {
      const res = await $fetch<{
        mode: 'otp' | 'collaboration_request'
        debugCode?: string
      }>('/api/owner/coaches/invite', {
        method: 'POST',
        body: {
          phone: invitePhone.value,
          name: inviteName.value,
          clubSessionPrice: inviteClubPrice.value.trim() || undefined,
        },
      })
      lastMode.value = res.mode
      if (res.mode === 'collaboration_request') {
        inviteSuccess.value = t('owner.coachesPage.collaborationSent')
        await refresh()
        closeModal()
        return
      }
      debugOtp.value = res.debugCode
      step.value = 'otp'
      inviteSuccess.value = t('owner.coachesPage.otpSent')
      return
    }

    await $fetch('/api/owner/coaches/verify-otp', {
      method: 'POST',
      body: {
        phone: invitePhone.value,
        code: otpCode.value,
        name: inviteName.value,
      },
    })
    inviteSuccess.value = t('owner.coachesPage.affiliated')
    await refresh()
    closeModal()
  }
  catch (err: unknown) {
    inviteError.value = fetchErrorMessage(err, t('common.error'))
  }
  finally {
    submitting.value = false
  }
}
</script>

<template>
  <div class="owner-page space-y-4 p-4 md:p-6">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 class="text-start text-lg font-bold text-brand-navy">
          {{ t('owner.coachesPage.title') }}
        </h1>
        <p class="mt-1 text-start text-xs text-brand-gray-600">
          {{ t('owner.coachesPage.subtitle') }}
        </p>
      </div>
      <button
        type="button"
        class="canva-btn canva-btn-primary px-4 py-2 text-sm"
        @click="openAdd"
      >
        {{ t('owner.coachesPage.addCoach') }}
      </button>
    </div>

    <p
      v-if="inviteSuccess && !showModal"
      class="rounded border border-brand-green/30 bg-brand-green-soft px-3 py-2 text-start text-sm text-brand-green"
      role="status"
    >
      {{ inviteSuccess }}
    </p>

    <AppAsyncState :pending="pending" :error="error" :empty="!data?.length" skeleton-variant="table">
      <ul class="divide-y divide-[var(--line)] border border-[var(--line)] bg-white">
        <li
          v-for="row in data"
          :key="row.id"
          class="flex flex-wrap items-start justify-between gap-3 px-3 py-3"
        >
          <div class="min-w-0 text-start">
            <p class="font-bold text-brand-navy">
              {{ row.nameFa || row.nameEn }}
            </p>
            <p v-if="row.phone" class="mt-0.5 text-xs text-brand-gray-600">
              <bdi dir="ltr">{{ formatPhone(row.phone) }}</bdi>
            </p>
            <p v-if="row.clubSessionPrice != null" class="mt-1 text-xs text-brand-gray-600">
              {{ t('owner.coachesPage.clubPrice') }}:
              <span class="tabular-nums font-bold text-brand-navy">{{ formatCurrency(row.clubSessionPrice) }}</span>
            </p>
          </div>
          <div class="text-end text-xs">
            <span
              class="inline-block border px-2 py-1 font-bold"
              :class="row.status === 'ACTIVE' ? 'border-brand-green/40 bg-brand-green-soft text-brand-green' : 'border-brand-mustard/40 bg-brand-mustard-soft text-brand-mustard'"
            >
              {{ statusLabel(row) }}
            </span>
            <p v-if="row.approvalStatus !== 'APPROVED'" class="mt-1 text-brand-gray-500">
              {{ t('owner.coachesPage.marketplacePending') }}
            </p>
          </div>
        </li>
      </ul>
    </AppAsyncState>

    <AppModal
      :open="showModal"
      :title="step === 'otp' ? t('owner.coachesPage.otpTitle') : t('owner.coachesPage.addTitle')"
      @close="closeModal"
    >
      <form class="space-y-4" @submit.prevent="submitInvite">
        <template v-if="step === 'form'">
          <AppFormField :label="t('owner.coachesPage.name')">
            <input
              v-model="inviteName"
              type="text"
              class="canva-input w-full"
              required
              autocomplete="name"
            >
          </AppFormField>
          <AppFormField :label="t('owner.coachesPage.phone')">
            <input
              v-model="invitePhone"
              type="tel"
              inputmode="tel"
              class="canva-input w-full"
              dir="ltr"
              required
              autocomplete="tel"
            >
          </AppFormField>
          <AppFormField :label="t('owner.coachesPage.clubPriceOptional')">
            <input
              v-model="inviteClubPrice"
              type="text"
              inputmode="numeric"
              class="canva-input w-full"
              dir="ltr"
              :placeholder="t('owner.coachesPage.clubPricePlaceholder')"
            >
          </AppFormField>
          <p class="text-start text-xs text-brand-gray-600">
            {{ t('owner.coachesPage.otpHint') }}
          </p>
        </template>
        <template v-else>
          <p class="text-start text-sm text-brand-gray-600">
            {{ t('owner.coachesPage.otpHintOwner') }}
          </p>
          <AppFormField :label="t('owner.coachesPage.otpCode')">
            <input
              v-model="otpCode"
              type="text"
              inputmode="numeric"
              maxlength="6"
              class="canva-input w-full tracking-widest"
              dir="ltr"
              required
              autocomplete="one-time-code"
            >
          </AppFormField>
          <p v-if="debugOtp" class="text-start text-xs text-brand-gray-500">
            {{ t('owner.coachesPage.debugOtp') }}: <bdi dir="ltr">{{ debugOtp }}</bdi>
          </p>
        </template>

        <p v-if="inviteError" class="text-start text-sm text-brand-crimson" role="alert">
          {{ inviteError }}
        </p>
        <p v-else-if="inviteSuccess && step === 'otp'" class="text-start text-sm text-brand-green" role="status">
          {{ inviteSuccess }}
        </p>

        <div class="flex flex-wrap gap-2 pt-2">
          <button
            type="submit"
            class="canva-btn canva-btn-primary flex-1 px-4 py-2 text-sm"
            :disabled="submitting"
          >
            {{ step === 'otp' ? t('owner.coachesPage.confirmOtp') : t('owner.coachesPage.sendInvite') }}
          </button>
          <button
            v-if="step === 'otp'"
            type="button"
            class="canva-btn canva-btn-secondary px-4 py-2 text-sm"
            :disabled="submitting"
            @click="step = 'form'"
          >
            {{ t('common.back') }}
          </button>
        </div>
      </form>
    </AppModal>
  </div>
</template>