<script setup lang="ts">
import { buildHourlyOptions } from '#shared/courtFacilities.ts'
import { IRAN_WEEKDAY_ORDER, type DayTimeRange } from '#shared/recurringSessions.ts'
import { formatGuestDisplayName } from '#shared/guestName.ts'
import {
  packageListSeatPrice,
  packageUsesPerSessionFees,
} from '#shared/packageSeatPayment.ts'
import { fetchErrorMessage } from '~/composables/useFetchError'

definePageMeta({ layout: 'dashboard-owner', middleware: ['auth', 'role'], role: 'CLUB_ADMIN', ssr: false })

const { t, locale } = useI18n()
const localePath = useLocalePath()
const { formatCurrency, formatDate, formatIsoDate, formatNumber, formatPhone } = useFormatters()
const { packagesEnabled } = usePilotFlags()
const { startChat, starting: chatStarting } = useStartChat('CLUB_ADMIN')

async function openPackageChat(packageId: string) {
  formError.value = ''
  try {
    await startChat({ kind: 'PACKAGE_GROUP', packageId })
  } catch {
    formError.value = t('chat.startFailed')
  }
}

interface PackageSeatBooking {
  id: string
  price: number
  status: string
  paymentStatus: string
  seatKind?: 'OPEN' | 'STUDENT' | string
  athlete?: { id: string; name: string | null; nameFamily: string | null; phone: string | null } | null
  payment?: { id: string; amount: number; method: string; status: string } | null
}

interface PackageRow {
  id: string
  title: string
  status: string
  capacity: number
  price: number
  discount: number
  courtFee?: number
  coachFee?: number
  clubProfit?: number
  sessionCount?: number
  listSeatPrice?: number
  level: number | null
  startDate: string | null
  finishDate: string | null
  coachId: string | null
  courtId: string | null
  coach?: { id: string; nameFa: string; nameEn: string } | null
  court?: { id: string; nameFa: string; nameEn: string } | null
  bookings?: PackageSeatBooking[]
  _count?: { bookings: number; players: number }
}

interface CourtRow {
  id: string
  nameFa: string
  nameEn: string
  price?: number
  openHour?: number | null
  closeHour?: number | null
}

interface OwnerClubSchedule {
  openHour?: number
  closeHour?: number
  defaultSessionDurationMinutes?: number
}

interface CoachRow {
  id: string
  nameFa: string
  nameEn: string
}

interface ConflictRow {
  kind: string
  date: string
  startTime: string
  label?: string
}

interface CoachFormRow {
  coachId: string
  coachFee: number
}

interface PlayerFormRow {
  guestName: string
  guestMobile: string
  price: number | null
  paymentMethod: 'IPG' | 'CASH'
  paymentStatus: 'PAY_AT_CLUB' | 'PAID'
  seatKind: 'OPEN' | 'STUDENT'
}

interface CreatedSeat {
  packageBookingId: string
  guestName: string
  guestMobile: string | null
  price: number
  paymentMethod: string
  paymentStatus: string
  payUrl: string | null
}

const { data, pending, error, refresh } = await useAuthedFetch<PackageRow[]>('/api/owner/packages', {
  immediate: packagesEnabled.value,
})
/** Form-only deps — do not block the packages list LCP. */
const { data: courtsData, refresh: refreshCourts } = useAuthedFetch<CourtRow[]>('/api/owner/courts', {
  immediate: false,
})
const { data: ownerSettingsData, refresh: refreshOwnerSettings } = useAuthedFetch<{ club: OwnerClubSchedule }>('/api/owner/settings', {
  immediate: false,
})
const {
  data: coachesData,
  pending: coachesPending,
  refresh: refreshCoaches,
} = useAuthedFetch<CoachRow[]>('/api/owner/coaches', {
  immediate: false,
})
useOwnerClubRefresh(refresh)

const showForm = ref(false)
const formStep = ref(1)
const dateRangeOpen = ref(false)
const showConfirm = ref(false)
const showPayLinks = ref(false)
const showCancelConfirm = ref(false)
const cancelTarget = ref<PackageRow | null>(null)
const cancelling = ref(false)
const saving = ref(false)
const previewing = ref(false)
const markingPaidId = ref('')
const formError = ref('')
const confirmError = ref('')
const createdSeats = ref<CreatedSeat[]>([])

const form = reactive({
  title: '',
  capacity: 8,
  courtFee: 0,
  clubProfit: 0,
  discount: 0,
  level: null as number | null,
  courtId: '',
  startDate: '',
  finishDate: '',
  days: [] as string[],
  dayTimes: {} as Record<string, DayTimeRange>,
  comment: '',
  coach: null as CoachFormRow | null,
  players: [] as PlayerFormRow[],
})

const preview = ref<{
  sessions: Array<{ date: string; startTime: string; endTime: string }>
  sessionCount: number
  conflicts: ConflictRow[]
} | null>(null)

