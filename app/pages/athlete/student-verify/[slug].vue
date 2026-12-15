<script setup lang="ts">
import { PILOT_CLUB_SLUG } from '#shared/pilotClub.ts'
import { studentCardRequestTitleFa } from '#shared/studentCardRequestLabel.ts'
import { sortStudentDiscountPrograms, type StudentCardTier } from '#shared/studentCardTier.ts'

definePageMeta({
  layout: 'dashboard-athlete',
  middleware: ['auth', 'role'],
  role: 'ATHLETE',
  ssr: false,
})

const route = useRoute()
const localePath = useLocalePath()
const { t } = useI18n()
const { formatNumber } = useFormatters()
const { localizedField } = useLocalizedField()

const slug = computed(() => String(route.params.slug || '').trim())

type Program = {
  id: string
  titleFa: string
  titleEn: string | null
  percent: number
  instructionsFa: string | null
  instructionsEn: string | null
  verificationKind: string
  studentCardTier: StudentCardTier | null
}

type Eligibility = {
  programs: Program[]
  membership: { programId: string; percent: number; labelFa: string } | null
  applicationByProgramId: Record<string, { status: string; rejectReason: string | null }>
}

const clubPending = ref(true)
const clubError = ref<unknown>(null)
const clubName = ref('')
const clubId = ref('')

const eligibility = ref<Eligibility | null>(null)
const eligibilityPending = ref(true)

const studentPrograms = computed(() =>
  sortStudentDiscountPrograms(
    (eligibility.value?.programs || []).filter((p) => p.verificationKind === 'STUDENT'),
  ),
)

const selectedProgramId = ref<string>('')

function syncSelectedProgramId() {
  const programs = studentPrograms.value
  if (!programs.length) {
    selectedProgramId.value = ''
    return
  }
  const fromQuery = typeof route.query.programId === 'string' ? route.query.programId : ''
  if (fromQuery && programs.some((p) => p.id === fromQuery)) {
    selectedProgramId.value = fromQuery
    return
  }
  if (selectedProgramId.value && programs.some((p) => p.id === selectedProgramId.value)) return
  selectedProgramId.value = programs[0]!.id
}

const studentProgram = computed(() =>
  studentPrograms.value.find((p) => p.id === selectedProgramId.value) || null,
)

watch(studentPrograms, () => { syncSelectedProgramId() }, { immediate: true })
watch(() => route.query.programId, () => { syncSelectedProgramId() })

const applicationStatus = computed(() => {
  const prog = studentProgram.value
  if (!prog) return null
  if (eligibility.value?.membership?.programId === prog.id) return 'APPROVED'
  return eligibility.value?.applicationByProgramId?.[prog.id]?.status || null
})

const applicationRejectReason = computed(() => {
  const prog = studentProgram.value
  if (!prog) return null
  return eligibility.value?.applicationByProgramId?.[prog.id]?.rejectReason ?? null
})

const backTo = computed(() =>
  slug.value === PILOT_CLUB_SLUG
    ? `/clubs/${slug.value}`
    : '/athlete',
)

const requestPageTitle = computed(() =>
  clubName.value ? studentCardRequestTitleFa(clubName.value) : t('studentVerify.pageTitle'),
)

const selectedProgramLine = computed(() => {
  const prog = studentProgram.value
  if (!prog) return ''
  const title = localizedField(prog, 'titleFa', 'titleEn') || prog.titleFa
  return `${title} — ${t('owner.discountsPage.percentLabel', { percent: formatNumber(prog.percent) })}`
})

const showTierPicker = computed(() => studentPrograms.value.length > 1)

async function loadClub() {
  clubPending.value = true
  clubError.value = null
  try {
    const club = await $fetch<{ id: string; nameFa: string; nameEn?: string | null }>(
      `/api/clubs/${encodeURIComponent(slug.value)}`,
    )
    clubId.value = club.id
    clubName.value = club.nameFa
  }
  catch (err) {
    clubError.value = err
  }
  finally {
    clubPending.value = false
  }
}

