<script setup lang="ts">
const props = defineProps<{
  clubId: string
  clubSlug?: string
}>()

const localePath = useLocalePath()

const { t } = useI18n()
const { formatNumber } = useFormatters()
const { localizedField } = useLocalizedField()
const { user } = useAuth()
const { openLogin } = useAuthFlow()
const { fetchErrorMessage } = useFetchError()

type Program = {
  id: string
  titleFa: string
  titleEn: string | null
  percent: number
  instructionsFa: string | null
  instructionsEn: string | null
  validityMonths: number | null
  verificationKind?: string
  studentCardTier?: string | null
}

type Eligibility = {
  programs: Program[]
  membership: {
    id: string
    programId: string
    percent: number
    labelFa: string
    labelEn: string | null
    code: string
    expiresAt: string | null
  } | null
  applicationByProgramId: Record<string, {
    id: string
    status: string
    rejectReason: string | null
  }>
}

const eligibility = ref<Eligibility | null>(null)
const loading = ref(false)
const applyProgram = ref<Program | null>(null)
const proofUrls = ref<string[]>([])
const note = ref('')
const ownershipConfirmed = ref(false)
const submitting = ref(false)
const formError = ref('')
const proofSlot = ref(0)
const proofInput0 = ref<HTMLInputElement | null>(null)
const proofInput1 = ref<HTMLInputElement | null>(null)
const {
  uploading: proofUploading,
  error: proofError,
  showFailure: proofFailure,
  accept: proofAccept,
  askPick: askProofPick,
  dismissFailure: dismissProofFailure,
  upload: uploadProof,
} = useImageUpload()

async function load() {
  if (!props.clubId) return
  loading.value = true
  try {
    eligibility.value = await $fetch<Eligibility>('/api/discounts/eligibility', {
      query: { clubId: props.clubId },
    })
  }
  catch {
    eligibility.value = null
  }
  finally {
    loading.value = false
  }
}

watch(() => props.clubId, () => { load() }, { immediate: true })
watch(user, () => { load() })

const programs = computed(() => eligibility.value?.programs || [])
const membership = computed(() => eligibility.value?.membership || null)
const visible = computed(() => programs.value.length > 0 || Boolean(membership.value))

function statusFor(programId: string) {
  return eligibility.value?.applicationByProgramId?.[programId]?.status || null
}

function rejectReasonFor(programId: string) {
  const reason = eligibility.value?.applicationByProgramId?.[programId]?.rejectReason
  return reason?.trim() || ''
}

function openApply(program: Program) {
  if (!user.value) {
    openLogin()
    return
  }
  applyProgram.value = program
  proofUrls.value = []
  note.value = ''
  ownershipConfirmed.value = false
  formError.value = ''
  proofSlot.value = 0
}

function closeApply() {
  if (submitting.value) return
  applyProgram.value = null
  formError.value = ''
}

function onProof(url: string) {
  if (!url) return
  const next = [...proofUrls.value]
  if (proofSlot.value === 0) next[0] = url
  else next[1] = url
  proofUrls.value = next.filter(Boolean).slice(0, 2)
}

function openProofPicker(slot: 0 | 1) {
  proofSlot.value = slot
  askProofPick(() => {
    const input = slot === 0 ? proofInput0.value : proofInput1.value
    input?.click()
  })
}

async function onProofFile(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  target.value = ''
  if (!file) return
  const result = await uploadProof(file)
  if (result?.url) onProof(result.url)
}

async function submitApply() {
  if (!applyProgram.value || submitting.value) return
  if (!proofUrls.value.length) {
    formError.value = t('clubs.discountProofRequired')
    return
  }
  if (!ownershipConfirmed.value) {
    formError.value = t('clubs.discountOwnershipRequired')
    return
  }
  submitting.value = true
  formError.value = ''
  try {
    await $fetch('/api/discount-applications', {
      method: 'POST',
      body: {
        programId: applyProgram.value.id,
        proofUrls: proofUrls.value,
        note: note.value.trim() || null,
        ownershipConfirmed: ownershipConfirmed.value,
      },
    })
    submitting.value = false
    closeApply()
    await load()
  }
  catch (err) {
    formError.value = fetchErrorMessage(err, t('common.error'))
  }
  finally {
    submitting.value = false
  }
}
</script>