const courts = computed(() => courtsData.value || [])
const packageTimeOptions = computed(() => {
  const club = ownerSettingsData.value?.club
  const court = courts.value.find((item) => item.id === form.courtId)
  const open = court?.openHour ?? club?.openHour ?? 7
  const close = court?.closeHour ?? club?.closeHour ?? 24
  const step = club?.defaultSessionDurationMinutes ?? 60
  return buildHourlyOptions(open, close, step, true)
})
/** Marketplace-approved coaches plus coaches this club has affiliated. */
const coaches = computed(() => coachesData.value || [])
const packages = computed(() => data.value || [])
const hasConflicts = computed(() => (preview.value?.conflicts.length || 0) > 0)
const canSubmitConfirm = computed(() =>
  Boolean(preview.value && preview.value.sessionCount > 0 && !hasConflicts.value && !saving.value),
)
const pricingFields = computed(() => ({
  courtFee: form.courtFee,
  clubProfit: form.clubProfit,
  coachFee: form.coach?.coachId ? form.coach.coachFee : 0,
  discount: form.discount,
  price: 0,
}))

const previewSessionCount = computed(() => preview.value?.sessionCount || 0)

const listPrice = computed(() =>
  packageListSeatPrice(pricingFields.value, previewSessionCount.value || 1),
)

const enrolledRevenue = computed(() =>
  filledPlayers().reduce((sum, player) => sum + playerSeatPrice(player), 0),
)

function displayListSeatPrice(pkg: PackageRow) {
  if (pkg.listSeatPrice !== undefined && pkg.listSeatPrice !== null) {
    return pkg.listSeatPrice
  }
  if (packageUsesPerSessionFees(pkg)) {
    return packageListSeatPrice(pkg, pkg.sessionCount || 1)
  }
  return Math.max(0, pkg.price - (pkg.discount || 0))
}

function courtLabel(court: CourtRow) {
  return locale.value === 'fa' ? court.nameFa : court.nameEn
}

function coachLabel(coach: CoachRow) {
  return locale.value === 'fa' ? coach.nameFa : coach.nameEn
}

function statusLabel(status: string) {
  return t(`owner.packagesPage.status.${status}`, status)
}

function conflictLabel(c: ConflictRow) {
  const when = `${formatIsoDate(c.date)} ${c.startTime}`
  if (c.kind === 'court_slot') return t('owner.packagesPage.conflictCourt', { when, label: c.label || '' })
  if (c.kind === 'package_court') return t('owner.packagesPage.conflictPackageCourt', { when, label: c.label || '' })
  if (c.kind === 'package_coach') return t('owner.packagesPage.conflictPackageCoach', { when, label: c.label || '' })
  if (c.kind === 'coach_session') return t('owner.packagesPage.conflictCoachSession', { when })
  return when
}

function seatName(booking: PackageSeatBooking) {
  return formatGuestDisplayName(booking.athlete?.name, booking.athlete?.nameFamily) || '—'
}

function seatPayLabel(booking: PackageSeatBooking) {
  const method = booking.payment?.method || ''
  const status = booking.payment?.status || booking.paymentStatus
  if (status === 'PAID') {
    return method === 'CASH'
      ? t('owner.packagesPage.payCashPaid')
      : t('owner.packagesPage.payOnlinePaid')
  }
  if (method === 'CASH' || status === 'PAY_AT_CLUB') return t('owner.packagesPage.payCashUnpaid')
  return t('owner.packagesPage.payLinkPending')
}

function seatKindLabel(kind?: string | null) {
  return kind === 'STUDENT'
    ? t('owner.packagesPage.seatKindStudent')
    : t('owner.packagesPage.seatKindOpen')
}

function playerSeatPrice(player: PlayerFormRow) {
  if (player.price === null || player.price === undefined) return listPrice.value
  return Math.max(0, Number(player.price) || 0)
}

function emptyPlayer(): PlayerFormRow {
  return {
    guestName: '',
    guestMobile: '',
    price: null,
    paymentMethod: 'CASH',
    paymentStatus: 'PAY_AT_CLUB',
    seatKind: 'OPEN',
  }
}

function addCoach() {
  if (form.coach) return
  form.coach = { coachId: '', coachFee: 0 }
}

function removeCoach() {
  form.coach = null
}

function addPlayer() {
  if (form.players.length >= form.capacity) {
    formError.value = t('owner.packagesPage.playersOverCapacity')
    return
  }
  form.players.push(emptyPlayer())
}

function removePlayer(index: number) {
  form.players.splice(index, 1)
}

function resetForm() {
  form.title = ''
  form.capacity = 8
  form.courtFee = 0
  form.clubProfit = 0
  form.discount = 0
  form.level = null
  form.courtId = courts.value[0]?.id || ''
  form.coach = null
  form.startDate = ''
  form.finishDate = ''
  form.days = []
  form.dayTimes = {}
  form.comment = ''
  form.players = [emptyPlayer()]
  formError.value = ''
  confirmError.value = ''
  preview.value = null
  createdSeats.value = []
  formStep.value = 1
  dateRangeOpen.value = false
}

async function openCreate() {
  resetForm()
  showForm.value = true
  await Promise.all([refreshCourts(), refreshCoaches(), refreshOwnerSettings()])
  if (!form.courtId && courts.value[0]?.id) {
    form.courtId = courts.value[0].id
  }
  applyCourtListPrice()
  addCoach()
}

function applyCourtListPrice() {
  const court = courts.value.find((item) => item.id === form.courtId)
  if (court?.price && court.price > 0) form.courtFee = court.price
}

watch(() => form.courtId, () => {
  if (!showForm.value) return
  applyCourtListPrice()
})