async function loadEligibility() {
  if (!clubId.value) return
  eligibilityPending.value = true
  try {
    eligibility.value = await $fetch<Eligibility>('/api/discounts/eligibility', {
      query: { clubId: clubId.value },
    })
  }
  catch {
    eligibility.value = null
  }
  finally {
    eligibilityPending.value = false
  }
}

watch(slug, () => { loadClub() }, { immediate: true })
watch(clubId, () => { loadEligibility() })

async function onSubmitted() {
  await loadEligibility()
}
</script>

<template>
  <div class="venus-page-stack">
    <CanvaSubpageHeader
      :to="backTo"
      :title="requestPageTitle"
      :subtitle="t('studentVerify.pageSubtitle')"
    />

    <AppAsyncState :pending="clubPending || eligibilityPending" :error="clubError" skeleton-variant="default">
      <section
        class="space-y-4 text-start min-[431px]:border min-[431px]:border-brand-gray-200 min-[431px]:p-5"
        style="border-radius: var(--sz-canva-radius);"
      >
        <div>
          <p class="text-xs font-bold text-brand-gray-500">{{ t('studentVerify.sectionActivation') }}</p>
          <h2
            class="mt-1 text-base font-bold text-brand-navy"
            data-testid="student-card-request-title"
          >
            {{ requestPageTitle }}
          </h2>
          <p
            v-if="studentProgram && selectedProgramLine"
            class="mt-1 text-sm text-brand-gray-600"
            data-testid="student-card-program-line"
          >
            {{ selectedProgramLine }}
          </p>
          <fieldset
            v-if="showTierPicker"
            class="mt-3 space-y-2 border-0 p-0"
            data-testid="student-card-tier-picker"
          >
            <legend class="text-xs font-bold text-brand-gray-500">{{ t('studentVerify.tierLegend') }}</legend>
            <label
              v-for="prog in studentPrograms"
              :key="prog.id"
              class="flex cursor-pointer items-start gap-2 border border-[rgba(44,44,42,.08)] bg-white p-3 text-sm text-brand-navy"
            >
              <input
                v-model="selectedProgramId"
                type="radio"
                class="mt-0.5 size-4 shrink-0 accent-brand-primary"
                :value="prog.id"
                :data-testid="`student-tier-${prog.studentCardTier || 'legacy'}`"
              >
              <span class="min-w-0 text-start">
                <span class="font-bold">{{ localizedField(prog, 'titleFa', 'titleEn') || prog.titleFa }}</span>
                <span class="mt-0.5 block text-xs text-brand-gray-600">
                  {{ t('owner.discountsPage.percentLabel', { percent: formatNumber(prog.percent) }) }}
                </span>
              </span>
            </label>
          </fieldset>
          <p
            v-if="studentProgram && localizedField(studentProgram, 'instructionsFa', 'instructionsEn')"
            class="mt-2 text-sm text-brand-gray-600"
          >
            {{ localizedField(studentProgram, 'instructionsFa', 'instructionsEn') }}
          </p>
        </div>

        <StudentIdentityVerificationForm
          v-if="studentProgram"
          :program-id="studentProgram.id"
          :program-percent="studentProgram.percent"
          :club="{ slug: slug, nameFa: clubName }"
          :initial-status="applicationStatus"
          :initial-reject-reason="applicationRejectReason"
          :disabled="!studentProgram"
          :back-to="localePath(backTo)"
          @submitted="onSubmitted"
        />

        <p v-else class="text-sm text-brand-gray-600">
          {{ t('studentVerify.noProgram') }}
        </p>

        <div class="border-t border-[rgba(44,44,42,.08)] pt-4">
          <h3 class="text-sm font-bold text-brand-navy">{{ t('studentVerify.antifraudTitle') }}</h3>
          <ul class="mt-2 list-disc space-y-1 ps-5 text-xs text-brand-gray-600">
            <li>{{ t('studentVerify.antifraudItem1') }}</li>
            <li>{{ t('studentVerify.antifraudItem2') }}</li>
            <li>{{ t('studentVerify.antifraudItem3') }}</li>
          </ul>
        </div>
      </section>
    </AppAsyncState>
  </div>
</template>