<template>
  <section v-if="visible && !loading" class="canva-club-detail-section text-start">
    <h2 class="canva-club-detail-section-title">{{ t('clubs.discountProgramsTitle') }}</h2>

    <p
      v-if="membership"
      class="mb-2 text-sm font-bold text-emerald-800"
      role="status"
    >
      {{ t('clubs.discountActive', {
        label: membership.labelFa,
        percent: formatNumber(membership.percent),
      }) }}
    </p>

    <ul class="space-y-2">
      <li
        v-for="program in programs"
        :key="program.id"
        class="border border-[rgba(44,44,42,.08)] bg-white p-3"
      >
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <p class="font-bold text-brand-navy">
              {{ localizedField(program, 'titleFa', 'titleEn') || program.titleFa }}
              | {{ t('owner.discountsPage.percentLabel', { percent: formatNumber(program.percent) }) }}
            </p>
            <p
              v-if="localizedField(program, 'instructionsFa', 'instructionsEn')"
              class="mt-1 text-xs text-brand-gray-600"
            >
              {{ localizedField(program, 'instructionsFa', 'instructionsEn') }}
            </p>
            <p v-if="statusFor(program.id) === 'PENDING'" class="mt-1 text-xs font-bold text-amber-700">
              {{ t('clubs.discountPending') }}
            </p>
            <template v-else-if="statusFor(program.id) === 'REJECTED'">
              <p class="mt-1 text-xs text-brand-primary">
                {{ t('clubs.discountRejected') }}
              </p>
              <p
                v-if="rejectReasonFor(program.id)"
                class="mt-1 text-xs text-brand-gray-600"
                data-testid="club-discount-reject-reason"
              >
                <span class="font-bold text-brand-navy">{{ t('studentVerify.rejectReasonLabel') }}</span>
                {{ rejectReasonFor(program.id) }}
              </p>
            </template>
            <p
              v-else-if="membership?.programId === program.id"
              class="mt-1 text-xs font-bold text-emerald-700"
            >
              {{ t('clubs.discountApproved') }}
            </p>
          </div>
          <NuxtLink
            v-if="program.verificationKind === 'STUDENT' && props.clubSlug"
            :to="localePath(`/athlete/student-verify/${props.clubSlug}?programId=${program.id}`)"
            class="shrink-0 text-xs font-bold text-brand-primary"
          >
            {{ t('studentVerify.clubCta') }}
          </NuxtLink>
          <button
            v-else-if="membership?.programId !== program.id && statusFor(program.id) !== 'PENDING'"
            type="button"
            class="shrink-0 text-xs font-bold text-brand-primary"
            @click="openApply(program)"
          >
            {{ statusFor(program.id) === 'REJECTED' ? t('clubs.discountReapply') : t('clubs.discountApplyCta') }}
          </button>
        </div>
      </li>
    </ul>

    <AppModal
      :open="Boolean(applyProgram)"
      sheet
      popup-redesign
      redesign-tall
      :title="t('clubs.discountApplyTitle')"
      max-width-class="canva-phone-shell max-w-sm"
      @close="closeApply"
    >
      <div v-if="applyProgram" class="popup-redesign-discount text-start">
        <p class="popup-redesign-discount-title">
          {{ localizedField(applyProgram, 'titleFa', 'titleEn') || applyProgram.titleFa }}
          <span>| {{ t('owner.discountsPage.percentLabel', { percent: formatNumber(applyProgram.percent) }) }}</span>
        </p>
        <p
          v-if="localizedField(applyProgram, 'instructionsFa', 'instructionsEn')"
          class="popup-redesign-hint"
        >
          {{ localizedField(applyProgram, 'instructionsFa', 'instructionsEn') }}
        </p>

        <button type="button" class="popup-redesign-upload" :disabled="proofUploading || submitting" @click="openProofPicker(0)">
          <span class="popup-redesign-upload-ic" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4" /></svg>
          </span>
          <span class="popup-redesign-upload-tx">
            <b>{{ t('clubs.discountProof1') }}</b>
            <small>{{ proofUrls[0] ? t('clubs.discountProofReady') : t('clubs.discountProofHint') }}</small>
          </span>
          <span class="popup-redesign-upload-go">{{ proofUploading && proofSlot === 0 ? t('upload.uploading') : t('clubs.discountPickFile') }}</span>
        </button>
        <button type="button" class="popup-redesign-upload" :disabled="proofUploading || submitting" @click="openProofPicker(1)">
          <span class="popup-redesign-upload-ic" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4" /></svg>
          </span>
          <span class="popup-redesign-upload-tx">
            <b>{{ t('clubs.discountProof2') }}</b>
            <small>{{ proofUrls[1] ? t('clubs.discountProofReady') : t('clubs.discountProofHint') }}</small>
          </span>
          <span class="popup-redesign-upload-go">{{ proofUploading && proofSlot === 1 ? t('upload.uploading') : t('clubs.discountPickFile') }}</span>
        </button>
        <input
          ref="proofInput0"
          type="file"
          :accept="proofAccept"
          class="pointer-events-none absolute h-px w-px overflow-hidden opacity-0"
          tabindex="-1"
          aria-hidden="true"
          @change="onProofFile"
        >
        <input
          ref="proofInput1"
          type="file"
          :accept="proofAccept"
          class="pointer-events-none absolute h-px w-px overflow-hidden opacity-0"
          tabindex="-1"
          aria-hidden="true"
          @change="onProofFile"
        >
        <AppUploadSheets
          :failure-open="proofFailure"
          :failure-message="proofError"
          @close-failure="dismissProofFailure"
        />

        <label class="popup-redesign-field">
          <span>{{ t('clubs.discountNote') }}</span>
          <input v-model="note" :placeholder="t('clubs.discountNotePlaceholder')">
        </label>

        <p class="popup-redesign-hint">
          {{ t('clubs.discountOwnershipHint') }}
        </p>

        <label
          for="club-discount-ownership"
          class="popup-redesign-check"
        >
          <input
            id="club-discount-ownership"
            v-model="ownershipConfirmed"
            type="checkbox"
            :disabled="submitting"
            :aria-invalid="Boolean(formError) && !ownershipConfirmed"
          >
          <span>{{ t('clubs.discountOwnershipConfirm') }}</span>
        </label>

        <p v-if="formError" class="venus-alert-error">{{ formError }}</p>
      </div>
      <template #footer>
        <button
          type="button"
          class="popup-redesign-btn-dark"
          :disabled="submitting || !proofUrls.length || !ownershipConfirmed"
          @click="submitApply"
        >
          {{ submitting ? t('common.loading') : t('clubs.discountSubmit') }}
        </button>
        <button type="button" class="canva-gate-btn-secondary" :disabled="submitting" @click="closeApply">
          {{ t('common.close') }}
        </button>
      </template>
    </AppModal>
  </section>
</template>