function closeForm() {
  if (saving.value || previewing.value) return
  showForm.value = false
  showConfirm.value = false
  formStep.value = 1
  dateRangeOpen.value = false
}

function goPackageStep(next: number) {
  formError.value = ''
  if (next > 1 && formStep.value === 1) {
    if (!form.courtId || !form.startDate || !form.finishDate || !form.days.length || form.courtFee <= 0) {
      formError.value = t('owner.packagesPage.errorIncomplete')
      return
    }
    if (form.finishDate < form.startDate) {
      formError.value = t('owner.packagesPage.dateRangeInvalid')
      return
    }
    const playerError = validatePlayers()
    if (playerError) {
      formError.value = playerError
      return
    }
  }
  formStep.value = next
}

function closeConfirm() {
  if (saving.value) return
  showConfirm.value = false
}

function toggleDay(day: string) {
  if (form.days.includes(day)) {
    form.days = form.days.filter((d) => d !== day)
    const next = { ...form.dayTimes }
    delete next[day]
    form.dayTimes = next
  }
  else {
    form.days = [...form.days, day]
    form.dayTimes = {
      ...form.dayTimes,
      [day]: form.dayTimes[day] || { start: '16:00', end: '17:00' },
    }
  }
}

function filledPlayers() {
  return form.players.filter((player) => player.guestName.trim() || player.guestMobile.trim())
}

function validatePlayers(): string | null {
  const players = filledPlayers()
  if (players.length > form.capacity) return t('owner.packagesPage.playersOverCapacity')
  for (const player of players) {
    if (!player.guestName.trim()) return t('owner.packagesPage.playerNameRequired')
    if (!player.guestMobile.trim()) return t('owner.packagesPage.playerMobileRequired')
  }
  return null
}

async function runPreview() {
  formError.value = ''
  if (!form.courtId || !form.startDate || !form.finishDate || !form.days.length || form.courtFee <= 0) {
    formError.value = t('owner.packagesPage.errorIncomplete')
    return
  }
  if (form.discount > form.courtFee) {
    formError.value = t('owner.packagesPage.discountExceedsCourt')
    return
  }
  if (form.finishDate < form.startDate) {
    formError.value = t('owner.packagesPage.dateRangeInvalid')
    return
  }
  const playerError = validatePlayers()
  if (playerError) {
    formError.value = playerError
    return
  }
  previewing.value = true
  try {
    preview.value = await $fetch('/api/owner/packages/conflicts', {
      method: 'POST',
      body: {
        courtId: form.courtId,
        coachId: form.coach?.coachId || null,
        startDate: form.startDate,
        finishDate: form.finishDate,
        days: form.days,
        dayTimes: form.dayTimes,
      },
    })
    showConfirm.value = true
  }
  catch (err: unknown) {
    formError.value = fetchErrorMessage(err, t('owner.packagesPage.errorPreview'), t)
  }
  finally {
    previewing.value = false
  }
}

async function confirmPublish() {
  if (!canSubmitConfirm.value) return
  saving.value = true
  confirmError.value = ''
  try {
    const result = await $fetch<{ seats?: CreatedSeat[] }>('/api/owner/packages', {
      method: 'POST',
      body: {
        title: form.title,
        capacity: form.capacity,
        courtFee: form.courtFee,
        clubProfit: form.clubProfit,
        discount: form.discount,
        coachFee: form.coach?.coachId ? form.coach.coachFee : 0,
        level: form.level,
        courtId: form.courtId,
        coachId: form.coach?.coachId || null,
        startDate: form.startDate,
        finishDate: form.finishDate,
        days: form.days,
        dayTimes: form.dayTimes,
        comment: form.comment || undefined,
        players: filledPlayers().map((p: PlayerFormRow) => {
          const rawPrice = p.price as number | string | null | undefined
          const priceBlank = rawPrice === null
            || rawPrice === undefined
            || rawPrice === ''
            || (typeof rawPrice === 'number' && !Number.isFinite(rawPrice))
          return {
            guestName: p.guestName.trim(),
            guestMobile: p.guestMobile.trim(),
            price: priceBlank ? undefined : Number(rawPrice),
            paymentMethod: p.paymentMethod,
            paymentStatus: p.paymentMethod === 'CASH' ? p.paymentStatus : undefined,
            seatKind: p.seatKind,
          }
        }),
        publish: true,
      },
    })
    createdSeats.value = result.seats || []
    showConfirm.value = false
    showForm.value = false
    await refresh()
    if (createdSeats.value.some((s) => s.payUrl)) {
      showPayLinks.value = true
    }
  }
  catch (err: unknown) {
    confirmError.value = fetchErrorMessage(err, t('owner.packagesPage.errorPublish'), t)
  }
  finally {
    saving.value = false
  }
}

const cancelSeatStats = computed(() => {
  const seats = cancelTarget.value?.bookings || []
  const active = seats.filter((s) => s.status !== 'CANCELLED')
  const paid = active.filter((s) => String(s.payment?.status || s.paymentStatus || '').toUpperCase() === 'PAID')
  return {
    total: active.length,
    paid: paid.length,
    unpaid: Math.max(0, active.length - paid.length),
  }
})

function openCancelConfirm(pkg: PackageRow) {
  cancelTarget.value = pkg
  showCancelConfirm.value = true
  formError.value = ''
}

function closeCancelConfirm() {
  if (cancelling.value) return
  showCancelConfirm.value = false
  cancelTarget.value = null
}

async function confirmCancelPackage() {
  const id = cancelTarget.value?.id
  if (!id || cancelling.value) return
  cancelling.value = true
  formError.value = ''
  try {
    await $fetch(`/api/owner/packages/${id}/cancel`, { method: 'POST' })
    showCancelConfirm.value = false
    cancelTarget.value = null
    await refresh()
  }
  catch (err: unknown) {
    formError.value = fetchErrorMessage(err, t('owner.packagesPage.errorCancel'), t)
  }
  finally {
    cancelling.value = false
  }
}

async function markSeatPaid(bookingId: string) {
  markingPaidId.value = bookingId
  formError.value = ''
  try {
    await $fetch(`/api/owner/package-bookings/${bookingId}/mark-paid`, {
      method: 'POST',
      body: { paid: true },
    })
    await refresh()
  }
  catch (err: unknown) {
    formError.value = fetchErrorMessage(err, t('owner.packagesPage.errorMarkPaid'), t)
  }
  finally {
    markingPaidId.value = ''
  }
}

async function copyPayUrl(url: string) {
  try {
    await navigator.clipboard.writeText(url)
  }
  catch {
    // ignore — owner can still select the link
  }
}

const selectedCourt = computed(() => courts.value.find((c) => c.id === form.courtId))
const selectedCoach = computed(() => {
  const id = form.coach?.coachId
  return id ? coaches.value.find((c) => c.id === id) : undefined
})
</script>

<template>
  <div class="mx-auto max-w-lg space-y-4 px-4 py-4">
    <CanvaSubpageHeader to="/owner/calendar?more=1" :title="t('owner.packages')" />

    <template v-if="!packagesEnabled">
      <p class="text-center text-sm text-brand-gray-600">{{ t('owner.packagesDisabled.body') }}</p>
      <NuxtLink
        :to="localePath('/owner/calendar')"
        class="mx-auto flex w-fit items-center justify-center border border-[#c41e1e] bg-white px-8 py-2.5 text-sm font-bold text-[#c41e1e]"
      >
        {{ t('owner.packagesDisabled.cta') }}
      </NuxtLink>
    </template>

    <template v-else>
      <div class="flex items-center justify-between gap-2">
        <p class="text-sm text-brand-gray-600">{{ t('owner.packagesPage.subtitle') }}</p>
        <button
          type="button"
          class="canva-cta px-3 py-2 text-sm font-bold"
          style="border-radius: var(--sz-canva-radius);"
          @click="openCreate"
        >
          {{ t('owner.packagesPage.addLink') }}
        </button>
      </div>

      <p v-if="formError && !showForm" class="text-sm text-brand-error">{{ formError }}</p>

      <AppAsyncState :pending="pending" :error="error" :empty="!packages.length" skeleton-variant="table" @retry="refresh">
        <div class="space-y-3">
          <article
            v-for="pkg in packages"
            :key="pkg.id"
            class="rounded border border-brand-gray-200 bg-white p-3"
            style="border-radius: var(--sz-canva-radius);"
          >
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0 text-start">
                <p class="font-bold text-brand-navy">{{ pkg.title }}</p>
                <p class="text-xs text-brand-gray-600">
                  {{ statusLabel(pkg.status) }}
                  · {{ formatCurrency(displayListSeatPrice(pkg)) }}
                  · {{ t('owner.packagesPage.seatsUsed', {
                    used: (pkg._count?.bookings || 0) + (pkg._count?.players || 0),
                    capacity: pkg.capacity,
                  }) }}
                </p>
                <p v-if="pkg.startDate && pkg.finishDate" class="text-xs text-brand-gray-600">
                  {{ formatIsoDate(pkg.startDate) }} — {{ formatIsoDate(pkg.finishDate) }}
                </p>
                <p v-if="pkg.court" class="text-xs text-brand-gray-600">{{ courtLabel(pkg.court) }}</p>
                <p v-if="pkg.coach" class="text-xs text-brand-gray-600">
                  {{ t('owner.packagesPage.coach') }}: {{ coachLabel(pkg.coach) }}
                  <template v-if="pkg.coachFee">
                    · {{ t('owner.packagesPage.coachFeePerSession') }}: {{ formatCurrency(pkg.coachFee) }}
                  </template>
                </p>
                <p v-if="pkg.courtFee" class="text-xs text-brand-gray-600">
                  {{ t('owner.packagesPage.courtFeePerSession') }}: {{ formatCurrency(pkg.courtFee) }}
                  <template v-if="pkg.clubProfit">
                    · {{ t('owner.packagesPage.clubProfitPerSession') }}: {{ formatCurrency(pkg.clubProfit) }}
                  </template>
                </p>
              </div>
              <div class="flex shrink-0 flex-col items-end gap-2">
                <button
                  v-if="pkg.status !== 'DRAFT'"
                  type="button"
                  class="text-xs font-bold text-brand-navy"
                  :disabled="chatStarting"
                  @click="openPackageChat(pkg.id)"
                >
                  {{ t('chat.classChat') }}
                </button>
                <button
                  v-if="pkg.status !== 'CANCELLED'"
                  type="button"
                  class="text-xs font-bold text-brand-error"
                  @click="openCancelConfirm(pkg)"
                >
                  {{ t('owner.packagesPage.cancel') }}
                </button>
              </div>
            </div>

            <ul v-if="pkg.bookings?.length" class="mt-3 space-y-2 border-t border-brand-gray-100 pt-2">
              <li
                v-for="seat in pkg.bookings"
                :key="seat.id"
                class="flex items-start justify-between gap-2 text-xs text-brand-gray-700"
              >
                <div class="min-w-0 text-start">
                  <p class="font-bold text-brand-navy">{{ seatName(seat) }}</p>
                  <p>
                    <bdi dir="ltr">{{ formatPhone(seat.athlete?.phone || '') }}</bdi>
                    · {{ seatKindLabel(seat.seatKind) }}
                    · {{ formatCurrency(seat.payment?.amount ?? seat.price) }}
                    · {{ seatPayLabel(seat) }}
                  </p>
                </div>
                <button
                  v-if="(seat.payment?.method === 'CASH' || seat.paymentStatus === 'PAY_AT_CLUB') && seat.paymentStatus !== 'PAID' && seat.payment?.status !== 'PAID'"
                  type="button"
                  class="shrink-0 text-xs font-bold text-[#c41e1e]"
                  :disabled="markingPaidId === seat.id"
                  @click="markSeatPaid(seat.id)"
                >
                  {{ t('owner.packagesPage.markCashPaid') }}
                </button>
              </li>
            </ul>
          </article>
        </div>
        <template #empty>
          <p class="text-sm text-brand-gray-600">{{ t('owner.packagesPage.empty') }}</p>
        </template>
      </AppAsyncState>
    </template>

    <AppModal
      :open="showForm"
      popup-redesign
      redesign-wide
      redesign-tall
      sheet
      :title="t('owner.packagesPage.createTitle')"
      :subtitle="t('owner.packagesPage.stepOf', { step: formatNumber(formStep), total: formatNumber(3) })"
      :show-back="formStep > 1"
      max-width-class="canva-phone-shell"
      @back="formStep -= 1"
      @close="closeForm"
    >
      <div class="space-y-3 px-1 pb-2 text-start">
        <div class="popup-redesign-steps" aria-hidden="true">
          <i :class="{ on: formStep >= 1 }" />
          <i :class="{ on: formStep >= 2 }" />
          <i :class="{ on: formStep >= 3 }" />
        </div>

        <template v-if="formStep === 1">
        <AppFormField :label="t('owner.packagesPage.title')">
          <input v-model="form.title" type="text" class="canva-input w-full" >
        </AppFormField>
        <AppFormField :label="t('owner.packagesPage.court')">
          <select v-model="form.courtId" class="canva-input w-full">
            <option disabled value="">{{ t('owner.packagesPage.courtPlaceholder') }}</option>
            <option v-for="court in courts" :key="court.id" :value="court.id">{{ courtLabel(court) }}</option>
          </select>
        </AppFormField>
        <div class="grid grid-cols-2 gap-2">
          <AppFormField :label="t('owner.packagesPage.capacity')" numeric>
            <AppNumericInput
              :model-value="form.capacity"
              persian
              :min="1"
              @update:model-value="form.capacity = $event ?? 1"
            />
          </AppFormField>
          <AppFormField :label="t('owner.packagesPage.courtFeePerSession')" numeric>
            <AppNumericInput
              :model-value="form.courtFee"
              persian
              grouped
              :min="0"
              @update:model-value="form.courtFee = $event ?? 0"
            />
          </AppFormField>
        </div>
        <AppFormField :label="t('owner.packagesPage.dateRange')" required>
          <div class="popup-redesign-daterange">
            <button type="button" data-package-date-start @click="dateRangeOpen = true">
              {{ form.startDate ? formatDate(form.startDate) : t('owner.packagesPage.startDate') }}
            </button>
            <button type="button" data-package-date-end @click="dateRangeOpen = true">
              {{ form.finishDate ? formatDate(form.finishDate) : t('owner.packagesPage.finishDate') }}
            </button>
          </div>
          <AppDateRangeInput
            v-if="dateRangeOpen"
            v-model:start="form.startDate"
            v-model:end="form.finishDate"
            hide-label
          />
        </AppFormField>
        <div>
          <p class="mb-1 text-xs font-bold text-brand-navy">{{ t('owner.packagesPage.weekdays') }}</p>
          <div class="popup-redesign-wd">
            <button
              v-for="day in IRAN_WEEKDAY_ORDER"
              :key="day"
              type="button"
              class="popup-redesign-wd-day"
              :class="form.days.includes(day) ? 'is-on' : ''"
              @click="toggleDay(day)"
            >
              {{ t(`owner.weekdaysShort.${day}`) }}
            </button>
          </div>
        </div>
        <OwnerDayTimeSchedules
          v-if="form.days.length"
          v-model:day-times="form.dayTimes"
          :days="form.days"
          :options="packageTimeOptions"
          compact
        />

        <div class="space-y-2">
          <OwnerPackageSectionHeading :title="t('owner.packagesPage.coachesSection')" />
          <div v-if="form.coach" class="space-y-2">
            <div>
              <select
                v-model="form.coach.coachId"
                class="canva-input w-full"
                :aria-label="t('owner.packagesPage.coach')"
                :disabled="coachesPending"
              >
                <option value="">{{ t('owner.packagesPage.coachPick') }}</option>
                <option
                  v-for="coach in coaches"
                  :key="coach.id"
                  :value="coach.id"
                >
                  {{ coachLabel(coach) }}
                </option>
              </select>
              <p v-if="coachesPending" class="mt-1 text-xs text-brand-gray-600">
                {{ t('owner.packagesPage.coachLoading') }}
              </p>
              <p
                v-else-if="!coaches.length"
                class="mt-1 text-xs text-brand-gray-600"
              >
                {{ t('owner.packagesPage.coachEmpty') }}
              </p>
            </div>
            <AppFormField :label="t('owner.packagesPage.coachFeeShort')" numeric>
              <AppNumericInput
                :model-value="form.coach.coachFee"
                persian
                grouped
                :min="0"
                @update:model-value="form.coach && (form.coach.coachFee = $event ?? 0)"
              />
            </AppFormField>
          </div>
        </div>

        <div class="space-y-2">
          <div class="flex items-center justify-between gap-2">
            <OwnerPackageSectionHeading :title="t('owner.packagesPage.players')" />
            <button
              type="button"
              class="text-xs font-bold text-[#c41e1e]"
              @click="addPlayer"
            >
              {{ t('owner.packagesPage.addPlayer') }}
            </button>
          </div>
          <p class="text-xs text-brand-gray-600">{{ t('owner.packagesPage.playersHint') }}</p>
          <p class="text-xs text-brand-gray-600">{{ t('owner.packagesPage.clubPayOptionalHint') }}</p>
          <div
            v-for="(player, index) in form.players"
            :key="index"
            class="space-y-2 border border-brand-gray-200 p-2"
            style="border-radius: var(--sz-canva-radius);"
          >
            <div class="flex items-center justify-between gap-2">
              <p class="text-xs font-bold text-brand-navy">{{ t('owner.packagesPage.playerN', { n: index + 1 }) }}</p>
              <button type="button" class="text-xs font-bold text-brand-error" @click="removePlayer(index)">
                {{ t('owner.packagesPage.removePlayer') }}
              </button>
            </div>
            <div class="popup-redesign-player-fields">
              <AppFormField :label="t('owner.guestName')">
                <input v-model="player.guestName" type="text" class="canva-input w-full" >
              </AppFormField>
              <AppFormField :label="t('owner.guestMobile')">
                <input v-model="player.guestMobile" type="tel" inputmode="tel" dir="ltr" class="canva-input w-full" placeholder="۰۹xxxxxxxxx" >
              </AppFormField>
            </div>
            <AppFormField :label="t('owner.packagesPage.seatPrice')" numeric>
              <AppNumericInput
                :model-value="player.price"
                persian
                grouped
                :min="0"
                @update:model-value="player.price = $event"
              />
            </AppFormField>
            <p class="text-xs text-brand-gray-600">{{ t('owner.packagesPage.seatKind') }}</p>
            <div class="grid grid-cols-2 gap-2">
              <label class="flex cursor-pointer items-center gap-2 border border-brand-gray-200 px-2 py-2 text-xs font-bold">
                <input v-model="player.seatKind" type="radio" value="OPEN" class="sr-only">
                <span
                  class="canva-settings-radio-box"
                  :class="player.seatKind === 'OPEN' ? 'canva-settings-radio-box-on' : ''"
                />
                <span>{{ t('owner.packagesPage.seatKindOpen') }}</span>
              </label>
              <label class="flex cursor-pointer items-center gap-2 border border-brand-gray-200 px-2 py-2 text-xs font-bold">
                <input v-model="player.seatKind" type="radio" value="STUDENT" class="sr-only">
                <span
                  class="canva-settings-radio-box"
                  :class="player.seatKind === 'STUDENT' ? 'canva-settings-radio-box-on' : ''"
                />
                <span>{{ t('owner.packagesPage.seatKindStudent') }}</span>
              </label>
            </div>
            <p class="text-xs text-brand-gray-600">{{ t('owner.packagesPage.paymentMethod') }}</p>
            <div class="grid grid-cols-2 gap-2">
              <label class="flex cursor-pointer items-center gap-2 border border-brand-gray-200 px-2 py-2 text-xs font-bold">
                <input v-model="player.paymentMethod" type="radio" value="IPG" class="sr-only">
                <span
                  class="canva-settings-radio-box"
                  :class="player.paymentMethod === 'IPG' ? 'canva-settings-radio-box-on' : ''"
                />
                <span>{{ t('owner.packagesPage.payMethodLink') }}</span>
              </label>
              <label class="flex cursor-pointer items-center gap-2 border border-brand-gray-200 px-2 py-2 text-xs font-bold">
                <input v-model="player.paymentMethod" type="radio" value="CASH" class="sr-only">
                <span
                  class="canva-settings-radio-box"
                  :class="player.paymentMethod === 'CASH' ? 'canva-settings-radio-box-on' : ''"
                />
                <span>{{ t('owner.packagesPage.payMethodCash') }}</span>
              </label>
            </div>
            <div v-if="player.paymentMethod === 'CASH'" class="grid grid-cols-2 gap-2">
              <label class="flex cursor-pointer items-center gap-2 border border-brand-gray-200 px-2 py-2 text-xs font-bold">
                <input v-model="player.paymentStatus" type="radio" value="PAY_AT_CLUB" class="sr-only">
                <span
                  class="canva-settings-radio-box"
                  :class="player.paymentStatus === 'PAY_AT_CLUB' ? 'canva-settings-radio-box-on' : ''"
                />
                <span>{{ t('owner.packagesPage.cashUnpaid') }}</span>
              </label>
              <label class="flex cursor-pointer items-center gap-2 border border-brand-gray-200 px-2 py-2 text-xs font-bold">
                <input v-model="player.paymentStatus" type="radio" value="PAID" class="sr-only">
                <span
                  class="canva-settings-radio-box"
                  :class="player.paymentStatus === 'PAID' ? 'canva-settings-radio-box-on' : ''"
                />
                <span>{{ t('owner.packagesPage.cashPaidNow') }}</span>
              </label>
            </div>
          </div>
        </div>
        </template>

        <template v-else-if="formStep === 2">
        <OwnerPackageSectionHeading
          :title="t('owner.packagesPage.pricingSection')"
          :hint="t('owner.packagesPage.pricingSectionHint')"
        />
        <AppFormField :label="t('owner.packagesPage.clubProfitPerSession')" numeric>
          <AppNumericInput
            :model-value="form.clubProfit"
            persian
            :min="0"
            @update:model-value="form.clubProfit = $event ?? 0"
          />
          <p class="mt-1 text-xs text-brand-gray-600">{{ t('owner.packagesPage.clubProfitHint') }}</p>
        </AppFormField>
        <AppFormField :label="t('owner.packagesPage.discountCourtOnly')" numeric>
          <AppNumericInput
            :model-value="form.discount"
            persian
            :min="0"
            :max="form.courtFee || undefined"
            @update:model-value="form.discount = $event ?? 0"
          />
          <p class="mt-1 text-xs text-brand-gray-600">{{ t('owner.packagesPage.discountCourtOnlyHint') }}</p>
        </AppFormField>
        <OwnerPackageEconomicsSummary
          v-if="previewSessionCount > 0 || form.courtFee > 0"
          :pricing="pricingFields"
          :session-count="previewSessionCount"
          :capacity="form.capacity"
          :enrolled-revenue="enrolledRevenue"
        />
        </template>

        <template v-else>
        <div class="space-y-3 text-start">
          <p class="text-sm font-bold text-brand-navy">{{ form.title || t('owner.packagesPage.createTitle') }}</p>
          <p class="text-xs text-brand-gray-600">{{ t('owner.packagesPage.players') }}: {{ formatNumber(filledPlayers().length) }}</p>
          <OwnerPackageEconomicsSummary
            v-if="previewSessionCount > 0 || form.courtFee > 0"
            :pricing="pricingFields"
            :session-count="previewSessionCount"
            :capacity="form.capacity"
            :enrolled-revenue="enrolledRevenue"
          />
        </div>
        </template>

        <p v-if="formError" class="text-sm text-brand-error">{{ formError }}</p>
      </div>
      <template #footer>
        <button
          v-if="formStep < 3"
          type="button"
          class="canva-cta inline-flex w-full items-center justify-center px-4 py-3 text-sm font-bold"
          @click="goPackageStep(formStep + 1)"
        >
          {{ t('owner.packagesPage.continue') }}
        </button>
        <button
          v-else
          type="button"
          class="canva-cta inline-flex w-full items-center justify-center px-4 py-3 text-sm font-bold"
          :disabled="previewing"
          :aria-busy="previewing"
          @click="runPreview"
        >
          {{ previewing ? t('owner.packagesPage.previewing') : t('owner.packagesPage.previewConfirm') }}
        </button>
      </template>
    </AppModal>

    <AppModal
      :open="showConfirm"
      patterned
      sheet
      :title="t('owner.packagesPage.confirmTitle')"
      max-width-class="canva-phone-shell"
      overlay-class="z-[60]"
      @close="closeConfirm"
    >
      <div class="space-y-3 px-1 pb-2 text-start">
        <p class="font-bold text-brand-navy">{{ form.title || t('owner.packagesPage.createTitle') }}</p>
        <ul class="space-y-1 text-sm text-brand-gray-700">
          <li v-if="selectedCourt">{{ t('owner.packagesPage.court') }}: {{ courtLabel(selectedCourt) }}</li>
          <li v-if="selectedCoach">
            {{ t('owner.packagesPage.coach') }}: {{ coachLabel(selectedCoach) }}
            <template v-if="form.coach?.coachFee">
              · {{ t('owner.packagesPage.coachFeePerSession') }}: {{ formatCurrency(form.coach.coachFee) }}
            </template>
          </li>
          <li>{{ t('owner.packagesPage.capacity') }}: {{ formatNumber(form.capacity) }}</li>
          <li>{{ t('owner.packagesPage.courtFeePerSession') }}: {{ formatCurrency(form.courtFee) }}</li>
          <li>{{ t('owner.packagesPage.clubProfitPerSession') }}: {{ formatCurrency(form.clubProfit) }}</li>
          <li v-if="form.discount">{{ t('owner.packagesPage.discountCourtOnly') }}: {{ formatCurrency(form.discount) }}</li>
          <li>{{ t('owner.packagesPage.listSeatPrice') }}: {{ formatCurrency(listPrice) }}</li>
          <li v-if="form.startDate && form.finishDate">
            {{ formatIsoDate(form.startDate) }} — {{ formatIsoDate(form.finishDate) }}
          </li>
          <li>{{ t('owner.packagesPage.sessionCount', { count: preview?.sessionCount || 0 }) }}</li>
        </ul>

        <ul v-if="filledPlayers().length" class="space-y-1 border border-brand-gray-200 p-2 text-xs text-brand-gray-700">
          <li v-for="(player, index) in filledPlayers()" :key="index">
            {{ player.guestName }}
            · {{ seatKindLabel(player.seatKind) }}
            · {{ formatCurrency(playerSeatPrice(player)) }}
            · {{ player.paymentMethod === 'IPG' ? t('owner.packagesPage.payMethodLink') : t('owner.packagesPage.payMethodCash') }}
            <template v-if="player.paymentMethod === 'CASH'">
              · {{ player.paymentStatus === 'PAID' ? t('owner.packagesPage.cashPaidNow') : t('owner.packagesPage.cashUnpaid') }}
            </template>
          </li>
        </ul>

        <div v-if="preview?.sessions?.length" class="max-h-40 overflow-y-auto rounded border border-brand-gray-200 p-2 text-xs">
          <p
            v-for="(session, idx) in preview.sessions.slice(0, 40)"
            :key="`${session.date}-${session.startTime}-${idx}`"
          >
            {{ formatIsoDate(session.date) }} · {{ session.startTime }}–{{ session.endTime }}
          </p>
          <p v-if="preview.sessions.length > 40" class="text-brand-gray-600">
            {{ t('owner.packagesPage.moreSessions', { count: preview.sessions.length - 40 }) }}
          </p>
        </div>

        <div v-if="hasConflicts" class="rounded border border-brand-error/40 bg-red-50 p-2 text-sm text-brand-error">
          <p class="font-bold">{{ t('owner.packagesPage.conflictsTitle') }}</p>
          <p v-for="(c, i) in preview?.conflicts || []" :key="i">{{ conflictLabel(c) }}</p>
        </div>
        <p v-else class="text-sm text-brand-success">{{ t('owner.packagesPage.noConflicts') }}</p>

        <p class="text-xs text-brand-gray-600">{{ t('owner.packagesPage.payPolicy') }}</p>
        <p v-if="confirmError" class="text-sm text-brand-error">{{ confirmError }}</p>

        <button
          type="button"
          class="canva-cta inline-flex w-full items-center justify-center px-4 py-3 text-sm font-bold disabled:opacity-50"
          style="border-radius: var(--sz-canva-radius);"
          :disabled="!canSubmitConfirm"
          :aria-busy="saving"
          @click="confirmPublish"
        >
          {{ saving ? t('owner.packagesPage.publishing') : t('owner.packagesPage.publish') }}
        </button>
      </div>
    </AppModal>

    <AppModal
      :open="showCancelConfirm"
      patterned
      sheet
      :title="t('owner.packagesPage.cancelConfirmTitle')"
      max-width-class="canva-phone-shell"
      @close="closeCancelConfirm"
    >
      <div class="space-y-3 px-1 pb-2 text-start">
        <p class="text-sm text-brand-gray-700">
          {{ t('owner.packagesPage.cancelConfirmBody', {
            title: cancelTarget?.title || '',
            seats: formatNumber(cancelSeatStats.total),
            paid: formatNumber(cancelSeatStats.paid),
            unpaid: formatNumber(cancelSeatStats.unpaid),
          }) }}
        </p>
        <p v-if="formError" class="text-sm text-brand-error">{{ formError }}</p>
        <div class="flex gap-2">
          <button
            type="button"
            class="canva-settings-secondary-btn flex-1"
            :disabled="cancelling"
            @click="closeCancelConfirm"
          >
            {{ t('common.back') }}
          </button>
          <button
            type="button"
            class="canva-black-cta flex-1"
            :disabled="cancelling"
            @click="confirmCancelPackage"
          >
            {{ cancelling ? t('owner.packagesPage.cancelling') : t('owner.packagesPage.cancelConfirmCta') }}
          </button>
        </div>
      </div>
    </AppModal>

    <AppModal
      :open="showPayLinks"
      patterned
      sheet
      :title="t('owner.packagesPage.payLinksTitle')"
      max-width-class="canva-phone-shell"
      @close="showPayLinks = false"
    >
      <div class="space-y-3 px-1 pb-2 text-start">
        <p class="text-sm text-brand-gray-600">{{ t('owner.packagesPage.payLinksHint') }}</p>
        <div
          v-for="seat in createdSeats.filter((s) => s.payUrl)"
          :key="seat.packageBookingId"
          class="space-y-1 border border-brand-gray-200 p-2 text-sm"
          style="border-radius: var(--sz-canva-radius);"
        >
          <p class="font-bold text-brand-navy">{{ seat.guestName }} · {{ formatCurrency(seat.price) }}</p>
          <bdi dir="ltr" class="block break-all text-xs text-brand-gray-700">{{ seat.payUrl }}</bdi>
          <button
            type="button"
            class="text-xs font-bold text-[#c41e1e]"
            @click="copyPayUrl(seat.payUrl || '')"
          >
            {{ t('owner.copyPayLink') }}
          </button>
        </div>
      </div>
    </AppModal>
  </div>
</template>
