<script setup lang="ts">
import { slotActiveBooking } from '#shared/slotActiveBooking.ts'
import { isoToJalaali, jalaaliDaysInMonth, jalaaliToIso, PERSIAN_MONTHS } from '#shared/jalali.ts'
import { ownerCalendarReserveBarKind } from '#shared/ownerCalendarReserveBar.ts'
import { palette } from '#shared/palette.ts'
import { isPaidPaymentStatus, isUnpaidPaymentStatus, resolvePaymentChannel } from '#shared/bookingPayment.ts'
import { parseSeriesPaymentMeta } from '#shared/athleteSeason.ts'
import { financeCalendarDetailIncome } from '#shared/financeCalendarDetailIncome.ts'
import { addDaysToIsoDate, isPastDate, isSlotStartInPast } from '#shared/localDate.ts'
import { countFutureFreeOverviewSlots } from '#shared/ownerCalendarOverview.ts'
import {
  countRecurringSessionsByDayInRange,
  ensureDayTimesForDays,
  hasValidDayTimes,
  timesInRange,
  weekdayNameFromDate,
  type DayTimeRange,
} from '#shared/recurringSessions.ts'
import { buildHourlyOptions, slotStartWithinOperatingHours } from '#shared/courtFacilities.ts'
import { isOwnerRecurringBooking } from '#shared/recurringReserve.ts'
import { bookingTimeRange } from '#shared/bookingTimeRange.ts'
import { whatsappHrefForIranMobile } from '#shared/payPin.ts'
import {
  checkedBlockedSlots,
  checkedBookedSlots,
  checkedDeskReversiblePaidSlots,
  checkedUnpaidBookedSlots,
  deskReserveSelectionIssue,
  isCancellableBookedSlot,
  isMultiSelectBlockedSlot,
  isMultiSelectBookedSlot,
  joinWithAnd,
  siblingBlockedSlots,
  siblingBookedSlots,
  sortSlotsByTimeThenCourt,
  toggleBookedSlotSelection,
  uniqueOrdered,
  toggleId,
} from '#shared/courtSlotSelection.ts'
import {
  formatGuestDisplayName,
  normalizeGuestNamePair,
  resolveLinkedGuestDisplayName,
} from '#shared/guestName.ts'
import { guestSearchHitToFormPair, type GuestSearchHit } from '#shared/guestSearch.ts'
import { dedupeGuestSearchHits } from '#shared/guestSearchDedupe.ts'
import { OWNER_SEASON_LIST_DEFAULT_LIMIT } from '#shared/ownerSeasonList.ts'
import { buildOwnerSeasonReserveQuery } from '#shared/ownerSeasonReserveQuery.ts'
import { normalizeIranPhone } from '#shared/phone.ts'
import { parseDeskPercent } from '#shared/deskCharge.ts'
import { resolveCourtOnlyDeskCharge } from '#shared/courtOnlyDiscount.ts'
import {
  applyGuestDeskInputsFromModel,
  mergeGuestMobileFromDom,
  applyGuestMobileInput,
} from '#shared/ownerDeskGuestForm.ts'
import { resolveOwnerDeskGuestSearchSurface } from '#shared/ownerDeskGuestPanel.ts'
import { exactMobileGuestSearchPick } from '#shared/ownerGuestSearchQuery.ts'
import { resolveSeasonGuestFields } from '#shared/seasonFormHydrate.ts'
import { shouldExitBookedSelectForFreeSlot } from '#shared/ownerCalendarSelection.ts'
import { deskPaymentAnchorSlot } from '#shared/deskPaymentAnchor.ts'
import { resolveDeskPaymentWrite } from '#shared/deskPaidGuard.ts'
import { isDeskCashCancelRefund, resolveRefundChannel } from '#shared/cancelRefund.ts'
import { bookingNote } from '#shared/packages.ts'
import {
  isOwnerDeskEquipmentPickerCategory,
  isSellEquipmentCategory,
  minAvailableEquipmentAcrossTimes,
  normalizeSlotTime,
} from '#shared/equipmentAvailability.ts'
import { summarizeBookingEquipmentLines } from '#shared/bookingEquipmentDisplay.ts'
import {
  WEEKLY_OCCURRENCE_MAX_WEEKS,
  clampWeeklyWeeks,
} from '#shared/weeklyOccurrences.ts'

definePageMeta({ layout: 'dashboard-owner', middleware: ['auth', 'role'], role: 'CLUB_ADMIN', ssr: false })

interface OwnerCalendarBookingEquipment {
  equipmentId: string
  priceAtBooking: number
  quantity?: number
  equipment?: { id: string; nameFa: string; nameEn: string; price: number; category: string; quantity?: number } | null
}

interface OwnerCalendarBooking {
  id?: string
  status?: string | null
  source?: string | null
  guestName?: string | null
  guestFamily?: string | null
  guestMobile?: string | null
  coachId?: string | null
  packageDraftId?: string | null
  /** Season / package series or class-package court hold — from calendar API. */
  isRecurring?: boolean | null
  payment?: {
    id?: string
    method?: string
    status?: string
    amount?: number
    gatewayRef?: string | null
    metadataJson?: string | null
  } | null
  paymentMethod?: string | null
  paymentStatus?: string | null
  comments?: string | null
  user?: { name?: string | null; nameFamily?: string | null } | null
  bookingEquipments?: OwnerCalendarBookingEquipment[]
}

interface OwnerCalendarSlot {
  id: string
  courtId: string
  date?: string
  price?: number
  startTime: string
  endTime: string
  displayStatus: string
  booking?: OwnerCalendarBooking | null
}

interface OwnerEquipment {
  id: string
  nameFa: string
  nameEn: string
  category: string
  price: number
  quantity?: number
}

interface OwnerCalendarCourt {
  id: string
  nameFa: string
  nameEn: string
  price?: number
  effectiveOpenHour?: number
  effectiveCloseHour?: number
}

interface OwnerCalendarSeriesPaymentPeer {
  id: string
  status?: string | null
  listPrice?: number
  payment?: OwnerCalendarBooking['payment']
}

interface OwnerCalendarResponse {
  date?: string
  courts?: OwnerCalendarCourt[]
  slots?: OwnerCalendarSlot[]
  /** Full-series payment rows for «رزرو فعلی» income (includes off-day + cancelled peers). */
  seriesPaymentPeers?: OwnerCalendarSeriesPaymentPeer[]
  clubOpenHour?: number
  clubCloseHour?: number
  sessionDurationMinutes?: number
  busyDates?: string[]
  softDates?: string[]
}

interface OwnerStaffCoach {
  id: string
  nameFa: string
  nameEn: string
  sessionPrice?: number
}

type ActivePanel = 'cancel' | 'unblock' | 'reserve' | 'payConfirm' | 'payLinkSent' | 'season' | 'package' | 'comments' | 'equipment' | 'block' | 'detail' | 'external' | null

type RecurringPreview = {
  willCreateCount: number
  skippedCount: number
  willCreate: Array<{ date: string; startTime: string; courtId?: string }>
  conflicts: Array<{ date: string; startTime: string; reason: string; courtId?: string }>
  courtIds?: string[]
}

type BlockWeeklyPreview = {
  willBlockCount: number
  skippedCount: number
  willBlock: Array<{ date: string; startTime: string; courtId?: string; slotId?: string }>
  conflicts: Array<{ date: string; startTime: string; reason: string; courtId?: string }>
  weeks: number
  anchorCount?: number
}

type UnblockWeeklyPreview = {
  willUnblockCount: number
  skippedCount: number
  willUnblock: Array<{ date: string; startTime: string; courtId?: string; slotId?: string }>
  conflicts: Array<{ date: string; startTime: string; reason: string; courtId?: string }>
  weeks: number
  anchorCount?: number
}

const { t, locale } = useI18n()
const localePath = useLocalePath()
const { fetchErrorMessage } = useFetchError()
const { localizedField } = useLocalizedField()
const { formatDate, formatDayNumber, formatWeekday, formatMonth, formatTimeRange, formatTimeLabel, formatNumber, formatCurrency, formatFaDigits, formatPhone } = useFormatters()
const { today } = useLocalDate()
const { public: { paymentsMode } } = useRuntimeConfig()
const { packagesEnabled, pilotNoCoach, recurringReserveEnabled } = usePilotFlags()
const payAtClubMode = computed(() => (paymentsMode || 'pay_at_club') === 'pay_at_club')

const date = ref(today())
const showDatePicker = ref(false)
const datePickerRef = ref<HTMLElement | null>(null)
const activeCourtId = ref<string | null>(null)
const calendarView = ref<'today' | 'overview' | 'season'>('today')
const selectedSlot = ref<OwnerCalendarSlot | null>(null)
const selectedSlotIds = ref<string[]>([])
/** Stable sibling set for booked cancel checkboxes (survives unchecking). */
const bookedSiblingIds = ref<string[]>([])
/** Stable sibling set for blocked unblock checkboxes (same calendar day). */
const blockedSiblingIds = ref<string[]>([])
const selectionCourtId = ref<string | null>(null)
const multiSelectMode = ref(false)
/** Teleported selection bar — measured so grid cells below it stay scrollable/tappable on phone. */
const selectionBarRef = ref<HTMLElement | null>(null)
const selectionBarClearancePx = ref(0)
let selectionBarResizeObserver: ResizeObserver | null = null
/** Phone: keep the in-flow bar short so the grid stays fully tappable. */
const selectionBarDetailsOpen = ref(false)
const showOwnerSelectionBar = computed(() =>
  calendarView.value === 'today' && selectedSlotIds.value.length > 0 && !showMenu.value,
)
/** Bottom-left toggle: multi-select booked hours on this day to block together. */
const bookedSelectMode = ref(false)
const showMenu = ref(false)
const activePanel = ref<ActivePanel>(null)
const cancelReason = ref('')
/** Whole season / class package, not the checked hours of this day. */
const cancelSeries = ref(false)
/** Whole recurring block series (not the checked hours of this day). */
const unblockSeries = ref(false)
/** From tapped session through end of the block series. */
const unblockFuture = ref(false)
type BlockSeriesSummary = {
  count: number
  startDate: string | null
  finishDate: string | null
  guestName: string
}
const blockSeriesSummary = ref<BlockSeriesSummary | null>(null)
const blockSeriesSummaryPending = ref(false)
/** Whole-package pay/unpay: first tap previews the session count, second tap applies. */
const seriesPayPreview = ref<{ status: 'PAID' | 'PAY_AT_CLUB'; count: number; amount: number } | null>(null)
type SeriesSummary = {
  kind: 'season' | 'package' | null
  id: string | null
  count: number
  startDate: string | null
  finishDate: string | null
  guestName: string
  canEditRange: boolean
}
const seriesSummary = ref<SeriesSummary | null>(null)
const seriesSummaryPending = ref(false)
const seasonRangeEditing = ref(false)
const seasonRangeFinish = ref('')
const seasonRangePreview = ref<{
  action: 'extend' | 'shorten' | 'noop'
  createCount?: number
  skipCount?: number
  cancelCount?: number
} | null>(null)
const saving = ref(false)
const previewing = ref(false)
const confirming = ref(false)
const actionError = ref('')
const flashMessage = ref('')
let flashClearTimer: ReturnType<typeof setTimeout> | null = null
watch(flashMessage, (msg) => {
  if (flashClearTimer) {
    clearTimeout(flashClearTimer)
    flashClearTimer = null
  }
  if (!msg) return
  flashClearTimer = setTimeout(() => {
    if (flashMessage.value === msg) flashMessage.value = ''
    flashClearTimer = null
  }, 4000)
})
const lastPayLink = ref<{ url: string; pin: string; mobile: string; guestName?: string } | null>(null)
const payLinkCopied = ref(false)
const payLinkSmsPending = ref(false)
const payLinkSmsStatus = ref<'idle' | 'sent' | 'failed'>('idle')
const payLinkSmsError = ref('')
/** Canva reserve sheet: آزاد / مربی (coach path still MVP-gated). */
const sessionType = ref<'free' | 'coach'>('free')
/** Grid filter: all reserved types, free-play only, or coach-tagged only. */
const sessionFilter = ref<'all' | 'free' | 'coach'>('all')
const sessionFilterDefault = 'all' as const
const sessionFilterActive = computed(() => sessionFilter.value !== sessionFilterDefault)

function clearCalendarSessionFilter() {
  sessionFilter.value = sessionFilterDefault
}
/** After season/package preview → desk pay sheet before create. */
const pendingRecurringPay = ref<'season' | 'package' | null>(null)

const weekdayOptions = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const

const form = reactive({
  guestName: '',
  guestFamily: '',
  guestMobile: '',
  paymentMethod: 'CASH',
  paymentStatus: 'PAY_AT_CLUB',
  comments: '',
  equipmentIds: [] as string[],
  equipmentQuantities: {} as Record<string, number>,
  displayStatus: 'RESERVED',
  coachId: '',
})

const guestNameInput = ref<HTMLInputElement | null>(null)
const guestFamilyInput = ref<HTMLInputElement | null>(null)
const guestMobileInput = ref<HTMLInputElement | null>(null)
const blockGuestNameInput = ref<HTMLInputElement | null>(null)
const blockGuestFamilyInput = ref<HTMLInputElement | null>(null)
const blockGuestMobileInput = ref<HTMLInputElement | null>(null)

const deskPaymentHint = ref('')
/** Suppress payment-form sync while confirmDeskPay applies mode + calls the API. */
const deskPaymentApplyPaused = ref(false)

function deskPaymentSourceFromSlot(slot?: OwnerCalendarSlot | null) {
  const booking = slot ? activeBooking(slot) : null
  const payment = booking?.payment
  return {
    previousMethod: payment?.method || booking?.paymentMethod,
    previousStatus: payment?.status || booking?.paymentStatus,
    gatewayRef: payment?.gatewayRef ?? null,
    metadataJson: payment?.metadataJson ?? null,
  }
}

function deskPaymentAnchorForWrite() {
  const anchor = deskPaymentAnchorSlot(
    selectedSlot.value,
    slotsForReserve(),
    isNewReservation(),
  )
  return deskPaymentSourceFromSlot(anchor)
}

const deskOnlinePaidLocked = computed(() => {
  const src = deskPaymentSourceFromSlot(selectedSlot.value)
  return isPaidPaymentStatus(src.previousStatus) && (src.previousMethod === 'IPG' || src.previousMethod === 'PAID')
})

const deskPaymentErrorKeys: Record<string, string> = {
  PAYMENT_METHOD_LOCKED: 'owner.deskPaymentMethodLocked',
  ONLINE_PAID_MUST_CANCEL: 'owner.deskOnlinePaidLocked',
  PAYMENT_VERIFY_PENDING: 'owner.deskPaymentVerifyPending',
}

function applyDeskPaymentForm(opts?: { submit?: boolean }) {
  const decision = resolveDeskPaymentWrite({
    requestedMethod: form.paymentMethod,
    requestedPaid: form.paymentStatus === 'PAID',
    complimentary: deskPayMode.value === 'complimentary',
    paymentsMode: payAtClubMode.value ? 'pay_at_club' : undefined,
    ...deskPaymentAnchorForWrite(),
  })
  if (decision.error) {
    if (decision.error.statusMessage === 'PAYMENT_VERIFY_PENDING' && form.paymentStatus === 'PAID') {
      form.paymentStatus = 'PAY_AT_CLUB'
      deskPaymentHint.value = t('owner.deskPaymentVerifyPending')
    }
    if (opts?.submit) {
      const key = deskPaymentErrorKeys[decision.error.statusMessage]
      actionError.value = key ? t(key) : decision.error.statusMessage
      return null
    }
    return decision
  }
  if (decision.forcedCashForManualPaid) {
    if (form.paymentMethod !== 'CASH') form.paymentMethod = 'CASH'
    if (form.paymentStatus !== 'PAID') form.paymentStatus = 'PAID'
    deskPaymentHint.value = t('owner.deskManualPaidIsCash')
    return decision
  }
  if (decision.method === 'IPG' || decision.method === 'CASH') {
    if (form.paymentMethod !== decision.method) form.paymentMethod = decision.method
  }
  if (form.paymentStatus !== decision.status) form.paymentStatus = decision.status
  if (deskPaymentHint.value && form.paymentStatus !== 'PAID') deskPaymentHint.value = ''
  return decision
}

watch(() => [form.paymentMethod, form.paymentStatus], () => {
  if (deskPaymentApplyPaused.value) return
  applyDeskPaymentForm()
})

watch(selectedSlotIds, () => {
  if (showMenu.value) return
  const anchor = selectedSlotsFull.value[0]
  if (anchor?.displayStatus === 'FREE') selectedSlot.value = anchor
})

const seasonForm = reactive({
  startDate: '',
  finishDate: '',
  days: ['Sun'] as string[],
  dayTimes: {} as Record<string, DayTimeRange>,
  comments: '',
  courtIds: [] as string[],
})

/** Default season span — 27 days ≈ 4 weekly occurrences (inclusive +28 often yields 5). */
const SEASON_DEFAULT_SPAN_DAYS = 27
/** Hint after narrowing multi-court / gapped hour selection for season. */
const seasonSelectionHint = ref('')
const packageSelectionHint = ref('')
const seasonSelectionHasGap = ref(false)
const packageSelectionHasGap = ref(false)
const seasonAcceptGap = ref(false)
const packageAcceptGap = ref(false)

const packageForm = reactive({
  coachId: '',
  startDate: '',
  finishDate: '',
  days: ['Sun'] as string[],
  dayTimes: {} as Record<string, DayTimeRange>,
  comments: '',
})

const seasonPreview = ref<RecurringPreview | null>(null)
/** When true, Back from block/note/season returns to the walk-in reserve sheet. */
const reserveFlowReturn = ref(false)
const packagePreview = ref<RecurringPreview | null>(null)

/** Weekly / season repeat on block sheet — whole pattern in one action. */
const blockWeeks = ref(1)
const blockRepeatMode = ref<'weekly' | 'season'>('weekly')
const blockSeasonForm = reactive({
  startDate: '',
  finishDate: '',
  days: [] as string[],
  dayTimes: {} as Record<string, DayTimeRange>,
  courtIds: [] as string[],
})
const blockPreview = ref<BlockWeeklyPreview | null>(null)
const blockSeasonPreview = ref<BlockWeeklyPreview | null>(null)
const unblockPreview = ref<UnblockWeeklyPreview | null>(null)
const unblockSeasonPreview = ref<UnblockWeeklyPreview | null>(null)
const blockAcceptSkips = ref(false)

const { data: equipments } = await useAuthedFetch<OwnerEquipment[]>('/api/owner/equipments')
const { data: coachesData } = await useAuthedFetch<OwnerStaffCoach[]>('/api/owner/coaches', {
  immediate: !pilotNoCoach.value,
})

const { data, pending, error, refresh } = await useAuthedFetch<OwnerCalendarResponse>('/api/owner/calendar', {
  query: computed(() => ({ date: date.value })),
})

const {
  externalOverlayEnabled,
  isExternalOnlyOccupied,
  externalSiteBadge,
  externalSourceDetails,
  externalOwnerNote,
  isExternalUncertain,
  isManuallyReleased,
  isManuallyBlocked,
  manualOverrideIdFor,
  externalStateLabel,
  refreshExternalOverlay,
} = useOwnerExternalCalendarOverlay({ date })

async function refreshCalendar() {
  await Promise.all([refresh(), refreshExternalOverlay()])
}

useOwnerClubRefresh(refreshCalendar)

watch(date, () => {
  bookedSelectMode.value = false
  clearSelection()
  void refreshCalendar()
})

async function loadOccupancyMarksForRange(from: string, to: string) {
  try {
    const month = await $fetch<{ busyDates?: string[]; softDates?: string[] }>('/api/owner/calendar', {
      query: { from, to },
    })
    const marks: Record<string, 'busy' | 'soft'> = {}
    for (const iso of month.softDates || []) marks[iso] = 'soft'
    for (const iso of month.busyDates || []) marks[iso] = 'busy'
    occupancyMarks.value = marks
  } catch {
    occupancyMarks.value = {}
  }
}

async function loadOccupancyMarks(anchorIso?: string) {
  const base = anchorIso || date.value
  const j = isoToJalaali(base)
  const from = jalaaliToIso(j.jy, j.jm, 1)
  const to = jalaaliToIso(j.jy, j.jm, jalaaliDaysInMonth(j.jy, j.jm))
  await loadOccupancyMarksForRange(from, to)
}

function onDatePickerViewChange(payload: { year: number, month: number }) {
  const from = jalaaliToIso(payload.year, payload.month, 1)
  const to = jalaaliToIso(payload.year, payload.month, jalaaliDaysInMonth(payload.year, payload.month))
  void loadOccupancyMarksForRange(from, to)
}

watch(showDatePicker, (open) => {
  if (open) loadOccupancyMarks()
})

watch(activePanel, (panel) => {
  if (panel === 'season') void loadOccupancyMarks(seasonForm.startDate || date.value)
  else if (panel === 'package') void loadOccupancyMarks(packageForm.startDate || date.value)
})

watch(
  () => [seasonForm.startDate, packageForm.startDate, activePanel.value] as const,
  ([seasonStart, packageStart, panel]) => {
    if (panel === 'season' && seasonStart) void loadOccupancyMarks(seasonStart)
    if (panel === 'package' && packageStart) void loadOccupancyMarks(packageStart)
  },
)

const hours = computed(() => {
  const set = new Set<string>()
  const duration = data.value?.sessionDurationMinutes ?? 60
  const clubOpen = data.value?.clubOpenHour ?? 8
  const clubClose = data.value?.clubCloseHour ?? 22
  data.value?.slots?.forEach((slot) => {
    const court = courts.value.find((item) => item.id === slot.courtId)
    const open = court?.effectiveOpenHour ?? clubOpen
    const close = court?.effectiveCloseHour ?? clubClose
    if (slotStartWithinOperatingHours(slot.startTime, open, close, duration)) {
      set.add(slot.startTime)
    }
  })
  return [...set].sort()
})

const courts = computed(() => data.value?.courts || [])

const gridTemplateColumns = computed(() => {
  const courtCount = Math.max(courts.value.length, 1)
  // RTL: first column is the time gutter on the RIGHT, then courts going left — Canva (9).
  return `var(--canva-cal-gutter, 2.75rem) repeat(${courtCount}, minmax(var(--canva-cal-court-min, 5.5rem), 1fr))`
})

function shiftDate(delta: number) {
  date.value = addDaysToIsoDate(date.value, delta)
}

function onDatePicked() {
  showDatePicker.value = false
  calendarView.value = 'today'
}

watch(courts, (list) => {
  if (!list.length) {
    activeCourtId.value = null
    return
  }
  if (!activeCourtId.value || !list.some((court) => court.id === activeCourtId.value)) {
    activeCourtId.value = list[0]?.id ?? null
  }
}, { immediate: true })

const activeCourt = computed(() =>
  courts.value.find((court) => court.id === activeCourtId.value) || null,
)


const overviewStats = computed(() => {
  const slots = (data.value?.slots || []) as OwnerCalendarSlot[]
  const bookable = slots.filter((slot) => slot.displayStatus !== 'CLOSED')
  const freeCount = countFutureFreeOverviewSlots(bookable, date.value, isExternalOnlyOccupied)
  const reserved = bookable.filter((slot) =>
    slot.displayStatus === 'RESERVED'
    || slot.displayStatus === 'PENDING'
    || Boolean(activeBooking(slot))
    || isExternalOnlyOccupied(slot),
  )
  const freePct = bookable.length ? Math.round((freeCount / bookable.length) * 100) : 0
  const reservedPct = bookable.length ? Math.round((reserved.length / bookable.length) * 100) : 0
  const perCourt = courts.value.map((court) => {
    const courtSlots = bookable.filter((slot) => slot.courtId === court.id)
    const used = courtSlots.filter((slot) =>
      slot.displayStatus !== 'FREE' || isExternalOnlyOccupied(slot),
    ).length
    const pct = courtSlots.length ? Math.round((used / courtSlots.length) * 100) : 0
    return {
      id: court.id,
      name: formatFaDigits(localizedField(court, 'nameFa', 'nameEn')),
      pct,
      total: courtSlots.length,
      used,
    }
  })
  return {
    freePct,
    reservedPct,
    bookingsToday: reserved.length,
    bookable: bookable.length,
    free: freeCount,
    perCourt,
  }
})

const scheduleTimeOptions = computed(() => {
  const step = data.value?.sessionDurationMinutes ?? 60
  const includeClose = activePanel.value === 'season' || activePanel.value === 'package'
  if (activePanel.value === 'season' && seasonForm.courtIds.length) {
    const selected = courts.value.filter((court) => seasonForm.courtIds.includes(court.id))
    const open = Math.min(
      ...selected.map((court) => court.effectiveOpenHour ?? data.value?.clubOpenHour ?? 8),
    )
    const close = Math.max(
      ...selected.map((court) => court.effectiveCloseHour ?? data.value?.clubCloseHour ?? 22),
    )
    return buildHourlyOptions(open, close, step, includeClose)
  }
  const court = courts.value.find((item) => item.id === selectedSlotFull.value?.courtId)
  const open = court?.effectiveOpenHour ?? data.value?.clubOpenHour ?? 8
  const close = court?.effectiveCloseHour ?? data.value?.clubCloseHour ?? 22
  return buildHourlyOptions(open, close, step, includeClose)
})
const formattedDate = computed(() => formatDate(`${date.value}T12:00:00`))
const { user } = useAuth()
const selectedClubId = useCookie<string | null>('owner_club_id', { sameSite: 'lax' })
const clubCalendarTitle = computed(() => {
  const memberships = user.value?.memberships || []
  const membership = memberships.find((m) => m.club.id === selectedClubId.value) || memberships[0]
  if (membership?.club) return localizedField(membership.club, 'nameFa', 'nameEn')
  return t('owner.calendar')
})
const calendarWelcomeLine = computed(() =>
  t('owner.calendarSubtitle', {
    date: `${formatWeekday(date.value)} ${formatDayNumber(date.value)} ${formatMonth(date.value)}`,
  }),
)
/** Keep a club switcher when the owner has more than one club (product chrome, even if Canva crop omits it). */
const ownerMemberships = computed(() => user.value?.memberships || [])
const showClubSwitcher = computed(() => ownerMemberships.value.length > 1)
const { clubOptionLabel, onSelectChange, switching: clubSwitching } = useOwnerClubSwitcher()
const occupancyMarks = ref<Record<string, 'busy' | 'soft'>>({})
const deskDiscountInput = ref('')
useAsciiDigits(deskDiscountInput, { digitsOnly: false })
const deskDiscountError = ref('')
const deskDiscountApplying = ref(false)
const deskDiscount = ref<{ code: string; percent: number; discountAmount: number } | null>(null)
const deskPercentInput = ref('')
useAsciiDigits(deskPercentInput)
const deskPayMode = ref<'cash' | 'unpaid' | 'complimentary'>('cash')
/** Owner hero must show the active club's own cover; Canva stock photos are placeholders. */
const clubHeroImage = computed(() => {
  const membership = ownerMemberships.value.find((m) => m.club.id === selectedClubId.value) || ownerMemberships.value[0]
  const raw = membership?.club?.image || '/hero/tennis-court.jpg'
  return raw.replace(/^\/uploads\/uploads\//, '/uploads/')
})

let longPressTimer: ReturnType<typeof setTimeout> | null = null
let longPressFired = false

function clearLongPressTimer() {
  if (longPressTimer) {
    clearTimeout(longPressTimer)
    longPressTimer = null
  }
}

function onSlotPointerDown(slot: OwnerCalendarSlot) {
  if (slot.displayStatus !== 'FREE') return
  if (shouldExitBookedSelectForFreeSlot(bookedSelectMode.value, slot.displayStatus)) {
    exitBookedSelectMode()
  }
  longPressFired = false
  clearLongPressTimer()
  longPressTimer = setTimeout(() => {
    longPressFired = true
    multiSelectMode.value = true
    closeMenu()
    if (!isSlotSelected(slot)) toggleFreeSlot(slot)
  }, 450)
}

function onSlotPointerEnd() {
  clearLongPressTimer()
}

const currentDate = computed(() => new Date(`${date.value}T12:00:00`))
const clubCoaches = computed(() => {
  if (pilotNoCoach.value) return [] as OwnerStaffCoach[]
  return coachesData.value || []
})
const selectedSlotFull = computed(() => {
  if (!selectedSlot.value?.id) return null
  return data.value?.slots?.find((s) => s.id === selectedSlot.value!.id) || selectedSlot.value
})
/** SoT owner-calendar side panel: read-only mirror of the last opened slot (UI state only). */
const panelSlotId = ref<string | null>(null)
watch(() => selectedSlot.value?.id, (id) => { if (id) panelSlotId.value = id })
const panelSlot = computed(() =>
  panelSlotId.value ? (data.value?.slots?.find((s) => s.id === panelSlotId.value) || null) : null,
)
const selectedSlotsFull = computed(() => {
  const picked = selectedSlotIds.value
    .map((id) => data.value?.slots?.find((s) => s.id === id))
    .filter(Boolean) as OwnerCalendarSlot[]
  const courtOrder = courts.value.map((court) => court.id)
  return sortSlotsByTimeThenCourt(picked, courtOrder)
})
function slotCourtName(slot: OwnerCalendarSlot | null | undefined) {
  if (!slot) return ''
  const court = courts.value.find((item) => item.id === slot.courtId)
  return court ? formatFaDigits(localizedField(court, 'nameFa', 'nameEn')) : ''
}
function slotCellLabel(slot: OwnerCalendarSlot) {
  const name = slotCourtName(slot)
  const time = formatTimeLabel(slot.startTime)
  return name ? `${name} ${time}` : time
}
const selectionCourtNames = computed(() =>
  uniqueOrdered(selectedSlotsFull.value.map((slot) => slotCourtName(slot)).filter(Boolean)),
)
const selectionCourtsLabel = computed(() =>
  joinWithAnd(selectionCourtNames.value, locale.value === 'fa' ? 'و' : '&'),
)
const batchMode = computed(() =>
  selectedSlotIds.value.length > 1
  && showMenu.value
  && selectedSlotsFull.value.length > 0
  && selectedSlotsFull.value.every((slot) => slot.displayStatus === 'FREE'),
)
const bookedSiblingSlots = computed(() => {
  const courtOrder = courts.value.map((court) => court.id)
  const live = bookedSiblingIds.value
    .map((id) => data.value?.slots?.find((slot) => slot.id === id))
    .filter((slot): slot is OwnerCalendarSlot => slot != null && isCancellableBookedSlot(slot))
  return sortSlotsByTimeThenCourt(live, courtOrder)
})
const blockedSiblingSlots = computed(() => {
  const courtOrder = courts.value.map((court) => court.id)
  const live = blockedSiblingIds.value
    .map((id) => data.value?.slots?.find((slot) => slot.id === id))
    .filter((slot): slot is OwnerCalendarSlot => slot != null && isMultiSelectBlockedSlot(slot))
  return sortSlotsByTimeThenCourt(live, courtOrder)
})
const showBookedCancelChecks = computed(() => bookedSiblingSlots.value.length > 1)
const showBlockedUnblockChecks = computed(() => blockedSiblingSlots.value.length > 1)
const showBlockedDetailPanel = computed(() => selectedSlotFull.value?.displayStatus === 'BLOCKED'
  && isMultiSelectBlockedSlot(selectedSlotFull.value))
const canCancelSeries = computed(() => isRecurringReservedSlot(selectedSlotFull.value))
const canUnblockBlockSeries = computed(() =>
  Boolean(showBlockedDetailPanel.value && (blockSeriesSummary.value?.count || 0) > 1),
)
const canSeriesMarkPaid = computed(() => canCancelSeries.value && canMarkPaidSlot(selectedSlotFull.value))
const canSeriesMarkUnpaid = computed(() => canCancelSeries.value && canMarkUnpaidSlot(selectedSlotFull.value))
const canEditSeasonRange = computed(() =>
  Boolean(canCancelSeries.value && seriesSummary.value?.canEditRange && seriesSummary.value.kind === 'season'),
)
const seasonRangeDirty = computed(() =>
  Boolean(
    canEditSeasonRange.value
    && seasonRangeFinish.value
    && seriesSummary.value?.finishDate
    && seasonRangeFinish.value !== seriesSummary.value.finishDate,
  ),
)
watch(() => selectedSlot.value?.id, () => {
  seriesPayPreview.value = null
  seriesSummary.value = null
  seasonRangeEditing.value = false
  seasonRangeFinish.value = ''
  seasonRangePreview.value = null
})
watch(
  () => [activePanel.value, selectedSlotFull.value?.id, canCancelSeries.value] as const,
  ([panel, slotId, recurring]) => {
    if (panel === 'detail' && slotId && recurring) void loadSeriesSummary()
  },
)
watch(
  () => [activePanel.value, selectedSlotFull.value?.id, showBlockedDetailPanel.value] as const,
  ([panel, slotId, blocked]) => {
    if (panel === 'detail' && slotId && blocked) void loadBlockSeriesSummary()
  },
)
const canBatchReserve = computed(() =>
  selectedSlotsFull.value.length > 0
    && selectedSlotsFull.value.every((slot) => slot.displayStatus === 'FREE'),
)
const canBatchBlock = computed(() =>
  selectedSlotsFull.value.length > 0
    && selectedSlotsFull.value.every((slot) => slot.displayStatus === 'FREE'),
)
const canBatchBlockBooked = computed(() =>
  selectedSlotsFull.value.length > 0
    && selectedSlotsFull.value.every((slot) => isMultiSelectBookedSlot(slot)),
)
const canBatchUnblockBlocked = computed(() =>
  selectedSlotsFull.value.length > 0
    && selectedSlotsFull.value.every((slot) => isMultiSelectBlockedSlot(slot)),
)
const selectionBarBookedBlock = computed(() =>
  bookedSelectMode.value && canBatchBlockBooked.value,
)
const selectionBarBlockedUnblock = computed(() =>
  bookedSelectMode.value && canBatchUnblockBlocked.value,
)
const selectionBarMixedOccupied = computed(() =>
  bookedSelectMode.value
  && selectedSlotsFull.value.length > 0
  && !canBatchBlockBooked.value
  && !canBatchUnblockBlocked.value,
)
const selectionHasUnavailableSlot = computed(() => {
  if (bookedSelectMode.value) {
    if (selectionBarMixedOccupied.value) return true
    return selectedSlotsFull.value.some((slot) =>
      !isMultiSelectBookedSlot(slot) && !isMultiSelectBlockedSlot(slot),
    )
  }
  return selectedSlotsFull.value.some((slot) => slot.displayStatus !== 'FREE')
})
const canSelectionCancel = computed(() =>
  !bookedSelectMode.value
  && selectedSlotsFull.value.some((slot) => isCancellableBookedSlot(slot)),
)

watch(canBatchReserve, (ok) => {
  if (ok) actionError.value = ''
})
const courtPrice = computed(() => {
  if (selectedSlotsFull.value.length) {
    return selectedSlotsFull.value.reduce((sum, slot) => sum + (slot.price ?? 0), 0)
  }
  return selectedSlotFull.value?.price ?? 0
})
/** Season estimate: average court price; session count covers every selected court. */
const seasonCourtPrice = computed(() => {
  const selected = courts.value.filter((court) => seasonForm.courtIds.includes(court.id))
  if (selected.length) {
    const sum = selected.reduce((total, court) => {
      const fromSlot = data.value?.slots?.find((slot) => slot.courtId === court.id && slot.displayStatus === 'FREE')
      return total + (fromSlot?.price ?? court.price ?? 0)
    }, 0)
    return Math.round(sum / selected.length)
  }
  const slot = selectedSlotFull.value
    || selectedSlotsFull.value.find((s) => s.id === selectedSlot.value?.id)
    || selectedSlotsFull.value[0]
  return slot?.price ?? 0
})
const packageCourtPrice = computed(() => {
  const slot = selectedSlotFull.value
    || selectedSlotsFull.value.find((s) => s.id === selectedSlot.value?.id)
    || selectedSlotsFull.value[0]
  return slot?.price ?? 0
})
const selectedCoach = computed(() => {
  if (!packageForm.coachId) return null
  return clubCoaches.value.find((coach) => coach.id === packageForm.coachId) || null
})
const dayNumber = computed(() => formatDayNumber(currentDate.value))
const weekdayLabel = computed(() => formatWeekday(currentDate.value))
const monthLabel = computed(() => formatMonth(currentDate.value))
const dateNavLabel = computed(() => `${weekdayLabel.value} | ${dayNumber.value} ${monthLabel.value}`)

const dateStripDays = computed(() => {
  const centerOffset = 3
  return Array.from({ length: 7 }, (_, index) => {
    const iso = addDaysToIsoDate(date.value, index - centerOffset)
    const cellDate = new Date(`${iso}T12:00:00`)
    return {
      iso,
      dayNumber: formatDayNumber(cellDate),
      weekday: formatWeekday(cellDate),
      isToday: iso === today(),
    }
  })
})

function closeDatePicker() {
  showDatePicker.value = false
}

function onDocumentClick(event: MouseEvent) {
  if (!showDatePicker.value) return
  const target = event.target as Node | null
  if (target && datePickerRef.value && !datePickerRef.value.contains(target)) {
    closeDatePicker()
  }
}

onMounted(() => {
  document.addEventListener('click', onDocumentClick)
})

onUnmounted(() => {
  document.removeEventListener('click', onDocumentClick)
  clearLongPressTimer()
  if (flashClearTimer) clearTimeout(flashClearTimer)
})

function activeBooking(slot: OwnerCalendarSlot | null | undefined) {
  const booking = slot?.booking
  if (!booking || booking.status === 'CANCELLED') return null
  return booking
}

function isReservedDisplayStatus(status: string) {
  return status === 'RESERVED' || status === 'PUBLIC' || status === 'TEAM'
}

function slotPaymentChannel(slot?: OwnerCalendarSlot | null) {
  const booking = activeBooking(slot)
  if (!booking) return null
  return resolvePaymentChannel(
    booking.payment?.method || booking.paymentMethod,
    booking.payment?.status || booking.paymentStatus,
  )
}

function isIpgReservedSlot(slot?: OwnerCalendarSlot | null) {
  return isReservedDisplayStatus(slot?.displayStatus || '') && slotPaymentChannel(slot) === 'IPG'
}

function isRecurringReservedSlot(slot?: OwnerCalendarSlot | null) {
  return isReservedDisplayStatus(slot?.displayStatus || '') && isOwnerRecurringBooking(activeBooking(slot))
}

function isCoachReservedSlot(slot?: OwnerCalendarSlot | null) {
  if (pilotNoCoach.value) return false
  return Boolean(activeBooking(slot)?.coachId)
}

/** Owner desk / walk-in reserve (not athlete Inbox / PLATFORM). */
function isClubDeskReservedSlot(slot?: OwnerCalendarSlot | null) {
  return activeBooking(slot)?.source === 'CLUB'
}

function slotClass(status: string, slot?: OwnerCalendarSlot | null) {
  const map: Record<string, string> = {
    FREE: 'slot-free',
    RESERVED: 'slot-reserved',
    PUBLIC: 'slot-public',
    TEAM: 'slot-team',
    PENDING: 'slot-pending',
    CANCELLED: 'slot-cancel',
    CLOSED: 'slot-closed',
    BLOCKED: 'slot-blocked',
  }
  const base = map[status] || 'slot-free'
  if (slot && status === 'FREE' && !pending.value && slotIsInPast(slot)) return `${base} slot-past`
  if (isReservedDisplayStatus(status)) {
    const parts = [base]
    // Recurring series gets its own grid color (paid/unpaid still in cell badge / detail).
    if (isRecurringReservedSlot(slot)) parts.push('slot-reserved-recurring')
    // Unpaid wins over channel so desk unpaid / pending-online never look like settled pink.
    else if (isUnpaidPaymentStatus(slotPaymentStatus(slot))) parts.push('slot-reserved-unpaid')
    else if (slotPaymentChannel(slot) === 'IPG') parts.push('slot-reserved-ipg')
    else parts.push('slot-reserved-cash')
    if (isCoachReservedSlot(slot)) parts.push('slot-reserved-coach')
    else if (isClubDeskReservedSlot(slot)) parts.push('slot-reserved-club')
    return parts.join(' ')
  }
  return base
}

function slotMatchesSessionFilter(slot?: OwnerCalendarSlot | null) {
  if (!slot || sessionFilter.value === 'all' || pilotNoCoach.value) return true
  if (slot.displayStatus === 'FREE' || slot.displayStatus === 'BLOCKED' || slot.displayStatus === 'CLOSED') {
    return sessionFilter.value === 'free'
  }
  if (!isReservedDisplayStatus(slot.displayStatus) && slot.displayStatus !== 'PENDING') return true
  const coach = isCoachReservedSlot(slot)
  return sessionFilter.value === 'coach' ? coach : !coach
}

function isPastFreeSlot(slot: OwnerCalendarSlot | null | undefined) {
  if (pending.value) return false
  return Boolean(slot && slot.displayStatus === 'FREE' && slotIsInPast(slot))
}

function gridSlotShowsSelectCheck(slot: OwnerCalendarSlot | null | undefined) {
  if (!slot) return false
  if (slot.displayStatus === 'FREE') return true
  return bookedSelectMode.value && (isMultiSelectBookedSlot(slot) || isMultiSelectBlockedSlot(slot))
}

function isSelectModeGridSlot(slot: OwnerCalendarSlot | null | undefined) {
  return Boolean(slot && (isMultiSelectBookedSlot(slot) || isMultiSelectBlockedSlot(slot)))
}

function gridCellClasses(courtId: string, hour: string) {
  const slot = cellSlot(courtId, hour)
  if (isManuallyBlocked(slot)) {
    return [
      'slot-blocked',
      'slot-manual-block',
      slot && isSlotSelected(slot) ? 'canva-cal-grid-cell-selected' : '',
      slot && !slotMatchesSessionFilter(slot) ? 'canva-cal-grid-cell-filtered-out' : '',
    ]
  }
  if (isManuallyReleased(slot)) {
    return [
      'slot-free',
      'slot-manual-release',
      slot && isSlotSelected(slot) ? 'canva-cal-grid-cell-selected' : '',
      slot && !slotMatchesSessionFilter(slot) ? 'canva-cal-grid-cell-filtered-out' : '',
    ]
  }
  if (isExternalOnlyOccupied(slot)) {
    return [
      'slot-blocked',
      slot && isSlotSelected(slot) ? 'canva-cal-grid-cell-selected' : '',
      slot && !slotMatchesSessionFilter(slot) ? 'canva-cal-grid-cell-filtered-out' : '',
    ]
  }
  if (isExternalUncertain(slot)) {
    return [
      'slot-external-uncertain',
      slot && isSlotSelected(slot) ? 'canva-cal-grid-cell-selected' : '',
      slot && !slotMatchesSessionFilter(slot) ? 'canva-cal-grid-cell-filtered-out' : '',
    ]
  }
  return [
    slotClass(slot?.displayStatus || 'FREE', slot),
    slot && isSlotSelected(slot) ? 'canva-cal-grid-cell-selected' : '',
    slot && !slotMatchesSessionFilter(slot) ? 'canva-cal-grid-cell-filtered-out' : '',
  ]
}

function statusLabel(status: string) {
  return t(`owner.status.${status}`)
}

function cellSlot(courtId: string, hour: string) {
  return data.value?.slots?.find((s) => s.courtId === courtId && s.startTime === hour)
}

function bookingSourceLabel(source?: string | null) {
  if (source === 'PLATFORM') return t('owner.bookingSourcePlatform')
  if (source === 'CLUB') return t('owner.bookingSourceClub')
  return ''
}

function slotGuestLine(slot: OwnerCalendarSlot | null | undefined) {
  if (!slot) return ''
  if (isManuallyReleased(slot)) return t('owner.manualOverrideReleased')
  if (isManuallyBlocked(slot)) return t('owner.manualOverrideBlocked')
  if (isExternalOnlyOccupied(slot) || isExternalUncertain(slot)) return externalSiteBadge(slot)
  if (slot.displayStatus === 'FREE') return ''
  if (slot.displayStatus === 'BLOCKED' || slot.displayStatus === 'CLOSED') {
    const booking = activeBooking(slot)
    const blockedFor = resolveLinkedGuestDisplayName({
      guestName: booking?.guestName,
      guestFamily: booking?.guestFamily,
      userName: booking?.user?.name,
      userNameFamily: booking?.user?.nameFamily,
    })
    return blockedFor || t('owner.slotBlockedLabel')
  }
  const booking = activeBooking(slot)
  const fullName = resolveLinkedGuestDisplayName({
    guestName: booking?.guestName,
    guestFamily: booking?.guestFamily,
    userName: booking?.user?.name,
    userNameFamily: booking?.user?.nameFamily,
  })
  return fullName || statusLabel(slot.displayStatus)
}

function slotNoteLine(slot: OwnerCalendarSlot | null | undefined) {
  if (!slot) return ''
  if (isExternalOnlyOccupied(slot)) return externalOwnerNote(slot)
  if (slot.displayStatus === 'FREE') return ''
  return bookingNote(activeBooking(slot)?.comments)
}

function slotCellTitle(slot: OwnerCalendarSlot | null | undefined) {
  if (!slot) return ''
  if (isExternalOnlyOccupied(slot) || isExternalUncertain(slot)) {
    return [externalSiteBadge(slot), externalOwnerNote(slot)].filter(Boolean).join(' — ')
  }
  if (slot.displayStatus === 'FREE') {
    return isPastFreeSlot(slot) ? t('owner.slotPast') : ''
  }
  const pay = slotPaymentBadge(slot)
  const coach = slotCoachBadge(slot)
  const source = bookingSourceLabel(activeBooking(slot)?.source)
  const equip = slotBookingEquipmentLines(slot).join(' · ')
  return [slotGuestLine(slot), equip, coach, source, pay, slotNoteLine(slot)].filter(Boolean).join(' — ')
}

function slotPaymentStatus(slot: OwnerCalendarSlot | null | undefined) {
  const booking = activeBooking(slot)
  if (!booking) return null
  return booking.payment?.status || booking.paymentStatus || null
}

function peersForSeriesPaymentGroup(
  booking: OwnerCalendarBooking,
  slotListPrice: number,
  source: OwnerCalendarSeriesPaymentPeer[],
) {
  const meta = parseSeriesPaymentMeta(booking.payment?.metadataJson)
  const primaryId = meta.coveredByBookingId?.trim()
    || meta.groupPrimaryBookingId?.trim()
    || booking.id
  const seasonId = meta.seasonBookingId?.trim()
  const peers = []
  for (const row of source) {
    if (!row?.id) continue
    const rowMeta = parseSeriesPaymentMeta(row.payment?.metadataJson)
    const rowPrimary = rowMeta.coveredByBookingId?.trim()
      || rowMeta.groupPrimaryBookingId?.trim()
      || row.id
    const sameSeason = seasonId && rowMeta.seasonBookingId?.trim() === seasonId
    if (
      row.id === primaryId
      || rowPrimary === primaryId
      || rowMeta.coveredByBookingId === primaryId
      || sameSeason
    ) {
      peers.push({
        id: row.id,
        status: row.status,
        payment: row.payment ?? null,
        listPrice: row.listPrice ?? (row.id === booking.id ? slotListPrice : 0),
      })
    }
  }
  return peers
}

function seriesLedgerPeersFor(slot: OwnerCalendarSlot | null | undefined) {
  const booking = activeBooking(slot)
  if (!booking?.id) return []
  const apiPeers = data.value?.seriesPaymentPeers
  if (apiPeers?.length) {
    const fromApi = peersForSeriesPaymentGroup(booking, slot?.price ?? 0, apiPeers)
    if (fromApi.length) return fromApi
  }
  const slots = (data.value?.slots || []) as OwnerCalendarSlot[]
  const fromDay = []
  for (const candidate of slots) {
    const row = activeBooking(candidate)
    if (!row?.id) continue
    fromDay.push({
      id: row.id,
      status: row.status,
      payment: row.payment ?? null,
      listPrice: candidate.price ?? 0,
    })
  }
  const fromSlots = peersForSeriesPaymentGroup(booking, slot?.price ?? 0, fromDay)
  return fromSlots.length
    ? fromSlots
    : [{
        id: booking.id,
        status: booking.status,
        payment: booking.payment ?? null,
        listPrice: slot?.price ?? 0,
      }]
}

function detailBookingAmount(slot: OwnerCalendarSlot | null | undefined) {
  const booking = activeBooking(slot)
  if (!booking?.id) return 0
  return financeCalendarDetailIncome(
    booking.id,
    booking.status || '',
    booking.payment ?? null,
    slot?.price ?? 0,
    {
      deskHold: slot?.displayStatus === 'BLOCKED',
      peers: seriesLedgerPeersFor(slot),
    },
  )
}

function slotMeta(slot: OwnerCalendarSlot | null | undefined) {
  if (!slot || slot.displayStatus === 'FREE') return ''
  if (slot.displayStatus === 'BLOCKED') {
    return activeBooking(slot)?.guestMobile || ''
  }
  if (slot.displayStatus === 'CLOSED') return ''

  return activeBooking(slot)?.guestMobile || ''
}

function slotPaymentBadge(slot: OwnerCalendarSlot | null | undefined) {
  const status = slotPaymentStatus(slot)
  if (!status || slot?.displayStatus === 'FREE' || slot?.displayStatus === 'BLOCKED')
    return ''
  // Soft online hold — distinct from desk unpaid «بدهی».
  if (slot?.displayStatus === 'PENDING') return t('owner.status.PENDING')
  // Short grid labels stay readable in narrow phone columns (full strings in title/panel).
  if (isUnpaidPaymentStatus(status)) return t('owner.slotPayUnpaidShort')
  if (isPaidPaymentStatus(status)) return t('owner.slotPayPaidShort')
  return t(`booking.paymentStatus.${status}`)
}

function slotPaymentBadgeClass(slot: OwnerCalendarSlot | null | undefined) {
  const status = slotPaymentStatus(slot)
  if (!status) return ''
  return isUnpaidPaymentStatus(status) ? 'canva-slot-pay-unpaid' : 'canva-slot-pay-paid'
}

function slotCoachBadge(slot: OwnerCalendarSlot | null | undefined) {
  if (!isCoachReservedSlot(slot)) return ''
  return t('owner.slotSessionCoach')
}

function resolveReserveCoachId(): string | null {
  if (pilotNoCoach.value || sessionType.value !== 'coach') return null
  return form.coachId.trim() || null
}

function resetPanels() {
  activePanel.value = null
}

function defaultPanelForSlot(slot: OwnerCalendarSlot): ActivePanel {
  if (isManuallyBlocked(slot) || isExternalOnlyOccupied(slot) || isExternalUncertain(slot)) return 'external'
  if (slot.displayStatus === 'BLOCKED' && isMultiSelectBlockedSlot(slot)) return 'detail'
  if (slot.displayStatus === 'BLOCKED') return 'block'
  if (slot.displayStatus === 'CLOSED') return 'comments'
  if (activeBooking(slot) || (slot.displayStatus !== 'FREE' && slot.displayStatus !== 'BLOCKED')) return 'detail'
  // Free slot: reserve/block open from the selection bar with an explicit panel.
  return null
}

function courtColumnLabel(court: { nameFa: string; nameEn: string }, index: number) {
  const name = formatFaDigits(localizedField(court, 'nameFa', 'nameEn'))
  return name || t('booking.courtNumber', { n: formatNumber(index + 1) })
}

function hasSlotNote(slot: OwnerCalendarSlot | null | undefined) {
  if (isExternalOnlyOccupied(slot)) return Boolean(externalOwnerNote(slot))
  return Boolean(bookingNote(activeBooking(slot)?.comments))
}

function gridCellBarClass(slot?: OwnerCalendarSlot | null) {
  if (isManuallyBlocked(slot)) return 'canva-cal-grid-cell-bar-blocked'
  if (isManuallyReleased(slot)) return 'canva-cal-grid-cell-bar-free'
  if (isExternalOnlyOccupied(slot)) return 'canva-cal-grid-cell-bar-blocked'
  const status = slot?.displayStatus || 'FREE'
  if (isReservedDisplayStatus(status)) {
    const kind = ownerCalendarReserveBarKind({
      source: activeBooking(slot)?.source,
      coachId: activeBooking(slot)?.coachId,
      recurring: isRecurringReservedSlot(slot),
      unpaid: isUnpaidPaymentStatus(slotPaymentStatus(slot)),
      ipg: isIpgReservedSlot(slot),
      pilotNoCoach: pilotNoCoach.value,
    })
    return `canva-cal-grid-cell-bar-reserved-${kind}`
  }
  const map: Record<string, string> = {
    FREE: 'canva-cal-grid-cell-bar-free',
    PENDING: 'canva-cal-grid-cell-bar-pending',
    CANCELLED: 'canva-cal-grid-cell-bar-cancel',
    CLOSED: 'canva-cal-grid-cell-bar-closed',
    BLOCKED: 'canva-cal-grid-cell-bar-blocked',
  }
  return map[status] || 'canva-cal-grid-cell-bar-free'
}

function setSelectionReserveError() {
  if (deskReserveSelectionIssue(selectedSlotsFull.value) === 'unavailable') {
    actionError.value = t('booking.errors.slotNotAvailable')
    return
  }
  actionError.value = ''
}

const guestSuggestions = ref<GuestSearchHit[]>([])
const guestSearchOpen = ref(false)
const guestSearchPending = ref(false)
let guestSearchTimer: ReturnType<typeof setTimeout> | null = null
let guestSearchRequest = 0
const guestSearchScheduledAt = ref(0)
let guestInputSuppressUntil = 0

function clearGuestSearch() {
  if (guestSearchTimer) {
    clearTimeout(guestSearchTimer)
    guestSearchTimer = null
  }
  guestSearchScheduledAt.value = 0
  guestSuggestions.value = []
  guestSearchOpen.value = false
  guestSearchPending.value = false
}

async function runGuestSearch(raw: string, field: 'name' | 'mobile') {
  const q = raw.trim()
  if (q.length < 2) {
    guestSuggestions.value = []
    guestSearchOpen.value = false
    guestSearchPending.value = false
    return
  }
  const requestId = ++guestSearchRequest
  guestSearchPending.value = true
  guestSearchOpen.value = true
  try {
    const res = await $fetch<{ guests: GuestSearchHit[] }>('/api/owner/guests/search', {
      query: { q, field },
    })
    if (requestId !== guestSearchRequest) return
    guestSuggestions.value = dedupeGuestSearchHits(res.guests || [])
    const autoPick = field === 'mobile'
      ? exactMobileGuestSearchPick(q, guestSuggestions.value)
      : null
    if (autoPick) {
      selectGuestSuggestion(autoPick)
      return
    }
  } catch {
    if (requestId !== guestSearchRequest) return
    guestSuggestions.value = []
  } finally {
    if (requestId === guestSearchRequest) {
      guestSearchPending.value = false
      guestSearchOpen.value = guestSuggestions.value.length > 0
    }
  }
}

function scheduleGuestSearch(raw: string, field: 'name' | 'mobile') {
  const q = raw.trim()
  if (guestSearchTimer) clearTimeout(guestSearchTimer)
  guestSearchTimer = null
  if (q.length < 2) {
    guestSuggestions.value = []
    guestSearchOpen.value = false
    guestSearchPending.value = false
    return
  }
  /** Fast typists never hit a 250ms idle — cap wait so suggestions still load. */
  const maxWaitMs = 400
  const now = Date.now()
  const lastAt = guestSearchScheduledAt.value
  if (!lastAt || now - lastAt >= maxWaitMs) {
    guestSearchScheduledAt.value = now
    void runGuestSearch(raw, field)
  }
  guestSearchTimer = setTimeout(() => {
    guestSearchScheduledAt.value = Date.now()
    void runGuestSearch(raw, field)
    guestSearchTimer = null
  }, 120)
}

const guestSearchSource = ref<'name' | 'mobile'>('name')

function onGuestNameFieldInput() {
  if (Date.now() < guestInputSuppressUntil) return
  guestSearchSource.value = 'name'
  scheduleGuestSearch(formatGuestDisplayName(form.guestName, form.guestFamily), 'name')
}

function activeGuestDeskInputElements() {
  const surface = resolveOwnerDeskGuestSearchSurface(activePanel.value)
  if (surface === 'blockSlot') {
    return {
      guestName: blockGuestNameInput.value,
      guestFamily: blockGuestFamilyInput.value,
      guestMobile: blockGuestMobileInput.value,
    }
  }
  return {
    guestName: guestNameInput.value,
    guestFamily: guestFamilyInput.value,
    guestMobile: guestMobileInput.value,
  }
}

function syncGuestFieldsFromDom() {
  if (!import.meta.client) return
  const { guestName: nameEl, guestFamily: familyEl, guestMobile: mobileEl } = activeGuestDeskInputElements()
  if (nameEl?.value.trim()) form.guestName = nameEl.value
  if (familyEl?.value.trim()) form.guestFamily = familyEl.value
  if (mobileEl) {
    form.guestMobile = mergeGuestMobileFromDom(form.guestMobile, mobileEl.value)
  }
}

function onGuestMobileInput(event: Event) {
  if (Date.now() < guestInputSuppressUntil) return
  const raw = (event.target as HTMLInputElement).value
  form.guestMobile = applyGuestMobileInput(raw)
  guestSearchSource.value = 'mobile'
  scheduleGuestSearch(form.guestMobile, 'mobile')
}

function syncGuestInputsFromModel() {
  if (!import.meta.client) return
  applyGuestDeskInputsFromModel(
    {
      guestName: form.guestName,
      guestFamily: form.guestFamily,
      guestMobile: form.guestMobile,
    },
    activeGuestDeskInputElements(),
  )
}

function paintGuestInputsAfterSelect() {
  syncGuestInputsFromModel()
  nextTick(() => {
    syncGuestInputsFromModel()
    if (import.meta.client) requestAnimationFrame(() => syncGuestInputsFromModel())
  })
}

function selectGuestSuggestion(guest: GuestSearchHit) {
  guestSearchRequest += 1
  guestInputSuppressUntil = Date.now() + 450
  const parts = guestSearchHitToFormPair(guest)
  form.guestName = parts.guestName
  form.guestFamily = parts.guestFamily
  if (guest.mobile) form.guestMobile = guest.mobile
  clearGuestSearch()
  paintGuestInputsAfterSelect()
}

function closeGuestSearchSoon() {
  setTimeout(() => {
    guestSearchOpen.value = false
  }, 150)
}

function detailCoachLabel() {
  const booking = activeBooking(selectedSlotFull.value)
  if (!booking?.coachId) return t('owner.sessionTypeFree')
  const coach = clubCoaches.value.find((item) => item.id === booking.coachId)
  if (!coach) return t('owner.sessionTypeCoach')
  return localizedField(coach, 'nameFa', 'nameEn')
}

const menuIconMap: Record<string, { icon: string; wrap: string }> = {
  markPaid: { icon: 'payments', wrap: 'bg-emerald-50 text-emerald-700' },
  markUnpaid: { icon: 'undo', wrap: 'bg-amber-50 text-amber-800' },
  cancel: { icon: 'event_busy', wrap: 'bg-red-50 text-red-600' },
  block: { icon: 'block', wrap: 'bg-brand-gray-100 text-brand-gray-600' },
  reserve: { icon: 'event_available', wrap: 'bg-brand-primary-soft text-brand-primary' },
  season: { icon: 'event_repeat', wrap: 'bg-brand-primary-soft text-brand-primary' },
  package: { icon: 'sports', wrap: 'bg-brand-primary-soft text-brand-primary' },
  comments: { icon: 'chat', wrap: 'bg-brand-lavender text-brand-navy' },
  equipment: { icon: 'inventory_2', wrap: 'bg-brand-lavender text-brand-navy' },
  close: { icon: 'close', wrap: 'bg-brand-gray-100 text-brand-gray-600' },
}

function menuIcon(key: string) {
  return menuIconMap[key]?.icon || 'circle'
}

function menuIconWrap(key: string) {
  return menuIconMap[key]?.wrap || 'bg-brand-gray-100 text-brand-gray-600'
}

function defaultDayRange(fullSlot: { startTime: string; endTime: string }): DayTimeRange {
  return {
    start: fullSlot.startTime.slice(0, 5),
    end: fullSlot.endTime.slice(0, 5),
  }
}

function seasonScheduleValid() {
  return hasValidDayTimes(seasonForm.dayTimes, seasonForm.days)
}

function packageScheduleValid() {
  return hasValidDayTimes(packageForm.dayTimes, packageForm.days)
}

function equipmentPriceForItem(item: { category: string; price: number }) {
  if (item.category === 'CLUB') return 0
  return item.price || 0
}

function equipmentStock(item: { quantity?: number }) {
  return Math.max(0, Number(item.quantity ?? 1))
}

function reserveEquipmentExcludeBookingId() {
  if (isNewReservation()) return undefined
  const slot = selectedSlotFull.value
  return activeBooking(slot)?.id
}

function reserveEquipmentStartTimes() {
  const slots = slotsForReserve()
  return uniqueOrdered(slots.map((slot) => normalizeSlotTime(slot.startTime)).filter(Boolean))
}

const equipmentLiveAvailability = ref<Record<string, number>>({})

async function refreshEquipmentLiveAvailability() {
  const clubId = selectedClubId.value
  const sellIds = (equipments.value || [])
    .filter((item) => isSellEquipmentCategory(item.category))
    .map((item) => item.id)
  if (!clubId || !sellIds.length) {
    equipmentLiveAvailability.value = {}
    return
  }
  try {
    const startTimes = reserveEquipmentStartTimes()
    const result = await $fetch<{ available: Record<string, number> }>('/api/equipment/availability', {
      method: 'POST',
      body: {
        clubId,
        date: date.value,
        startTimes: startTimes.length ? startTimes : undefined,
        equipmentIds: sellIds,
        excludeBookingId: reserveEquipmentExcludeBookingId(),
      },
    })
    equipmentLiveAvailability.value = result.available || {}
  }
  catch {
    equipmentLiveAvailability.value = {}
  }
}

/** Available units: SELL = remaining inventory; RENTAL = concurrent at selected slot time(s). */
function equipmentAvailable(item: { id: string; quantity?: number; category?: string }) {
  if (isSellEquipmentCategory(item.category)) {
    const live = equipmentLiveAvailability.value[item.id]
    if (live != null) return Math.max(0, live)
    return equipmentStock(item)
  }
  const slots = slotsForReserve()
  if (!slots.length) return equipmentStock(item)
  return minAvailableEquipmentAcrossTimes(
    data.value?.slots || [],
    item.id,
    date.value,
    reserveEquipmentStartTimes(),
    equipmentStock(item),
    reserveEquipmentExcludeBookingId(),
  )
}

function sumEquipmentIds(ids: string[], quantities?: Record<string, number>) {
  return (equipments.value || [])
    .filter((item) => ids.includes(item.id))
    .reduce((sum, item) => {
      const qty = Math.max(1, quantities?.[item.id] || 1)
      return sum + equipmentPriceForItem(item) * qty
    }, 0)
}

function equipmentOptionLabel(item: { nameFa: string; nameEn: string; category: string; price: number }) {
  const name = localizedField(item, 'nameFa', 'nameEn')
  if (item.category === 'CLUB' || !item.price) return `${name} (${t('owner.free')})`
  return `${name} — ${formatCurrency(item.price)}`
}

function slotBookingEquipmentLines(slot: OwnerCalendarSlot | null | undefined): string[] {
  const booking = activeBooking(slot)
  if (!booking?.bookingEquipments?.length) return []
  return summarizeBookingEquipmentLines(booking.bookingEquipments, (row) =>
    row.equipment ? localizedField(row.equipment, 'nameFa', 'nameEn') : '',
  )
}

function equipmentQuantitiesPayload(ids: string[] = form.equipmentIds) {
  const out: Record<string, number> = {}
  for (const id of ids) {
    out[id] = Math.max(1, form.equipmentQuantities[id] || 1)
  }
  return out
}

const reserveEquipmentPrice = computed(() => {
  const base = sumEquipmentIds(form.equipmentIds, form.equipmentQuantities)
  if (batchMode.value && activePanel.value === 'reserve') {
    return base * selectedSlotsFull.value.length
  }
  return base
})
const seasonEquipmentPrice = computed(() => sumEquipmentIds(form.equipmentIds, form.equipmentQuantities))
const packageEquipmentPrice = computed(() => sumEquipmentIds(form.equipmentIds, form.equipmentQuantities))
const seasonDateRangeInvalid = computed(() =>
  Boolean(seasonForm.startDate && seasonForm.finishDate && seasonForm.finishDate < seasonForm.startDate),
)
const seasonDatesValid = computed(() =>
  Boolean(seasonForm.startDate && seasonForm.finishDate && !seasonDateRangeInvalid.value),
)
const seasonSessionCount = computed(() => {
  if (!seasonDatesValid.value) return 0
  const perCourt = countRecurringSessionsByDayInRange(
    seasonForm.dayTimes,
    seasonForm.days,
    seasonForm.startDate,
    seasonForm.finishDate,
  )
  const courtCount = Math.max(1, seasonForm.courtIds.length)
  return perCourt * courtCount
})
const packageDateRangeInvalid = computed(() =>
  Boolean(packageForm.startDate && packageForm.finishDate && packageForm.finishDate < packageForm.startDate),
)
const packageStartInPast = computed(() =>
  Boolean(packageForm.startDate && isPastDate(packageForm.startDate)),
)
const packageDatesValid = computed(() =>
  Boolean(packageForm.startDate && packageForm.finishDate && !packageDateRangeInvalid.value && !packageStartInPast.value),
)
const packageSessionCount = computed(() => {
  if (!packageDatesValid.value) return 0
  return countRecurringSessionsByDayInRange(
    packageForm.dayTimes,
    packageForm.days,
    packageForm.startDate,
    packageForm.finishDate,
  )
})
const seasonSessionLabel = computed(() => {
  if (!seasonSessionCount.value || !seasonForm.days.length || !seasonDatesValid.value) return ''
  const dayLabels = seasonForm.days.map((day) => t(`owner.weekdays.${day}`)).join(locale.value === 'fa' ? ' و ' : ' & ')
  return t('owner.seasonPage.sessionCountLabel', {
    count: seasonSessionCount.value,
    start: formatDate(seasonForm.startDate),
    end: formatDate(seasonForm.finishDate),
    days: dayLabels,
    timeRange: t('owner.seasonPage.perDayTimes'),
  })
})
/** Prefer previewed free-slot count so the footer total matches what will actually book. */
const seasonBillableSessionCount = computed(() => {
  if (seasonPreview.value && seasonPreview.value.willCreateCount > 0) {
    return seasonPreview.value.willCreateCount
  }
  return seasonSessionCount.value
})
const packageSessionLabel = computed(() => {
  if (!packageSessionCount.value || !packageForm.days.length || !packageDatesValid.value) return ''
  const dayLabels = packageForm.days.map((day) => t(`owner.weekdays.${day}`)).join(locale.value === 'fa' ? ' و ' : ' & ')
  return t('owner.seasonPage.sessionCountLabel', {
    count: packageSessionCount.value,
    start: formatDate(packageForm.startDate),
    end: formatDate(packageForm.finishDate),
    days: dayLabels,
    timeRange: t('owner.seasonPage.perDayTimes'),
  })
})
const packageBillableSessionCount = computed(() => {
  if (packagePreview.value && packagePreview.value.willCreateCount > 0) {
    return packagePreview.value.willCreateCount
  }
  return packageSessionCount.value
})

function measureSelectionBarClearance() {
  if (typeof window === 'undefined') return
  const bar = selectionBarRef.value
  if (!bar || !selectedSlotIds.value.length || showMenu.value) {
    selectionBarClearancePx.value = 0
    return
  }
  const barHeight = bar.getBoundingClientRect().height
  const root = document.documentElement
  const rootStyles = getComputedStyle(root)
  const tab = Number.parseFloat(rootStyles.getPropertyValue('--sz-tab-bar-height') || '0') || 56
  const safe = Number.parseFloat(rootStyles.getPropertyValue('--sz-safe-bottom') || '0') || 0
  const desk = window.matchMedia('(min-width: 1024px)').matches
  // Fixed bar sits above bottom nav on phone; page padding must clear tab + safe + bar.
  selectionBarClearancePx.value = desk
    ? Math.ceil(barHeight + 16)
    : Math.ceil(barHeight + tab + safe + 16)
}

function stopSelectionBarClearanceObserver() {
  selectionBarResizeObserver?.disconnect()
  selectionBarResizeObserver = null
}

function startSelectionBarClearanceObserver() {
  stopSelectionBarClearanceObserver()
  if (typeof window === 'undefined' || !selectionBarRef.value) return
  measureSelectionBarClearance()
  selectionBarResizeObserver = new ResizeObserver(() => measureSelectionBarClearance())
  selectionBarResizeObserver.observe(selectionBarRef.value)
}

function scrollOwnerCalSlotIntoTapZone(slotId: string) {
  if (typeof window === 'undefined') return
  const el = document.querySelector(`[data-owner-cal-slot="${slotId}"]`) as HTMLElement | null
  if (!el) return
  const root = document.documentElement
  const styles = getComputedStyle(root)
  const tab = Number.parseFloat(styles.getPropertyValue('--sz-tab-bar-height') || '0') || 56
  const safe = Number.parseFloat(styles.getPropertyValue('--sz-safe-bottom') || '0') || 0
  const safeBottom = window.innerHeight - tab - safe - 12
  const rect = el.getBoundingClientRect()
  if (rect.bottom > safeBottom || rect.top < 72) {
    el.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }
}

watch(
  () => [selectedSlotIds.value.length, showMenu.value, calendarView.value] as const,
  async () => {
    await nextTick()
    await nextTick()
    if (selectedSlotIds.value.length && !showMenu.value && calendarView.value === 'today') {
      startSelectionBarClearanceObserver()
    }
    else {
      stopSelectionBarClearanceObserver()
      selectionBarClearancePx.value = 0
    }
    if (!selectedSlotIds.value.length) selectionBarDetailsOpen.value = false
  },
)

watch(selectedSlotIds, (ids, prev) => {
  if (ids.length > (prev?.length || 0) && ids.length > 2) selectionBarDetailsOpen.value = true
})

onBeforeUnmount(() => {
  stopSelectionBarClearanceObserver()
})

function clearSelection() {
  selectedSlotIds.value = []
  bookedSiblingIds.value = []
  blockedSiblingIds.value = []
  selectionCourtId.value = null
  selectedSlot.value = null
  actionError.value = ''
  selectionBarDetailsOpen.value = false
}

function returnToGridMultiSelect() {
  showMenu.value = false
  multiSelectMode.value = true
  actionError.value = ''
}

function exitBookedSelectMode() {
  bookedSelectMode.value = false
  multiSelectMode.value = false
  clearSelection()
}

function clearFreeMultiSelection() {
  clearSelection()
  // Stay in free-slot multi-select so the next grid tap adds instead of opening a lone sheet.
  multiSelectMode.value = true
}

function toggleBookedSelectMode() {
  if (bookedSelectMode.value) {
    exitBookedSelectMode()
    return
  }
  showMenu.value = false
  multiSelectMode.value = false
  clearSelection()
  blockedSiblingIds.value = []
  bookedSelectMode.value = true
  actionError.value = ''
}

function toggleBookedGridSlot(slot: OwnerCalendarSlot) {
  if (!isMultiSelectBookedSlot(slot)) return
  bookedSiblingIds.value = []
  blockedSiblingIds.value = []
  selectedSlotIds.value = toggleId(selectedSlotIds.value, slot.id)
}

function toggleBlockedGridSlot(slot: OwnerCalendarSlot) {
  if (!isMultiSelectBlockedSlot(slot)) return
  bookedSiblingIds.value = []
  blockedSiblingIds.value = []
  selectedSlotIds.value = toggleId(selectedSlotIds.value, slot.id)
}

function toggleSelectModeGridSlot(slot: OwnerCalendarSlot) {
  if (isMultiSelectBookedSlot(slot)) toggleBookedGridSlot(slot)
  else if (isMultiSelectBlockedSlot(slot)) toggleBlockedGridSlot(slot)
}

function isSlotSelected(slot: OwnerCalendarSlot) {
  return selectedSlotIds.value.includes(slot.id)
}

function toggleFreeSlot(slot: OwnerCalendarSlot) {
  if (slot.displayStatus !== 'FREE') return
  if (isSlotSelected(slot)) {
    selectedSlotIds.value = selectedSlotIds.value.filter((id) => id !== slot.id)
    if (!selectedSlotIds.value.length) selectionCourtId.value = null
    return
  }
  selectionCourtId.value = slot.courtId
  selectedSlotIds.value = [...selectedSlotIds.value, slot.id]
  nextTick(() => {
    measureSelectionBarClearance()
    scrollOwnerCalSlotIntoTapZone(slot.id)
  })
}

function toggleBookedSlot(slot: OwnerCalendarSlot) {
  if (!isCancellableBookedSlot(slot)) return
  selectedSlotIds.value = toggleBookedSlotSelection(
    selectedSlotIds.value,
    slot.id,
    bookedSiblingSlots.value.map((item) => item.id),
  )
}

function toggleBlockedSlot(slot: OwnerCalendarSlot) {
  if (!isMultiSelectBlockedSlot(slot)) return
  selectedSlotIds.value = toggleBookedSlotSelection(
    selectedSlotIds.value,
    slot.id,
    blockedSiblingSlots.value.map((item) => item.id),
  )
}

function openBookedSlot(fullSlot: OwnerCalendarSlot) {
  const courtOrder = courts.value.map((court) => court.id)
  const siblings = siblingBookedSlots(data.value?.slots || [], fullSlot, courtOrder)
  if (!siblings.length) {
    clearSelection()
    openSlot(fullSlot)
    return
  }
  bookedSiblingIds.value = siblings.map((item) => item.id)
  blockedSiblingIds.value = []
  selectedSlotIds.value = [fullSlot.id]
  selectionCourtId.value = null
  openSlot(fullSlot, { keepSelection: true })
}

function openBlockedSlot(fullSlot: OwnerCalendarSlot) {
  const courtOrder = courts.value.map((court) => court.id)
  const siblings = siblingBlockedSlots(data.value?.slots || [], fullSlot, courtOrder)
  blockedSiblingIds.value = siblings.map((item) => item.id)
  bookedSiblingIds.value = []
  selectedSlotIds.value = [fullSlot.id]
  selectionCourtId.value = null
  openSlot(fullSlot, { keepSelection: true })
}

function handleSlotClick(slot: OwnerCalendarSlot | null | undefined) {
  if (!slot) return
  if (longPressFired) {
    longPressFired = false
    return
  }
  const fullSlot = (data.value?.slots?.find((s) => s.id === slot.id) || slot) as OwnerCalendarSlot
  if (isManuallyBlocked(fullSlot)) {
    openSlot(fullSlot)
    return
  }
  if (isExternalOnlyOccupied(fullSlot) || isExternalUncertain(fullSlot)) {
    // Multi-select (after long-press) toggles like free; otherwise open override sheet.
    if (multiSelectMode.value || isSlotSelected(fullSlot)) {
      bookedSiblingIds.value = []
      toggleFreeSlot(fullSlot)
      return
    }
    openSlot(fullSlot)
    return
  }
  if (isSelectModeGridSlot(fullSlot)) {
    if (bookedSelectMode.value) {
      toggleSelectModeGridSlot(fullSlot)
      return
    }
    if (isMultiSelectBookedSlot(fullSlot)) {
      openBookedSlot(fullSlot)
      return
    }
    openSlot(fullSlot)
    return
  }
  if (fullSlot.displayStatus === 'BLOCKED' && isMultiSelectBlockedSlot(fullSlot)) {
    if (bookedSelectMode.value) {
      toggleBlockedGridSlot(fullSlot)
      return
    }
    openBlockedSlot(fullSlot)
    return
  }
  if (fullSlot.displayStatus !== 'FREE') {
    openBookedSlot(fullSlot)
    return
  }
  if (shouldExitBookedSelectForFreeSlot(bookedSelectMode.value, fullSlot.displayStatus)) {
    exitBookedSelectMode()
  }
  // Whole FREE cell toggles multi-select; reserve/block open via the selection bar.
  bookedSiblingIds.value = []
  multiSelectMode.value = true
  toggleFreeSlot(fullSlot)
}

/** External overlay is advisory — Inbox can still take a walk-in / phone cancel. */
function openExternalReserve() {
  const slot = selectedSlotFull.value
  if (!slot || slot.displayStatus !== 'FREE') return
  bookedSiblingIds.value = []
  selectionCourtId.value = slot.courtId
  if (!selectedSlotIds.value.includes(slot.id)) {
    selectedSlotIds.value = [slot.id]
  }
  multiSelectMode.value = true
  activePanel.value = 'reserve'
  actionError.value = ''
}

function openSelectionReserve() {
  if (!selectedSlotsFull.value.length) return
  if (!canBatchReserve.value) {
    setSelectionReserveError()
    return
  }
  openSlot(selectedSlotsFull.value[0], { keepSelection: true })
  activePanel.value = 'reserve'
}

function openSelectionBlock() {
  if (selectionBarBookedBlock.value) {
    if (!selectedSlotsFull.value.length) return
    openSlot(selectedSlotsFull.value[0], { keepSelection: true })
    activePanel.value = 'block'
    seedBlockSeasonForm()
    return
  }
  if (!canBatchBlock.value || !selectedSlotsFull.value.length) return
  openSlot(selectedSlotsFull.value[0], { keepSelection: true })
  activePanel.value = 'block'
  seedBlockSeasonForm()
}

function openSelectionUnblock() {
  if (!selectionBarBlockedUnblock.value || !selectedSlotsFull.value.length) return
  blockedSiblingIds.value = selectedSlotsFull.value.map((slot) => slot.id)
  bookedSiblingIds.value = []
  selectedSlot.value = selectedSlotsFull.value[0]!
  showMenu.value = true
  resetPanels()
  activePanel.value = 'detail'
  void loadBlockSeriesSummary()
  openUnblockForm()
}

function openSlot(slot: OwnerCalendarSlot | null | undefined, opts?: { keepSelection?: boolean }) {
  if (!slot) return
  const fullSlot = (data.value?.slots?.find((s) => s.id === slot.id) || slot) as OwnerCalendarSlot
  if (!opts?.keepSelection) clearSelection()
  selectedSlot.value = fullSlot
  showMenu.value = true
  resetPanels()
  activePanel.value = defaultPanelForSlot(fullSlot)
  cancelReason.value = 'CUSTOMER_REQUEST'
  actionError.value = ''
  flashMessage.value = ''
  sessionType.value = activeBooking(fullSlot)?.coachId && !pilotNoCoach.value ? 'coach' : 'free'
  const isFree = fullSlot.displayStatus === 'FREE' || !activeBooking(fullSlot)
  const booking = activeBooking(fullSlot)
  if (isFree) {
    form.guestName = ''
    form.guestFamily = ''
  }
  else {
    applyBookingGuestToForm(booking)
  }
  form.guestMobile = isFree ? '' : (booking?.guestMobile || '')
  form.coachId = pilotNoCoach.value ? '' : (booking?.coachId || '')
  clearGuestSearch()
  const existingMethod = booking?.payment?.method || booking?.paymentMethod || 'CASH'
  form.paymentMethod = isFree
    ? 'CASH'
    : (existingMethod === 'IPG' && !payAtClubMode.value ? 'IPG' : 'CASH')
  form.paymentStatus = isFree ? 'PAY_AT_CLUB' : (booking?.payment?.status || booking?.paymentStatus || 'PAY_AT_CLUB')
  form.comments = isExternalOnlyOccupied(fullSlot)
    ? externalOwnerNote(fullSlot)
    : isFree
      ? ''
      : bookingNote(booking?.comments)
  form.displayStatus = isFree ? 'RESERVED' : fullSlot.displayStatus
  const equipmentIds = isFree ? [] : (booking?.bookingEquipments?.map((item) => item.equipmentId) || [])
  form.equipmentIds = equipmentIds
  const quantities: Record<string, number> = {}
  if (!isFree) {
    for (const row of booking?.bookingEquipments || []) {
      quantities[row.equipmentId] = Math.max(1, row.quantity || 1)
    }
  }
  form.equipmentQuantities = quantities
  const defaultRange = defaultDayRange(fullSlot)
  const anchorDate = fullSlot.date || data.value?.date || today()
  const anchorDay = weekdayNameFromDate(anchorDate)
  // Keep the tapped/selected day as season start — do not wipe the date context.
  seasonForm.startDate = anchorDate
  seasonForm.finishDate = addDaysToIsoDate(anchorDate, SEASON_DEFAULT_SPAN_DAYS)
  seasonForm.days = [anchorDay]
  seasonForm.dayTimes = ensureDayTimesForDays({}, [anchorDay], defaultRange)
  seasonForm.comments = bookingNote(booking?.comments)
  packageForm.coachId = pilotNoCoach.value ? '' : (booking?.coachId || '')
  packageForm.startDate = anchorDate
  packageForm.finishDate = addDaysToIsoDate(anchorDate, SEASON_DEFAULT_SPAN_DAYS)
  packageForm.days = [anchorDay]
  packageForm.dayTimes = ensureDayTimesForDays({}, [anchorDay], defaultRange)
  packageForm.comments = bookingNote(booking?.comments)
  resetBlockWeeklyState()
  if (activePanel.value === 'block' && fullSlot.displayStatus !== 'BLOCKED') {
    seedBlockSeasonForm()
  }
}

const cancelExcludedIds = ref<string[]>([])

function toggleCancelSlot(id: string) {
  const set = new Set(cancelExcludedIds.value)
  if (set.has(id)) set.delete(id)
  else set.add(id)
  cancelExcludedIds.value = [...set]
}

function cancelCheckedSlots() {
  const excluded = new Set(cancelExcludedIds.value)
  return slotsForCancel().filter((slot) => !excluded.has(slot.id))
}

function applyBookingGuestToForm(booking: OwnerCalendarBooking | null | undefined) {
  if (!booking) return
  const guest = resolveSeasonGuestFields({
    guestName: booking.guestName,
    guestFamily: booking.guestFamily,
    userName: booking.user?.name,
    userNameFamily: booking.user?.nameFamily,
  })
  form.guestName = guest.guestName
  form.guestFamily = guest.guestFamily
  if (booking.guestMobile) form.guestMobile = booking.guestMobile
}

function openCancelForm() {
  cancelSeries.value = false
  cancelExcludedIds.value = []
  if (!slotsForCancel().length) return
  applyBookingGuestToForm(activeBooking(slotsForCancel()[0]))
  cancelReason.value = cancelReason.value || 'CUSTOMER_REQUEST'
  activePanel.value = 'cancel'
}

function openSeriesCancelForm() {
  if (!canCancelSeries.value || !selectedSlotFull.value) return
  cancelSeries.value = true
  applyBookingGuestToForm(activeBooking(selectedSlotFull.value))
  cancelReason.value = cancelReason.value || 'CUSTOMER_REQUEST'
  activePanel.value = 'cancel'
}

function slotsForUnblock() {
  if (showBlockedUnblockChecks.value || blockedSiblingSlots.value.length) {
    return checkedBlockedSlots(blockedSiblingSlots.value, selectedSlotIds.value)
  }
  const slot = selectedSlotFull.value
  if (slot && isMultiSelectBlockedSlot(slot)) return [slot]
  return []
}

function openUnblockForm() {
  unblockSeries.value = false
  unblockFuture.value = false
  if (!slotsForUnblock().length) return
  applyBookingGuestToForm(activeBooking(slotsForUnblock()[0]))
  activePanel.value = 'unblock'
}

function openSeriesUnblockForm() {
  if (!canUnblockBlockSeries.value || !selectedSlotFull.value) return
  unblockSeries.value = true
  unblockFuture.value = false
  applyBookingGuestToForm(activeBooking(selectedSlotFull.value))
  activePanel.value = 'unblock'
}

function openFutureUnblockForm() {
  if (!canUnblockBlockSeries.value || !selectedSlotFull.value) return
  unblockSeries.value = false
  unblockFuture.value = true
  applyBookingGuestToForm(activeBooking(selectedSlotFull.value))
  activePanel.value = 'unblock'
}

function openAdvancedBlockUnblock() {
  const slot = selectedSlotFull.value
  if (!slot || !isMultiSelectBlockedSlot(slot)) return
  resetBlockWeeklyState()
  blockWeeks.value = 1
  blockRepeatMode.value = 'weekly'
  seedBlockSeasonForm()
  activePanel.value = 'block'
  actionError.value = ''
}

/** Selection bar — open cancel for booked chips left after closing the detail sheet. */
function openSelectionCancel() {
  const targets = selectedSlotsFull.value.filter((slot) => isCancellableBookedSlot(slot))
  if (!targets.length) return
  bookedSiblingIds.value = targets.map((slot) => slot.id)
  selectedSlot.value = targets[0]!
  showMenu.value = true
  openCancelForm()
}

function onDeskPercentInput() {
  if (!deskDiscount.value) return
  deskDiscount.value = null
  deskDiscountInput.value = ''
}

function openPayConfirm() {
  syncGuestFieldsFromDom()
  if (!canSubmitReserve()) return
  pendingRecurringPay.value = null
  deskDiscountInput.value = ''
  deskDiscountError.value = ''
  deskDiscount.value = null
  deskPercentInput.value = ''
  deskPayMode.value = 'cash'
  activePanel.value = 'payConfirm'
}

function openRecurringPayConfirm(kind: 'season' | 'package') {
  pendingRecurringPay.value = kind
  deskDiscountInput.value = ''
  deskDiscountError.value = ''
  deskDiscount.value = null
  deskPercentInput.value = ''
  deskPayMode.value = 'cash'
  activePanel.value = 'payConfirm'
}

function backFromPayConfirm() {
  const kind = pendingRecurringPay.value
  pendingRecurringPay.value = null
  if (kind === 'season') {
    activePanel.value = 'season'
    return
  }
  if (kind === 'package') {
    activePanel.value = 'package'
    return
  }
  activePanel.value = 'reserve'
}

function payConfirmPrecheck(): string | null {
  if (saving.value || confirming.value) return null
  if (!slotsForReserve().length) return t('owner.deskPaymentNoSlots')
  if (!guestFieldsValid()) return guestFieldsErrorMessage() || t('owner.guestRequired')
  return null
}

async function confirmDeskPay(mode: 'cash' | 'unpaid' | 'complimentary') {
  const precheck = payConfirmPrecheck()
  if (precheck) {
    actionError.value = precheck
    return
  }
  if (saving.value || confirming.value) return
  deskPayMode.value = mode
  deskPaymentApplyPaused.value = true
  actionError.value = ''
  try {
    if (mode === 'cash' || mode === 'complimentary') {
      form.paymentMethod = 'CASH'
      form.paymentStatus = 'PAID'
    } else {
      // Recurring unpaid: always desk cash unpaid — no series pay link.
      form.paymentMethod = (payAtClubMode.value || pendingRecurringPay.value) ? 'CASH' : 'IPG'
      form.paymentStatus = 'PAY_AT_CLUB'
    }
  } finally {
    deskPaymentApplyPaused.value = false
  }
  const preview = applyDeskPaymentForm({ submit: true })
  if (!preview) return
  const recurring = pendingRecurringPay.value
  if (recurring === 'season') {
    await doSeasonReserve({ fromPayConfirm: true })
    return
  }
  if (recurring === 'package') {
    await doPackageReserve({ fromPayConfirm: true })
    return
  }
  await doReserve({ skipDeskPaymentPrecheck: true })
}

const payLinkWhatsappHref = computed(() => {
  const link = lastPayLink.value
  if (!link) return ''
  const name = String(link.guestName || '').trim() || 'دوست'
  return whatsappHrefForIranMobile(link.mobile, t('owner.payLinkWhatsappText', { url: link.url, name }))
})

async function copyPayLink() {
  const url = lastPayLink.value?.url
  if (!url || !import.meta.client) return
  try {
    await navigator.clipboard.writeText(url)
    payLinkCopied.value = true
  } catch {
    payLinkCopied.value = false
  }
}

async function sendPayLinkSms() {
  const link = lastPayLink.value
  if (!link || payLinkSmsPending.value) return
  payLinkSmsPending.value = true
  payLinkSmsStatus.value = 'idle'
  payLinkSmsError.value = ''
  try {
    await $fetch('/api/owner/pay-link-sms', {
      method: 'POST',
      body: { phone: link.mobile, payPin: link.pin },
    })
    payLinkSmsStatus.value = 'sent'
  } catch (err) {
    payLinkSmsStatus.value = 'failed'
    payLinkSmsError.value = fetchErrorMessage(err) || t('owner.payLinkSmsFailed')
  } finally {
    payLinkSmsPending.value = false
  }
}

function openCommentsForm() {
  actionError.value = ''
  activePanel.value = 'comments'
}

async function doSaveNote() {
  // Walk-in reserve sheet: note is draft on the form until ثبت رزرو (do not PENDING the FREE slot).
  if (reserveFlowReturn.value && isNewReservation()) {
    reserveFlowReturn.value = false
    activePanel.value = 'reserve'
    actionError.value = ''
    return
  }
  const slot = selectedSlotFull.value
  if (!slot || saving.value) return
  const comments = form.comments.trim()
  if (!comments && !activeBooking(slot)) {
    actionError.value = t('owner.noteRequired')
    return
  }
  saving.value = true
  actionError.value = ''
  try {
    await $fetch('/api/owner/slot-note', {
      method: 'POST',
      body: {
        slotId: slot.id,
        comments,
      },
    })
    await finishSlotAction()
  } catch {
    actionError.value = t('common.error')
  } finally {
    saving.value = false
  }
}

async function doDeleteNote(save: () => Promise<void>) {
  if (saving.value || !window.confirm(t('owner.deleteNoteConfirm'))) return
  form.comments = ''
  await save()
}

async function doCreateManualOverride(type: 'RELEASE') {
  const slot = selectedSlotFull.value
  if (!slot || saving.value) return
  saving.value = true
  actionError.value = ''
  try {
    await $fetch('/api/owner/availability-override', {
      method: 'POST',
      body: {
        courtId: slot.courtId,
        date: slot.date || date.value,
        startTime: slot.startTime,
        endTime: slot.endTime,
        type,
      },
    })
    await finishSlotAction()
  } catch {
    actionError.value = t('common.error')
  } finally {
    saving.value = false
  }
}

async function doRemoveManualOverride() {
  const slot = selectedSlotFull.value
  const overrideId = manualOverrideIdFor(slot)
  if (!slot || !overrideId || saving.value) return
  saving.value = true
  actionError.value = ''
  try {
    await $fetch(`/api/owner/availability-override/${overrideId}`, { method: 'DELETE' })
    await finishSlotAction()
  } catch {
    actionError.value = t('common.error')
  } finally {
    saving.value = false
  }
}

async function doSaveExternalNote() {
  const slot = selectedSlotFull.value
  if (!slot || saving.value) return
  const note = form.comments.trim()
  const existing = externalOwnerNote(slot)
  if (!note && !existing) {
    actionError.value = t('owner.noteRequired')
    return
  }
  saving.value = true
  actionError.value = ''
  try {
    await $fetch('/api/owner/external-note', {
      method: 'POST',
      body: {
        courtId: slot.courtId,
        date: slot.date || date.value,
        startTime: slot.startTime,
        endTime: slot.endTime,
        note,
      },
    })
    await finishSlotAction()
  } catch {
    actionError.value = t('common.error')
  } finally {
    saving.value = false
  }
}

function clearRecurringPreview() {
  seasonPreview.value = null
  packagePreview.value = null
}

function clearBlockWeeklyPreview() {
  blockPreview.value = null
  blockSeasonPreview.value = null
  unblockPreview.value = null
  unblockSeasonPreview.value = null
  blockAcceptSkips.value = false
}

function resetBlockWeeklyState() {
  blockWeeks.value = 1
  blockRepeatMode.value = 'weekly'
  blockSeasonForm.startDate = ''
  blockSeasonForm.finishDate = ''
  blockSeasonForm.days = []
  blockSeasonForm.dayTimes = {}
  blockSeasonForm.courtIds = []
  clearBlockWeeklyPreview()
}

function seedBlockSeasonForm() {
  const anchor = blockAnchorSlot.value
  if (!anchor) return
  const anchorDate = anchor.date || data.value?.date || date.value || today()
  blockSeasonForm.startDate = anchorDate
  blockSeasonForm.finishDate = addDaysToIsoDate(anchorDate, SEASON_DEFAULT_SPAN_DAYS)
  const narrowed = computeNarrowedSelectionToAnchorCourt({ multiCourt: true })
  if (narrowed) {
    blockSeasonForm.courtIds = [...narrowed.courtIds]
    blockSeasonForm.days = [...narrowed.days]
    blockSeasonForm.dayTimes = { ...narrowed.dayTimes }
  } else {
    blockSeasonForm.courtIds = [anchor.courtId]
    const day = weekdayNameFromDate(anchorDate)
    blockSeasonForm.days = [day]
    blockSeasonForm.dayTimes = ensureDayTimesForDays({}, [day], defaultDayRange(anchor))
  }
}

function setBlockRepeatMode(mode: 'weekly' | 'season') {
  if (blockRepeatMode.value === mode) return
  blockRepeatMode.value = mode
  if (mode === 'season') seedBlockSeasonForm()
  clearBlockWeeklyPreview()
  actionError.value = ''
}

const blockAnchorSlot = computed(() => {
  return selectedSlotFull.value || selectedSlotsFull.value[0] || selectedSlot.value || null
})

const blockAnchorSlotIds = computed(() =>
  uniqueOrdered(slotsForBlock().map((slot) => slot.id).filter(Boolean)),
)

const blockSheetMode = computed((): 'block' | 'unblock' => {
  const targets = slotsForBlock()
  if (targets.length && targets.every((slot) => slot.displayStatus === 'BLOCKED')) return 'unblock'
  return 'block'
})

const blockWeeklyEnabled = computed(() => blockAnchorSlotIds.value.length > 0)

/** Week stepper on block sheet: always for unblock; weekly mode only when blocking. */
const blockWeeklyStepperVisible = computed(() =>
  blockWeeklyEnabled.value
  && (blockSheetMode.value === 'unblock' || blockRepeatMode.value === 'weekly'),
)

const blockWeeklyBlockMultiActive = computed(() =>
  blockSheetMode.value === 'block'
  && blockWeeklyEnabled.value
  && blockRepeatMode.value === 'weekly'
  && clampWeeklyWeeks(blockWeeks.value) > 1,
)

/** Unblock N weeks must not depend on فصلی/هفتگی toggle (hidden in unblock mode since b8b12cbc). */
const blockWeeklyUnblockMultiActive = computed(() =>
  blockSheetMode.value === 'unblock'
  && blockWeeklyEnabled.value
  && clampWeeklyWeeks(blockWeeks.value) > 1,
)

const blockWeeklyMultiActive = computed(() =>
  blockWeeklyBlockMultiActive.value || blockWeeklyUnblockMultiActive.value,
)

const blockSeasonActive = computed(() =>
  blockWeeklyEnabled.value && blockRepeatMode.value === 'season',
)

const blockSeasonBlockActive = computed(() =>
  blockSeasonActive.value && blockSheetMode.value === 'block',
)

const blockSeasonUnblockActive = computed(() =>
  blockSeasonActive.value && blockSheetMode.value === 'unblock',
)

const blockSeasonDateRangeInvalid = computed(() =>
  Boolean(
    blockSeasonForm.startDate
    && blockSeasonForm.finishDate
    && blockSeasonForm.finishDate < blockSeasonForm.startDate,
  ),
)

const blockSeasonScheduleValid = computed(() =>
  blockSeasonForm.courtIds.length > 0
  && blockSeasonForm.days.length > 0
  && hasValidDayTimes(blockSeasonForm.dayTimes, blockSeasonForm.days),
)

function setBlockWeeks(next: number) {
  const weeks = clampWeeklyWeeks(next)
  if (weeks === blockWeeks.value) return
  blockWeeks.value = weeks
  clearBlockWeeklyPreview()
  actionError.value = ''
}

function ensureSeasonDateDefaults(anchorDate: string) {
  if (!seasonForm.startDate) seasonForm.startDate = anchorDate
  if (!seasonForm.finishDate) {
    seasonForm.finishDate = addDaysToIsoDate(seasonForm.startDate || anchorDate, SEASON_DEFAULT_SPAN_DAYS)
  }
}

function ensurePackageDateDefaults(anchorDate: string) {
  if (!packageForm.startDate) packageForm.startDate = anchorDate
  if (!packageForm.finishDate) {
    packageForm.finishDate = addDaysToIsoDate(packageForm.startDate || anchorDate, SEASON_DEFAULT_SPAN_DAYS)
  }
}

/** Prefer walk-in sheet values when entering the season panel (including clears). */
function syncSeasonFormFromWalkIn() {
  seasonForm.comments = form.comments.trim()
}

type NarrowedSelection = {
  days: string[]
  dayTimes: Record<string, DayTimeRange>
  hints: string[]
  hasGap: boolean
  slotIds: string[]
  courtIds: string[]
  /** Package still anchors to one court/slot. */
  courtId: string
  anchor: OwnerCalendarSlot
}

/**
 * Build weekday/time ranges from the free-slot basket.
 * Season keeps every selected court; package still narrows to the anchor court.
 */
function computeNarrowedSelectionToAnchorCourt(opts?: { multiCourt?: boolean }): NarrowedSelection | null {
  const anchor = selectedSlotsFull.value[0] || selectedSlotFull.value || selectedSlot.value
  if (!anchor) return null
  const anchorDate = anchor.date || data.value?.date || date.value || today()
  const freeSelected = selectedSlotsFull.value.filter((s) => s.displayStatus === 'FREE')
  const multiCourt = Boolean(opts?.multiCourt)
  const courtId = anchor.courtId
  const pool = (multiCourt
    ? (freeSelected.length ? freeSelected : [anchor])
    : (freeSelected.filter((s) => s.courtId === courtId).length
      ? freeSelected.filter((s) => s.courtId === courtId)
      : [anchor])) as OwnerCalendarSlot[]
  const hadOtherCourts = !multiCourt && freeSelected.some((s) => s.courtId !== courtId)

  const byDay: Record<string, OwnerCalendarSlot[]> = {}
  for (const s of pool) {
    const day = weekdayNameFromDate(s.date || anchorDate)
    if (!byDay[day]) byDay[day] = []
    byDay[day]!.push(s)
  }
  const days = uniqueOrdered(Object.keys(byDay))
  const ranges: Record<string, DayTimeRange> = {}
  let hasGap = false
  for (const day of days) {
    const daySlots = byDay[day] || []
    const starts = daySlots.map((s) => s.startTime.slice(0, 5)).sort()
    const ends = daySlots.map((s) => s.endTime.slice(0, 5)).sort()
    const start = starts[0] || '12:00'
    const end = ends[ends.length - 1] || '13:00'
    ranges[day] = { start, end }
    const covered = new Set(
      daySlots.flatMap((s) => timesInRange(s.startTime.slice(0, 5), s.endTime.slice(0, 5))),
    )
    if (timesInRange(start, end).some((t) => !covered.has(t))) hasGap = true
  }

  const courtIds = uniqueOrdered(pool.map((s) => s.courtId).filter(Boolean))
  const hints: string[] = []
  if (hadOtherCourts) hints.push(t('owner.seasonPage.singleCourtHint'))
  if (hasGap) hints.push(t('owner.seasonPage.timeGapHint'))

  return {
    days,
    dayTimes: days.length
      ? ensureDayTimesForDays(ranges, days, defaultDayRange(anchor))
      : {},
    hints,
    hasGap,
    slotIds: uniqueOrdered(pool.map((s) => s.id)),
    courtIds: courtIds.length ? courtIds : [courtId],
    courtId: courtIds[0] || courtId,
    anchor: pool[0] || anchor,
  }
}

function applyNarrowedSelection(kind: 'season' | 'package', narrowed: NarrowedSelection) {
  selectedSlotIds.value = narrowed.slotIds
  selectedSlot.value = narrowed.anchor
  selectionCourtId.value = narrowed.courtId
  multiSelectMode.value = narrowed.slotIds.length > 1

  if (kind === 'season') {
    if (narrowed.days.length) {
      seasonForm.days = narrowed.days
      seasonForm.dayTimes = narrowed.dayTimes
    }
    seasonForm.courtIds = [...narrowed.courtIds]
    seasonSelectionHint.value = narrowed.hasGap ? t('owner.seasonPage.timeGapHint') : ''
    seasonSelectionHasGap.value = narrowed.hasGap
    seasonAcceptGap.value = false
  } else {
    if (narrowed.days.length) {
      packageForm.days = narrowed.days
      packageForm.dayTimes = narrowed.dayTimes
    }
    packageSelectionHint.value = narrowed.hints.join(' ')
    packageSelectionHasGap.value = narrowed.hasGap
    packageAcceptGap.value = false
  }
}

function buildSeasonReserveQuery(opts?: { fromWalkIn?: boolean; toolbarEntry?: boolean }) {
  const slot = selectedSlotsFull.value[0] || selectedSlotFull.value || selectedSlot.value
  const anchorDate = opts?.toolbarEntry
    ? (date.value || today())
    : (slot?.date || data.value?.date || date.value || today())
  const guest = guestNamePayload()
  const full = [guest.guestName, guest.guestFamily].filter(Boolean).join(' ').trim()
  const includeGuest = opts?.fromWalkIn || Boolean(full)
  return buildOwnerSeasonReserveQuery({
    anchorDate,
    selected: selectedSlotsFull.value,
    anchor: slot || null,
    toolbarEntry: opts?.toolbarEntry,
    guestName: includeGuest ? full : undefined,
    guestMobile: includeGuest ? form.guestMobile.trim() : undefined,
    comments: includeGuest ? form.comments.trim() : undefined,
  })
}

function openSeasonForm(opts?: { fromWalkIn?: boolean }) {
  if (!canShowSeasonReserve()) {
    actionError.value = t('owner.seasonPage.disabled')
    return
  }
  showMenu.value = false
  activePanel.value = null
  void navigateTo({ path: localePath('/owner/reserve/season'), query: buildSeasonReserveQuery(opts) })
}

/** Open season page — optional grid cell prefills court/time. */
function openSeasonFormStandalone() {
  if (!canShowSeasonReserve()) return
  actionError.value = ''
  showMenu.value = false
  activePanel.value = null
  void navigateTo({ path: localePath('/owner/reserve/season'), query: buildSeasonReserveQuery({ toolbarEntry: true }) })
}

function seedSeasonCourtsDefault() {
  if (seasonForm.courtIds.length) return
  const active = activeCourtId.value
  if (active && courts.value.some((court) => court.id === active)) {
    seasonForm.courtIds = [active]
    return
  }
  const first = courts.value[0]
  seasonForm.courtIds = first ? [first.id] : []
}

function toggleSeasonCourt(courtId: string) {
  seasonForm.courtIds = toggleId(seasonForm.courtIds, courtId)
  clearRecurringPreview()
}

function courtNameById(courtId?: string) {
  if (!courtId) return ''
  const court = courts.value.find((item) => item.id === courtId)
  return court ? formatFaDigits(localizedField(court, 'nameFa', 'nameEn')) : ''
}

/** Secondary «رزرو فصلی» — same season sheet; guest validated on preview/confirm. */
function openSeasonReserveButton() {
  if (!pilotNoCoach.value && sessionType.value === 'coach') {
    if (!form.coachId.trim()) {
      actionError.value = t('owner.sessionTypeCoachRequired')
      return
    }
    if (!canShowPackageReserve()) {
      actionError.value = t('owner.seasonPage.disabled')
      return
    }
    reserveFlowReturn.value = true
    openPackageForm({ fromWalkIn: true })
    return
  }
  if (!canShowSeasonReserve()) {
    actionError.value = t('owner.seasonPage.disabled')
    return
  }
  reserveFlowReturn.value = true
  openSeasonForm({ fromWalkIn: true })
}

function openBlockFromReserve() {
  actionError.value = ''
  reserveFlowReturn.value = true
  activePanel.value = 'block'
  seedBlockSeasonForm()
}

function openNoteFromReserve() {
  actionError.value = ''
  reserveFlowReturn.value = true
  activePanel.value = 'comments'
}

function syncPackageFormFromWalkIn() {
  packageForm.comments = form.comments.trim()
  packageForm.coachId = pilotNoCoach.value ? '' : (form.coachId || '')
}

function openPackageForm(opts?: { fromWalkIn?: boolean }) {
  if (!canShowPackageReserve()) return
  if (!pilotNoCoach.value && sessionType.value === 'coach' && !form.coachId.trim()) {
    actionError.value = t('owner.sessionTypeCoachRequired')
    return
  }
  clearRecurringPreview()
  pendingRecurringPay.value = null
  const fromWalkIn = opts?.fromWalkIn !== false
  if (fromWalkIn) syncPackageFormFromWalkIn()
  const narrowed = computeNarrowedSelectionToAnchorCourt()
  if (narrowed) applyNarrowedSelection('package', narrowed)
  const slot = selectedSlotsFull.value[0] || selectedSlotFull.value || selectedSlot.value
  const anchorDate = slot?.date || data.value?.date || date.value || today()
  ensurePackageDateDefaults(anchorDate)
  const anchorDay = weekdayNameFromDate(anchorDate)
  if (!packageForm.days.length) {
    packageForm.days = [anchorDay]
    packageForm.dayTimes = ensureDayTimesForDays({}, [anchorDay], defaultDayRange(slot || { startTime: '12:00', endTime: '13:00' }))
  }
  if (!pilotNoCoach.value && form.coachId) packageForm.coachId = form.coachId
  reserveFlowReturn.value = true
  activePanel.value = 'package'
}

function openEquipmentForm() {
  activePanel.value = 'equipment'
}

function closeMenu() {
  showMenu.value = false
  if (!selectedSlotIds.value.length) {
    bookedSelectMode.value = false
  }
  resetPanels()
  clearRecurringPreview()
  resetBlockWeeklyState()
  reserveFlowReturn.value = false
  pendingRecurringPay.value = null
  seasonSelectionHint.value = ''
  packageSelectionHint.value = ''
  seasonSelectionHasGap.value = false
  packageSelectionHasGap.value = false
  seasonAcceptGap.value = false
  packageAcceptGap.value = false
  cancelReason.value = ''
  cancelSeries.value = false
  unblockSeries.value = false
  unblockFuture.value = false
  seriesPayPreview.value = null
  seriesSummary.value = null
  blockSeriesSummary.value = null
  seasonRangeEditing.value = false
  seasonRangeFinish.value = ''
  seasonRangePreview.value = null
  actionError.value = ''
  lastPayLink.value = null
  payLinkCopied.value = false
  payLinkSmsPending.value = false
  payLinkSmsStatus.value = 'idle'
  payLinkSmsError.value = ''
  // Keep booked multi-select so the selection bar can expose لغو (date-row FABs stay Block+Reserve).
  if (!multiSelectMode.value && !bookedSiblingIds.value.length) clearSelection()
}

/** After a successful slot action: drop selection so the bar cannot stick under the sheet. */
async function finishSlotAction() {
  deskPayMode.value = 'cash'
  deskDiscount.value = null
  deskPercentInput.value = ''
  multiSelectMode.value = false
  bookedSelectMode.value = false
  clearSelection()
  closeMenu()
  await refreshCalendar()
}

/** Partial batch reserve/block can leave mixed cells; refresh then drop leftover FREE chips. */
async function recoverAfterBatchError() {
  await refreshCalendar()
  selectedSlotIds.value = []
  bookedSiblingIds.value = []
  selectionCourtId.value = null
  multiSelectMode.value = false
  bookedSelectMode.value = false
}

function hasBookedDetailContext() {
  const slot = selectedSlot.value
  if (!slot) return false
  if (showBlockedDetailPanel.value) return true
  if (activeBooking(slot) || canCancelSlot()) return true
  return slot.displayStatus !== 'FREE' && slot.displayStatus !== 'BLOCKED'
}

function backToMenu() {
  if (
    reserveFlowReturn.value
    && (
      activePanel.value === 'block'
      || activePanel.value === 'comments'
      || activePanel.value === 'season'
      || activePanel.value === 'package'
    )
  ) {
    reserveFlowReturn.value = false
    activePanel.value = 'reserve'
    actionError.value = ''
    return
  }
  if (activePanel.value === 'cancel') cancelSeries.value = false
  if (activePanel.value === 'unblock') {
    unblockSeries.value = false
    unblockFuture.value = false
  }
  reserveFlowReturn.value = false
  if (hasBookedDetailContext()) {
    activePanel.value = 'detail'
  } else {
    closeMenu()
  }
  actionError.value = ''
}

const slotModalTitle = computed(() => {
  switch (activePanel.value) {
    case 'reserve':
      // Canva (11): in-sheet title only — avoid AppModal h2 + inner h3 duplicate.
      return ''
    case 'block':
      return t('owner.blockFormTitle')
    case 'detail':
      return showBlockedDetailPanel.value ? t('owner.slotBlockedLabel') : t('owner.currentBooking')
    case 'external': {
      const badge = externalSiteBadge(selectedSlotFull.value)
      return badge || t('owner.externalBookingTitle')
    }
    case 'cancel':
      return t('owner.cancel')
    case 'unblock':
      return t('owner.unblock')
    case 'comments':
      return t('owner.comments')
    case 'payConfirm':
      return t('owner.deskConfirmTitle')
    case 'payLinkSent':
      return t('owner.payLinkSentTitle')
    case 'season':
      return t('owner.seasonPage.title')
    case 'package':
      return t('owner.packagePage.title')
    case 'equipment':
      return t('owner.equipments')
    default:
      return t('owner.slotActions')
  }
})

function toggleDay(days: string[], day: string) {
  if (days.includes(day)) {
    return days.filter((item) => item !== day)
  }
  return [...days, day]
}

function toggleSeasonDay(day: string) {
  const nextDays = toggleDay(seasonForm.days, day)
  const fallback = Object.values(seasonForm.dayTimes)[0] || defaultDayRange(selectedSlotFull.value || { startTime: '12:00', endTime: '13:00' })
  seasonForm.days = nextDays
  seasonForm.dayTimes = ensureDayTimesForDays(seasonForm.dayTimes, nextDays, fallback)
  seasonPreview.value = null
}

function togglePackageDay(day: string) {
  const nextDays = toggleDay(packageForm.days, day)
  const fallback = Object.values(packageForm.dayTimes)[0] || defaultDayRange(selectedSlotFull.value || { startTime: '12:00', endTime: '13:00' })
  packageForm.days = nextDays
  packageForm.dayTimes = ensureDayTimesForDays(packageForm.dayTimes, nextDays, fallback)
  packagePreview.value = null
}

function reserveDisplayStatus() {
  if (!selectedSlot.value) return form.displayStatus || 'RESERVED'
  if (selectedSlot.value.displayStatus === 'FREE') return 'RESERVED'
  return form.displayStatus || selectedSlot.value.displayStatus
}

function isEditingBooking() {
  return Boolean(activeBooking(selectedSlot.value)) && !batchMode.value
}

const editableSlotStatuses = ['RESERVED', 'PUBLIC', 'TEAM', 'PENDING'] as const
/** Desk status picker — court MVP: no coach-ish TEAM/PUBLIC session types when pilotNoCoach. */
const deskSlotStatuses = computed(() => {
  if (pilotNoCoach.value) return ['RESERVED', 'PENDING'] as const
  return editableSlotStatuses
})

watch(
  () => [
    seasonForm.startDate,
    seasonForm.finishDate,
    JSON.stringify(seasonForm.days),
    JSON.stringify(seasonForm.dayTimes),
    JSON.stringify(seasonForm.courtIds),
    JSON.stringify(form.equipmentIds),
    JSON.stringify(form.equipmentQuantities),
  ] as const,
  () => {
    seasonPreview.value = null
  },
)

watch(
  () => [
    packageForm.startDate,
    packageForm.finishDate,
    JSON.stringify(packageForm.days),
    JSON.stringify(packageForm.dayTimes),
    JSON.stringify(form.equipmentIds),
    JSON.stringify(form.equipmentQuantities),
    packageForm.coachId,
  ] as const,
  () => {
    packagePreview.value = null
  },
)

watch(deskSlotStatuses, (allowed) => {
  if (!(allowed as readonly string[]).includes(form.displayStatus)) {
    form.displayStatus = 'RESERVED'
  }
})

function slotsForReserve() {
  if (selectedSlotsFull.value.length) return selectedSlotsFull.value
  if (selectedSlotFull.value) return [selectedSlotFull.value]
  return []
}

function slotsForCancel() {
  if (showBookedCancelChecks.value || bookedSiblingSlots.value.length) {
    return checkedBookedSlots(bookedSiblingSlots.value, selectedSlotIds.value)
  }
  const slot = selectedSlotFull.value
  if (
    slot
    && activeBooking(slot)
    && slot.displayStatus !== 'FREE'
    && slot.displayStatus !== 'BLOCKED'
    && slot.displayStatus !== 'CLOSED'
  ) {
    return [slot]
  }
  return []
}

function slotPaymentMethods(slot: OwnerCalendarSlot | null | undefined) {
  const booking = activeBooking(slot)
  if (!booking) return { method: null as string | null, bookingPaymentMethod: null as string | null }
  return {
    method: booking.payment?.method || null,
    bookingPaymentMethod: booking.paymentMethod || null,
  }
}

/** Matches server/utils/refunds.ts — unpaid / desk cash never credit the athlete wallet. */
function slotWouldCreditWallet(slot: OwnerCalendarSlot | null | undefined) {
  if (!isPaidPaymentStatus(slotPaymentStatus(slot))) return false
  const { method, bookingPaymentMethod } = slotPaymentMethods(slot)
  if (method === 'NOT_PAID' && bookingPaymentMethod !== 'CASH') return false
  return resolveRefundChannel(method, bookingPaymentMethod) === 'wallet_closed_loop'
}

function slotIsPaidDeskCash(slot: OwnerCalendarSlot | null | undefined) {
  if (!isPaidPaymentStatus(slotPaymentStatus(slot))) return false
  const { method, bookingPaymentMethod } = slotPaymentMethods(slot)
  return isDeskCashCancelRefund(method, bookingPaymentMethod)
}

const cancelMoneyNoteKey = computed(() => {
  if (cancelSeries.value) {
    const slot = selectedSlotFull.value
    if (slotIsPaidDeskCash(slot)) return 'owner.cancelSeriesAllCashNoWallet'
    if (slotWouldCreditWallet(slot)) return 'owner.cancelSeriesOnlineWallet'
    return 'owner.cancelSeriesMoneyNote'
  }
  if (slotsForCancel().some(slotWouldCreditWallet)) return 'owner.cancelAlwaysRefundsWallet'
  if (slotsForCancel().some(slotIsPaidDeskCash)) return 'owner.cancelPaidCashNoWallet'
  return 'owner.cancelUnpaidNoWallet'
})

function slotsForMarkPaid() {
  if (showBookedCancelChecks.value || bookedSiblingSlots.value.length) {
    return checkedUnpaidBookedSlots(bookedSiblingSlots.value, selectedSlotIds.value)
  }
  const slot = selectedSlotFull.value
  if (slot && canMarkPaidSlot(slot)) return [slot]
  return []
}

function slotsForMarkUnpaid() {
  if (showBookedCancelChecks.value || bookedSiblingSlots.value.length) {
    return checkedDeskReversiblePaidSlots(bookedSiblingSlots.value, selectedSlotIds.value)
  }
  const slot = selectedSlotFull.value
  if (slot && canMarkUnpaidSlot(slot)) return [slot]
  return []
}

function canMarkPaidSlot(slot: OwnerCalendarSlot | null | undefined) {
  if (!slot || slot.displayStatus === 'BLOCKED' || !activeBooking(slot)) return false
  return isUnpaidPaymentStatus(slotPaymentStatus(slot))
}

function canMarkUnpaidSlot(slot: OwnerCalendarSlot | null | undefined) {
  const booking = activeBooking(slot)
  if (!slot || !booking || slot.displayStatus === 'BLOCKED') return false
  if (!isPaidPaymentStatus(slotPaymentStatus(slot))) return false
  const method = booking.payment?.method || booking.paymentMethod
  return method !== 'IPG'
}

function slotsForBlock() {
  if (selectedSlotsFull.value.length) return selectedSlotsFull.value
  if (selectedSlotFull.value) return [selectedSlotFull.value]
  return []
}

async function cancelBookingsBeforeBlock(slots: OwnerCalendarSlot[]) {
  const targets = slots.filter((slot) => isMultiSelectBookedSlot(slot))
  if (!targets.length) return
  const range = bookingTimeRange(targets)
  for (let i = 0; i < targets.length; i++) {
    const slot = targets[i]!
    await $fetch('/api/owner/cancel', {
      method: 'POST',
      body: {
        slotId: slot.id,
        reason: 'owner-block-replace',
        skipNotify: i !== targets.length - 1,
        notifyStartTime: range.startTime,
        notifyEndTime: range.endTime,
      },
    })
  }
}

function guestNamePayload() {
  return normalizeGuestNamePair(form.guestName, form.guestFamily)
}

async function doReserve(opts?: { skipDeskPaymentPrecheck?: boolean }) {
  syncGuestFieldsFromDom()
  const targets = slotsForReserve()
  if (!targets.length) {
    actionError.value = t('owner.deskPaymentNoSlots')
    return
  }
  if (saving.value) return
  if (!canSubmitReserve()) {
    actionError.value = guestFieldsErrorMessage() || t('owner.guestRequired')
    return
  }
  const deskPayment = opts?.skipDeskPaymentPrecheck
    ? applyDeskPaymentForm()
    : applyDeskPaymentForm({ submit: true })
  if (!deskPayment) return
  saving.value = true
  actionError.value = ''
  try {
    const guest = guestNamePayload()
    const groups = new Map<string, typeof targets>()
    for (const slot of targets) {
      const key = `${slot.date || ''}|${slot.courtId}`
      const list = groups.get(key) || []
      list.push(slot)
      groups.set(key, list)
    }
    let payLink: { payUrl?: string; payPin?: string } = {}
    let payLinkSmsAutoSent = false
    let payLinkSmsAutoAttempted = false
    for (const group of groups.values()) {
      const range = bookingTimeRange(group)
      const deskNotifyBookingIds: string[] = []
      const paidMultiHourNotify = deskPayment.status === 'PAID'
      for (let i = 0; i < group.length; i++) {
        const slot = group[i]!
        const isLast = i === group.length - 1
        const result = await $fetch<{
          payUrl?: string
          payPin?: string
          bookingId?: string
          guestPayLinkSmsAutoSent?: boolean
          guestPayLinkSmsAttempted?: boolean
        }>('/api/owner/reserve', {
          method: 'POST',
          body: {
            slotId: slot.id,
            guestName: guest.guestName,
            guestFamily: guest.guestFamily,
            guestMobile: form.guestMobile,
            paymentMethod: deskPayment.method,
            paymentStatus: deskPayment.status,
            comments: form.comments,
            equipmentIds: form.equipmentIds,
            equipmentQuantities: equipmentQuantitiesPayload(),
            discountCode: activePanel.value === 'payConfirm' ? deskDiscount.value?.code : undefined,
            deskDiscountPercent: activePanel.value === 'payConfirm' && !deskDiscount.value
              ? (parseDeskPercent(deskPercentInput.value) || undefined)
              : undefined,
            complimentary: activePanel.value === 'payConfirm' && deskPayMode.value === 'complimentary',
            displayStatus: slot.displayStatus === 'FREE' ? 'RESERVED' : reserveDisplayStatus(),
            coachId: resolveReserveCoachId(),
            deskNotifyBookingIds: group.length > 1 && isLast && paidMultiHourNotify
              ? [...deskNotifyBookingIds]
              : undefined,
            skipNotify: paidMultiHourNotify ? !isLast : false,
            notifyStartTime: paidMultiHourNotify ? range.startTime : slot.startTime,
            notifyEndTime: paidMultiHourNotify ? range.endTime : slot.endTime,
          },
        })
        if (result.bookingId) {
          deskNotifyBookingIds.push(result.bookingId)
        }
        if (result.guestPayLinkSmsAttempted) {
          payLinkSmsAutoAttempted = true
        }
        if (result.guestPayLinkSmsAutoSent) {
          payLinkSmsAutoSent = true
        }
        if (result.payUrl && result.payPin) {
          payLink = { payUrl: result.payUrl, payPin: result.payPin }
        }
      }
    }
    if (deskPayMode.value === 'unpaid' && payLink.payUrl && payLink.payPin) {
      lastPayLink.value = {
        url: payLink.payUrl,
        pin: payLink.payPin,
        mobile: form.guestMobile,
        guestName: guest.guestName,
      }
      payLinkCopied.value = false
      payLinkSmsPending.value = false
      payLinkSmsStatus.value = payLinkSmsAutoSent
        ? 'sent'
        : (payLinkSmsAutoAttempted ? 'failed' : 'idle')
      payLinkSmsError.value = ''
      multiSelectMode.value = false
      clearSelection()
      await refreshCalendar()
      showMenu.value = true
      activePanel.value = 'payLinkSent'
    } else {
      await finishSlotAction()
    }
  } catch (err) {
    actionError.value = fetchErrorMessage(err, t('common.error'))
    await refreshCalendar()
  } finally {
    saving.value = false
  }
}

function pruneBookedCancelSelection() {
  const liveIds = new Set(bookedSiblingSlots.value.map((slot) => slot.id))
  selectedSlotIds.value = selectedSlotIds.value.filter((id) => liveIds.has(id))
  bookedSiblingIds.value = bookedSiblingIds.value.filter((id) => liveIds.has(id))
  const next = bookedSiblingSlots.value.find((slot) => selectedSlotIds.value.includes(slot.id))
    || bookedSiblingSlots.value[0]
  if (next) selectedSlot.value = next
}

async function doUnblockSeriesScope() {
  const slot = selectedSlotFull.value
  if (!slot || saving.value || !canUnblockBlockSeries.value) return
  saving.value = true
  actionError.value = ''
  try {
    const scope = unblockFuture.value ? 'future' : 'series'
    await $fetch('/api/owner/unblock', {
      method: 'POST',
      body: { slotId: slot.id, scope },
    })
    await finishSlotAction()
  } catch (err) {
    actionError.value = fetchErrorMessage(err, t('common.error'))
    await refreshCalendar()
  } finally {
    saving.value = false
  }
}

async function doUnblockScoped() {
  if (unblockSeries.value || unblockFuture.value) {
    await doUnblockSeriesScope()
    return
  }
  const targets = slotsForUnblock()
  if (!targets.length || saving.value) return
  saving.value = true
  actionError.value = ''
  try {
    const slotIds = targets.map((row) => row.id)
    await $fetch('/api/owner/unblock', {
      method: 'POST',
      body: slotIds.length > 1 ? { slotIds } : { slotId: slotIds[0] },
    })
    await finishSlotAction()
  } catch (err) {
    actionError.value = fetchErrorMessage(err, t('common.error'))
    await refreshCalendar()
  } finally {
    saving.value = false
  }
}

async function doCancelSeries() {
  const slot = selectedSlotFull.value
  if (!slot || !cancelReason.value || saving.value || !isRecurringReservedSlot(slot)) return
  saving.value = true
  actionError.value = ''
  const wasCash = slotIsPaidDeskCash(slot)
  try {
    await $fetch('/api/owner/cancel', {
      method: 'POST',
      body: {
        slotId: slot.id,
        scope: 'series',
        reason: cancelReason.value,
      },
    })
    await finishSlotAction()
    if (wasCash) flashMessage.value = t('owner.cancelCashDoneFlash')
  } catch (err) {
    actionError.value = fetchErrorMessage(err, t('common.error'))
    await refreshCalendar()
  } finally {
    saving.value = false
  }
}

async function doCancel() {
  if (cancelSeries.value) {
    await doCancelSeries()
    return
  }
  const targets = cancelCheckedSlots().filter((slot) => {
    if (slot.displayStatus === 'FREE' || slot.displayStatus === 'BLOCKED' || slot.displayStatus === 'CLOSED') return false
    return Boolean(activeBooking(slot))
  })
  if (!targets.length || !cancelReason.value || saving.value) return
  saving.value = true
  actionError.value = ''
  // Cash never returns to the athlete wallet — tell the owner after cancel (Behnaz, Nov 14).
  const anyCash = targets.some(slotIsPaidDeskCash)
  try {
    const range = bookingTimeRange(targets)
    for (let i = 0; i < targets.length; i++) {
      const slot = targets[i]!
      const isLast = i === targets.length - 1
      await $fetch('/api/owner/cancel', {
        method: 'POST',
        body: {
          slotId: slot.id,
          reason: cancelReason.value,
          skipNotify: !isLast,
          notifyStartTime: range.startTime,
          notifyEndTime: range.endTime,
        },
      })
    }
    await finishSlotAction()
    if (anyCash) flashMessage.value = t('owner.cancelCashDoneFlash')
  } catch (err) {
    actionError.value = fetchErrorMessage(err, t('common.error'))
    await refreshCalendar()
    pruneBookedCancelSelection()
  } finally {
    saving.value = false
  }
}

function deskCashPaymentBody(
  slot: OwnerCalendarSlot,
  paymentStatus: 'PAID' | 'PAY_AT_CLUB',
  opts?: { skipNotify?: boolean; notifyStartTime?: string; notifyEndTime?: string },
) {
  const booking = activeBooking(slot)
  const guest = normalizeGuestNamePair(
    booking?.guestName || form.guestName,
    booking?.guestFamily || form.guestFamily,
  )
  return {
    slotId: slot.id,
    guestName: guest.guestName,
    guestFamily: guest.guestFamily,
    guestMobile: booking?.guestMobile || form.guestMobile,
    paymentMethod: 'CASH' as const,
    paymentStatus,
    comments: bookingNote(booking?.comments) || form.comments,
    equipmentIds: (booking?.bookingEquipments || []).map((item) => item.equipmentId),
    equipmentQuantities: Object.fromEntries(
      (booking?.bookingEquipments || []).map((item) => [item.equipmentId, Math.max(1, item.quantity || 1)]),
    ),
    displayStatus: slot.displayStatus === 'FREE' ? 'RESERVED' : slot.displayStatus,
    coachId: booking?.coachId || null,
    skipNotify: opts?.skipNotify,
    notifyStartTime: opts?.notifyStartTime,
    notifyEndTime: opts?.notifyEndTime,
  }
}

/** Refresh calendar data but keep the session sheet open so paid/unpaid status is visible. */
async function refreshDeskPaymentSheet(paymentStatus: 'PAID' | 'PAY_AT_CLUB') {
  form.paymentMethod = 'CASH'
  form.paymentStatus = paymentStatus
  actionError.value = ''
  seriesPayPreview.value = null
  await refreshCalendar()
  const anchorId = selectedSlot.value?.id
  if (anchorId) {
    const refreshed = data.value?.slots?.find((slot) => slot.id === anchorId)
    if (refreshed) selectedSlot.value = refreshed
  }
  // Keep sibling checkboxes in sync with live bookings after payment flips.
  if (bookedSiblingIds.value.length) {
    const liveIds = new Set(bookedSiblingSlots.value.map((slot) => slot.id))
    bookedSiblingIds.value = bookedSiblingIds.value.filter((id) => liveIds.has(id))
    selectedSlotIds.value = selectedSlotIds.value.filter((id) => liveIds.has(id))
    if (!selectedSlotIds.value.length && bookedSiblingIds.value.length) {
      const anchor = selectedSlot.value?.id
      selectedSlotIds.value = anchor && bookedSiblingIds.value.includes(anchor)
        ? [anchor]
        : [bookedSiblingIds.value[0]!]
    }
  }
  showMenu.value = true
  activePanel.value = 'detail'
}

/** One-click cash collection for unpaid (including online-pending) desk ops. */
async function doMarkPaid() {
  if (saving.value) return
  const targets = slotsForMarkPaid()
  if (!targets.length || !canMarkPaid()) {
    actionError.value = t('owner.deskPaymentNoSlots')
    return
  }
  saving.value = true
  actionError.value = ''
  try {
    const range = bookingTimeRange(targets)
    const deskNotifyBookingIds = targets
      .map((s) => activeBooking(s)?.id)
      .filter((id): id is string => Boolean(id))
    for (let i = 0; i < targets.length; i++) {
      const slot = targets[i]!
      const isLast = i === targets.length - 1
      await $fetch('/api/owner/reserve', {
        method: 'POST',
        body: {
          ...deskCashPaymentBody(slot, 'PAID', {
            skipNotify: !isLast,
            notifyStartTime: range.startTime,
            notifyEndTime: range.endTime,
          }),
          deskNotifyBookingIds: deskNotifyBookingIds.length > 1 && isLast
            ? deskNotifyBookingIds
            : undefined,
        },
      })
    }
    await refreshDeskPaymentSheet('PAID')
  } catch (err) {
    actionError.value = fetchErrorMessage(err, t('common.error'))
    await refreshCalendar()
  } finally {
    saving.value = false
  }
}

async function loadBlockSeriesSummary() {
  const slot = selectedSlotFull.value
  if (!slot || !showBlockedDetailPanel.value) {
    blockSeriesSummary.value = null
    return
  }
  const slotId = slot.id
  blockSeriesSummaryPending.value = true
  try {
    const res = await $fetch<BlockSeriesSummary & { ok?: boolean }>('/api/owner/block-series', {
      query: { slotId },
    })
    if (selectedSlotFull.value?.id !== slotId) return
    blockSeriesSummary.value = {
      count: res.count || 0,
      startDate: res.startDate,
      finishDate: res.finishDate,
      guestName: res.guestName || '',
    }
  }
  catch {
    if (selectedSlotFull.value?.id === slotId) blockSeriesSummary.value = null
  }
  finally {
    blockSeriesSummaryPending.value = false
  }
}

function blockSeriesRangeLabel() {
  const summary = blockSeriesSummary.value
  if (!summary?.startDate || !summary.finishDate) return ''
  return t('owner.seasonRangeDates', {
    start: formatDate(summary.startDate),
    end: formatDate(summary.finishDate),
  })
}

async function loadSeriesSummary() {
  const slot = selectedSlotFull.value
  if (!slot || !isRecurringReservedSlot(slot)) {
    seriesSummary.value = null
    return
  }
  const slotId = slot.id
  seriesSummaryPending.value = true
  try {
    const res = await $fetch<SeriesSummary & { ok?: boolean }>('/api/owner/series', {
      query: { slotId },
    })
    if (selectedSlotFull.value?.id !== slotId) return
    seriesSummary.value = {
      kind: res.kind,
      id: res.id,
      count: res.count || 0,
      startDate: res.startDate,
      finishDate: res.finishDate,
      guestName: res.guestName || '',
      canEditRange: Boolean(res.canEditRange),
    }
    seasonRangeFinish.value = res.finishDate || ''
  }
  catch {
    if (selectedSlotFull.value?.id === slotId) seriesSummary.value = null
  }
  finally {
    seriesSummaryPending.value = false
  }
}

function seriesRangeLabel() {
  const summary = seriesSummary.value
  if (!summary?.startDate || !summary.finishDate) return ''
  return t('owner.seasonRangeDates', {
    start: formatDate(summary.startDate),
    end: formatDate(summary.finishDate),
  })
}

function openSeasonRangeEditor() {
  if (!canEditSeasonRange.value) return
  seasonRangeEditing.value = true
  seasonRangeFinish.value = seriesSummary.value?.finishDate || ''
  seasonRangePreview.value = null
  actionError.value = ''
}

function closeSeasonRangeEditor() {
  seasonRangeEditing.value = false
  seasonRangeFinish.value = seriesSummary.value?.finishDate || ''
  seasonRangePreview.value = null
}

async function previewOrApplySeasonRange() {
  const slot = selectedSlotFull.value
  if (!slot || !canEditSeasonRange.value || !seasonRangeDirty.value || saving.value) return
  // First tap dry-runs; second tap applies the last non-noop preview.
  const confirmApply = Boolean(seasonRangePreview.value && seasonRangePreview.value.action !== 'noop')
  saving.value = true
  actionError.value = ''
  try {
    const res = await $fetch<{
      ok: boolean
      action: 'extend' | 'shorten' | 'noop'
      createCount?: number
      skipCount?: number
      cancelCount?: number
      created?: number
      cancelled?: number
      skipped?: number
    }>('/api/owner/season-range', {
      method: 'POST',
      body: {
        slotId: slot.id,
        finishDate: seasonRangeFinish.value,
        dryRun: !confirmApply,
      },
    })

    if (!confirmApply) {
      seasonRangePreview.value = {
        action: res.action,
        createCount: res.createCount ?? res.created ?? 0,
        skipCount: res.skipCount ?? res.skipped ?? 0,
        cancelCount: res.cancelCount ?? res.cancelled ?? 0,
      }
      if (res.action === 'noop') {
        flashMessage.value = t('owner.seasonRangeUnchanged')
        closeSeasonRangeEditor()
      }
      return
    }

    if (res.action === 'extend') {
      flashMessage.value = t('owner.seasonRangeExtended', {
        count: formatNumber(res.created ?? 0),
      })
    }
    else if (res.action === 'shorten') {
      flashMessage.value = t('owner.seasonRangeShortened', {
        count: formatNumber(res.cancelled ?? 0),
      })
    }
    else {
      flashMessage.value = t('owner.seasonRangeUnchanged')
    }
    seasonRangePreview.value = null
    seasonRangeEditing.value = false
    await refreshCalendar()
    const refreshed = data.value?.slots?.find((row) => row.id === slot.id)
    if (refreshed) selectedSlot.value = refreshed
    showMenu.value = true
    activePanel.value = 'detail'
    await loadSeriesSummary()
  }
  catch (err) {
    actionError.value = fetchErrorMessage(err, t('common.error'))
    seasonRangePreview.value = null
  }
  finally {
    saving.value = false
  }
}

function seasonRangeApplyLabel() {
  const preview = seasonRangePreview.value
  if (!preview || preview.action === 'noop') return t('owner.seasonRangePreview')
  if (preview.action === 'extend') {
    return t('owner.seasonRangeConfirmExtend', {
      count: formatNumber(preview.createCount || 0),
    })
  }
  return t('owner.seasonRangeConfirmShorten', {
    count: formatNumber(preview.cancelCount || 0),
  })
}

watch(seasonRangeFinish, () => {
  seasonRangePreview.value = null
})

async function doSeriesPayment(paymentStatus: 'PAID' | 'PAY_AT_CLUB') {
  const slot = selectedSlotFull.value
  if (!slot || saving.value) return
  const confirmed = seriesPayPreview.value?.status === paymentStatus
  saving.value = true
  actionError.value = ''
  try {
    const res = await $fetch<{ count: number; amount: number }>('/api/owner/series-payment', {
      method: 'POST',
      body: { slotId: slot.id, paymentStatus, dryRun: !confirmed },
    })
    if (confirmed) {
      await refreshDeskPaymentSheet(paymentStatus)
    } else if (res.count) {
      seriesPayPreview.value = { status: paymentStatus, count: res.count, amount: res.amount }
    } else {
      actionError.value = t('owner.deskPaymentNoSlots')
    }
  } catch (err) {
    seriesPayPreview.value = null
    actionError.value = fetchErrorMessage(err, t('common.error'))
    await refreshCalendar()
  } finally {
    saving.value = false
  }
}

function seriesPayLabel(paymentStatus: 'PAID' | 'PAY_AT_CLUB') {
  const preview = seriesPayPreview.value
  if (preview?.status === paymentStatus) {
    return t(paymentStatus === 'PAID' ? 'owner.confirmSeriesPaid' : 'owner.confirmSeriesUnpaid', {
      count: formatNumber(preview.count),
      amount: formatCurrency(preview.amount),
    })
  }
  return t(paymentStatus === 'PAID' ? 'owner.markSeriesPaid' : 'owner.markSeriesUnpaid')
}

/** Reverse a mistaken cash mark (or wallet-paid mark) back to unpaid. */
async function doMarkUnpaid() {
  if (saving.value) return
  const targets = slotsForMarkUnpaid()
  if (!targets.length || !canMarkUnpaid()) {
    actionError.value = t('owner.deskPaymentNoSlots')
    return
  }
  saving.value = true
  actionError.value = ''
  try {
    const range = bookingTimeRange(targets)
    for (let i = 0; i < targets.length; i++) {
      const slot = targets[i]!
      const isLast = i === targets.length - 1
      await $fetch('/api/owner/reserve', {
        method: 'POST',
        body: deskCashPaymentBody(slot, 'PAY_AT_CLUB', {
          skipNotify: !isLast,
          notifyStartTime: range.startTime,
          notifyEndTime: range.endTime,
        }),
      })
    }
    await refreshDeskPaymentSheet('PAY_AT_CLUB')
  } catch (err) {
    actionError.value = fetchErrorMessage(err, t('common.error'))
    await refreshCalendar()
  } finally {
    saving.value = false
  }
}

function blockSeasonRequestBody() {
  return {
    startDate: blockSeasonForm.startDate,
    finishDate: blockSeasonForm.finishDate,
    days: blockSeasonForm.days,
    dayTimes: blockSeasonForm.dayTimes,
    courtIds: blockSeasonForm.courtIds,
  }
}

function toggleBlockSeasonDay(day: string) {
  const nextDays = toggleDay(blockSeasonForm.days, day)
  const fallback = Object.values(blockSeasonForm.dayTimes)[0]
    || defaultDayRange(blockAnchorSlot.value || { startTime: '12:00', endTime: '13:00' })
  blockSeasonForm.days = nextDays
  blockSeasonForm.dayTimes = ensureDayTimesForDays(blockSeasonForm.dayTimes, nextDays, fallback)
  clearBlockWeeklyPreview()
}

async function doBlock() {
  const targets = slotsForBlock()
  if (!targets.length || saving.value || blockSheetMode.value !== 'block') return

  const guest = guestNamePayload()

  if (blockRepeatMode.value === 'season') {
    if (!blockSeasonScheduleValid.value || blockSeasonDateRangeInvalid.value || !blockSeasonForm.finishDate) {
      actionError.value = !blockSeasonForm.finishDate
        ? t('owner.seasonPage.finishRequired')
        : t('owner.packagesPage.dateRangeInvalid')
      return
    }
    if (!blockSeasonPreview.value) {
      actionError.value = t('owner.blockSeason.previewRequired')
      return
    }
    if (blockSeasonPreview.value.willBlockCount === 0) {
      actionError.value = t('owner.blockWeekly.noBlockableSlots')
      return
    }
    if (blockSeasonPreview.value.skippedCount > 0 && !blockAcceptSkips.value) {
      actionError.value = t('owner.blockWeekly.conflictsNeedConfirm')
      return
    }
    saving.value = true
    actionError.value = ''
    try {
      await cancelBookingsBeforeBlock(targets)
      await $fetch('/api/owner/block-season', {
        method: 'POST',
        body: {
          ...blockSeasonRequestBody(),
          acceptSkips: blockAcceptSkips.value || blockSeasonPreview.value.skippedCount === 0,
          guestName: guest.guestName,
          guestFamily: guest.guestFamily,
          guestMobile: form.guestMobile,
          comments: form.comments,
        },
      })
      await finishSlotAction()
    } catch (err) {
      const payload = (err as { data?: { data?: BlockWeeklyPreview } })?.data?.data
      if (payload?.conflicts) {
        blockSeasonPreview.value = {
          willBlockCount: payload.willBlockCount ?? 0,
          skippedCount: payload.skippedCount ?? payload.conflicts.length,
          willBlock: payload.willBlock || [],
          conflicts: payload.conflicts,
          weeks: 0,
        }
        actionError.value = t('owner.blockWeekly.conflictsNeedConfirm')
      } else {
        actionError.value = t('common.error')
      }
      await recoverAfterBatchError()
    } finally {
      saving.value = false
    }
    return
  }

  const weeks = blockWeeklyEnabled.value ? clampWeeklyWeeks(blockWeeks.value) : 1
  const slotIds = blockAnchorSlotIds.value
  if (weeks > 1) {
    if (!blockPreview.value || blockPreview.value.weeks !== weeks) {
      actionError.value = t('owner.blockWeekly.previewRequired')
      return
    }
    if (blockPreview.value.willBlockCount === 0) {
      actionError.value = t('owner.blockWeekly.noBlockableSlots')
      return
    }
    if (blockPreview.value.skippedCount > 0 && !blockAcceptSkips.value) {
      actionError.value = t('owner.blockWeekly.conflictsNeedConfirm')
      return
    }
  }

  saving.value = true
  actionError.value = ''
  try {
    await cancelBookingsBeforeBlock(targets)
    await $fetch('/api/owner/block', {
      method: 'POST',
      body: weeks > 1
        ? {
            slotIds,
            weeks,
            acceptSkips: blockAcceptSkips.value || (blockPreview.value?.skippedCount ?? 0) === 0,
            guestName: guest.guestName,
            guestFamily: guest.guestFamily,
            guestMobile: form.guestMobile,
            comments: form.comments,
          }
        : {
            slotIds,
            guestName: guest.guestName,
            guestFamily: guest.guestFamily,
            guestMobile: form.guestMobile,
            comments: form.comments,
          },
    })
    await finishSlotAction()
  } catch (err) {
    const payload = (err as { data?: { data?: BlockWeeklyPreview; statusMessage?: string } })?.data?.data
    if (payload?.conflicts) {
      blockPreview.value = {
        willBlockCount: payload.willBlockCount ?? 0,
        skippedCount: payload.skippedCount ?? payload.conflicts.length,
        willBlock: (payload as BlockWeeklyPreview).willBlock || [],
        conflicts: payload.conflicts,
        weeks,
      }
      actionError.value = t('owner.blockWeekly.conflictsNeedConfirm')
    } else {
      actionError.value = t('common.error')
    }
    await recoverAfterBatchError()
  } finally {
    saving.value = false
  }
}

async function runBlockWeeklyPreview() {
  if (previewing.value) return

  if (blockRepeatMode.value === 'season') {
    if (!blockSeasonScheduleValid.value || blockSeasonDateRangeInvalid.value || !blockSeasonForm.finishDate) {
      actionError.value = !blockSeasonForm.finishDate
        ? t('owner.seasonPage.finishRequired')
        : t('owner.packagesPage.dateRangeInvalid')
      return
    }
    previewing.value = true
    actionError.value = ''
    try {
      if (blockSheetMode.value === 'unblock') {
        const preview = await $fetch<Omit<UnblockWeeklyPreview, 'weeks'>>('/api/owner/unblock-season-preview', {
          method: 'POST',
          body: blockSeasonRequestBody(),
        })
        unblockSeasonPreview.value = { ...preview, weeks: 0 }
        unblockPreview.value = null
        blockPreview.value = null
        blockSeasonPreview.value = null
        blockAcceptSkips.value = false
        if (preview.willUnblockCount === 0) {
          actionError.value = t('owner.blockWeekly.noUnblockableSlots')
        } else if (preview.skippedCount > 0) {
          actionError.value = t('owner.blockWeekly.unblockConflictsNeedConfirm')
        }
      } else {
        const preview = await $fetch<Omit<BlockWeeklyPreview, 'weeks'>>('/api/owner/block-season-preview', {
          method: 'POST',
          body: blockSeasonRequestBody(),
        })
        blockSeasonPreview.value = { ...preview, weeks: 0 }
        blockPreview.value = null
        unblockPreview.value = null
        unblockSeasonPreview.value = null
        blockAcceptSkips.value = false
        if (preview.willBlockCount === 0) {
          actionError.value = t('owner.blockWeekly.noBlockableSlots')
        } else if (preview.skippedCount > 0) {
          actionError.value = t('owner.blockWeekly.conflictsNeedConfirm')
        }
      }
    } catch {
      actionError.value = t('common.error')
      blockSeasonPreview.value = null
      unblockSeasonPreview.value = null
    } finally {
      previewing.value = false
    }
    return
  }

  const slotIds = blockAnchorSlotIds.value
  const weeks = clampWeeklyWeeks(blockWeeks.value)
  if (!slotIds.length || weeks <= 1 || previewing.value) return
  previewing.value = true
  actionError.value = ''
  try {
    if (blockSheetMode.value === 'unblock') {
      const preview = await $fetch<UnblockWeeklyPreview>('/api/owner/unblock-preview', {
        method: 'POST',
        body: { slotIds, weeks },
      })
      unblockPreview.value = preview
      unblockSeasonPreview.value = null
      blockPreview.value = null
      blockAcceptSkips.value = false
      if (preview.willUnblockCount === 0) {
        actionError.value = t('owner.blockWeekly.noUnblockableSlots')
      } else if (preview.skippedCount > 0) {
        actionError.value = t('owner.blockWeekly.unblockConflictsNeedConfirm')
      }
      return
    }
    const preview = await $fetch<BlockWeeklyPreview>('/api/owner/block-preview', {
      method: 'POST',
      body: { slotIds, weeks },
    })
    blockPreview.value = preview
    unblockPreview.value = null
    unblockSeasonPreview.value = null
    blockAcceptSkips.value = false
    if (preview.willBlockCount === 0) {
      actionError.value = t('owner.blockWeekly.noBlockableSlots')
    } else if (preview.skippedCount > 0) {
      actionError.value = t('owner.blockWeekly.conflictsNeedConfirm')
    }
  } catch {
    actionError.value = t('common.error')
    clearBlockWeeklyPreview()
  } finally {
    previewing.value = false
  }
}

async function doUnblock() {
  const targets = slotsForBlock()
  if (!targets.length || saving.value || blockSheetMode.value !== 'unblock') return

  if (blockSeasonUnblockActive.value) {
    if (!unblockSeasonPreview.value) {
      actionError.value = t('owner.unblockSeason.previewRequired')
      return
    }
    if (unblockSeasonPreview.value.willUnblockCount === 0) {
      actionError.value = t('owner.blockWeekly.noUnblockableSlots')
      return
    }
    if (unblockSeasonPreview.value.skippedCount > 0 && !blockAcceptSkips.value) {
      actionError.value = t('owner.blockWeekly.unblockConflictsNeedConfirm')
      return
    }
    saving.value = true
    actionError.value = ''
    try {
      await $fetch('/api/owner/unblock-season', {
        method: 'POST',
        body: {
          ...blockSeasonRequestBody(),
          acceptSkips: blockAcceptSkips.value || unblockSeasonPreview.value.skippedCount === 0,
        },
      })
      await finishSlotAction()
    } catch (err) {
      const payload = (err as { data?: { data?: UnblockWeeklyPreview; statusMessage?: string } })?.data?.data
      if (payload?.conflicts) {
        unblockSeasonPreview.value = {
          willUnblockCount: payload.willUnblockCount ?? 0,
          skippedCount: payload.skippedCount ?? payload.conflicts.length,
          willUnblock: (payload as UnblockWeeklyPreview).willUnblock || [],
          conflicts: payload.conflicts,
          weeks: 0,
        }
        actionError.value = t('owner.blockWeekly.unblockConflictsNeedConfirm')
      } else {
        actionError.value = t('common.error')
      }
      await recoverAfterBatchError()
    } finally {
      saving.value = false
    }
    return
  }

  const weeks = blockWeeklyEnabled.value ? clampWeeklyWeeks(blockWeeks.value) : 1
  const slotIds = blockAnchorSlotIds.value
  if (weeks > 1) {
    if (!unblockPreview.value || unblockPreview.value.weeks !== weeks) {
      actionError.value = t('owner.blockWeekly.previewUnblockRequired')
      return
    }
    if (unblockPreview.value.willUnblockCount === 0) {
      actionError.value = t('owner.blockWeekly.noUnblockableSlots')
      return
    }
    if (unblockPreview.value.skippedCount > 0 && !blockAcceptSkips.value) {
      actionError.value = t('owner.blockWeekly.unblockConflictsNeedConfirm')
      return
    }
  }

  saving.value = true
  actionError.value = ''
  try {
    await $fetch('/api/owner/unblock', {
      method: 'POST',
      body: weeks > 1
        ? {
            slotIds,
            weeks,
            acceptSkips: blockAcceptSkips.value || (unblockPreview.value?.skippedCount ?? 0) === 0,
          }
        : { slotIds },
    })
    await finishSlotAction()
  } catch (err) {
    const payload = (err as { data?: { data?: UnblockWeeklyPreview; statusMessage?: string } })?.data?.data
    if (payload?.conflicts) {
      unblockPreview.value = {
        willUnblockCount: payload.willUnblockCount ?? 0,
        skippedCount: payload.skippedCount ?? payload.conflicts.length,
        willUnblock: (payload as UnblockWeeklyPreview).willUnblock || [],
        conflicts: payload.conflicts,
        weeks,
      }
      actionError.value = t('owner.blockWeekly.unblockConflictsNeedConfirm')
    } else {
      actionError.value = t('common.error')
    }
    await recoverAfterBatchError()
  } finally {
    saving.value = false
  }
}

async function fetchRecurringPreview(kind: 'season' | 'package') {
  const formState = kind === 'season' ? seasonForm : packageForm
  if (kind === 'season') {
    if (!seasonForm.courtIds.length) return null
    return await $fetch<RecurringPreview>('/api/owner/recurring-preview', {
      method: 'POST',
      body: {
        courtIds: seasonForm.courtIds,
        startDate: formState.startDate,
        finishDate: formState.finishDate,
        days: formState.days,
        dayTimes: formState.dayTimes,
      },
    })
  }
  if (!selectedSlot.value) return null
  return await $fetch<RecurringPreview>('/api/owner/recurring-preview', {
    method: 'POST',
    body: {
      slotId: selectedSlot.value.id,
      startDate: formState.startDate,
      finishDate: formState.finishDate,
      days: formState.days,
      dayTimes: formState.dayTimes,
    },
  })
}

function applyRecurringConflictError(kind: 'season' | 'package', error: unknown) {
  const err = error as { data?: { statusMessage?: string; data?: RecurringPreview & { skippedCount?: number } }; statusMessage?: string }
  const status = err?.data?.statusMessage || err?.statusMessage || ''
  const payload = err?.data?.data
  if (status === 'RECURRING_CONFLICTS_NEED_CONFIRM' && payload) {
    if (kind === 'season') seasonPreview.value = payload as RecurringPreview
    else packagePreview.value = payload as RecurringPreview
    actionError.value = t('owner.seasonPage.conflictsNeedConfirm')
    return
  }
  if (status === 'RECURRING_NO_FREE_SLOTS') {
    actionError.value = t('owner.seasonPage.noFreeSlots')
    return
  }
  actionError.value = fetchErrorMessage(error, t('common.error'))
}

async function runSeasonPreview() {
  if (!canShowSeasonReserve()) return
  if (previewing.value || confirming.value) return
  if (!seasonForm.courtIds.length || !seasonForm.days.length || !seasonScheduleValid() || !seasonDatesValid.value || !guestFieldsValid()) {
    actionError.value = guestFieldsErrorMessage() || (
      !seasonForm.courtIds.length
        ? t('owner.seasonPage.courtsRequired')
        : (!seasonForm.finishDate ? t('owner.seasonPage.finishRequired') : t('owner.packagesPage.dateRangeInvalid'))
    )
    return
  }
  if (seasonSelectionHasGap.value && !seasonAcceptGap.value) {
    actionError.value = t('owner.seasonPage.acceptGapRequired')
    return
  }
  previewing.value = true
  actionError.value = ''
  try {
    const preview = await fetchRecurringPreview('season')
    seasonPreview.value = preview
    if (!preview || preview.willCreateCount === 0) {
      actionError.value = t('owner.seasonPage.noFreeSlots')
      return
    }
  } catch (error) {
    applyRecurringConflictError('season', error)
  } finally {
    previewing.value = false
  }
}

async function doSeasonReserve(opts?: { fromPayConfirm?: boolean }) {
  if (!canShowSeasonReserve()) return
  if (previewing.value || confirming.value || saving.value) return
  if (!seasonForm.courtIds.length || !seasonForm.days.length || !seasonScheduleValid() || !seasonDatesValid.value || !guestFieldsValid()) {
    actionError.value = guestFieldsErrorMessage()
      || (!seasonForm.courtIds.length ? t('owner.seasonPage.courtsRequired') : t('owner.guestRequired'))
    return
  }
  if (seasonSelectionHasGap.value && !seasonAcceptGap.value) {
    actionError.value = t('owner.seasonPage.acceptGapRequired')
    return
  }
  if (!seasonPreview.value) {
    await runSeasonPreview()
  }
  const seasonReady = seasonPreview.value
  if (!seasonReady?.willCreateCount) return

  if (!opts?.fromPayConfirm) {
    openRecurringPayConfirm('season')
    return
  }

  confirming.value = true
  actionError.value = ''
  try {
    const guest = guestNamePayload()
    const result = await $fetch<{ slotsCreated?: number }>('/api/owner/season', {
      method: 'POST',
      body: {
        guestName: guest.guestName,
        guestFamily: guest.guestFamily,
        guestMobile: normalizeIranPhone(form.guestMobile) || form.guestMobile,
        startDate: seasonForm.startDate,
        finishDate: seasonForm.finishDate,
        days: seasonForm.days,
        dayTimes: seasonForm.dayTimes,
        comments: seasonForm.comments || form.comments || undefined,
        courtIds: seasonForm.courtIds,
        equipmentIds: form.equipmentIds.length ? form.equipmentIds : undefined,
        equipmentQuantities: form.equipmentIds.length ? equipmentQuantitiesPayload() : undefined,
        paymentMethod: form.paymentMethod,
        paymentStatus: form.paymentStatus,
        discountCode: deskDiscount.value?.code,
        deskDiscountPercent: !deskDiscount.value
          ? (parseDeskPercent(deskPercentInput.value) || undefined)
          : undefined,
        complimentary: deskPayMode.value === 'complimentary',
      },
    })
    if (result.slotsCreated) {
      flashMessage.value = t('owner.seasonPage.slotsCreatedFlash', { count: result.slotsCreated })
    }
    pendingRecurringPay.value = null
    await finishSlotAction()
  } catch (error) {
    applyRecurringConflictError('season', error)
  } finally {
    confirming.value = false
  }
}

async function runPackagePreview() {
  if (!canShowPackageReserve()) return
  if (previewing.value || confirming.value) return
  if (!selectedSlot.value || !packageForm.days.length || !packageScheduleValid() || !packageDatesValid.value || !guestFieldsValid()) {
    actionError.value = guestFieldsErrorMessage() || t('owner.guestRequired')
    return
  }
  if (!pilotNoCoach.value && sessionType.value === 'coach' && !packageForm.coachId.trim()) {
    actionError.value = t('owner.sessionTypeCoachRequired')
    return
  }
  if (packageSelectionHasGap.value && !packageAcceptGap.value) {
    actionError.value = t('owner.seasonPage.acceptGapRequired')
    return
  }
  previewing.value = true
  actionError.value = ''
  try {
    const preview = await fetchRecurringPreview('package')
    packagePreview.value = preview
    if (!preview || preview.willCreateCount === 0) {
      actionError.value = t('owner.seasonPage.noFreeSlots')
      return
    }
  } catch (error) {
    applyRecurringConflictError('package', error)
  } finally {
    previewing.value = false
  }
}

async function doPackageReserve(opts?: { fromPayConfirm?: boolean }) {
  if (!canShowPackageReserve()) return
  if (previewing.value || confirming.value || saving.value) return
  if (!selectedSlot.value || !packageForm.days.length || !packageScheduleValid() || !packageDatesValid.value || !guestFieldsValid()) {
    actionError.value = guestFieldsErrorMessage() || t('owner.guestRequired')
    return
  }
  if (!pilotNoCoach.value && sessionType.value === 'coach' && !packageForm.coachId.trim()) {
    actionError.value = t('owner.sessionTypeCoachRequired')
    return
  }
  if (packageSelectionHasGap.value && !packageAcceptGap.value) {
    actionError.value = t('owner.seasonPage.acceptGapRequired')
    return
  }
  if (!packagePreview.value) {
    await runPackagePreview()
  }
  const packageReady = packagePreview.value
  if (!packageReady?.willCreateCount) return

  if (!opts?.fromPayConfirm) {
    openRecurringPayConfirm('package')
    return
  }

  confirming.value = true
  actionError.value = ''
  try {
    const guest = guestNamePayload()
    const result = await $fetch<{ slotsCreated?: number }>('/api/owner/package-reserve', {
      method: 'POST',
      body: {
        guestName: guest.guestName,
        guestFamily: guest.guestFamily,
        guestMobile: normalizeIranPhone(form.guestMobile) || form.guestMobile,
        coachId: pilotNoCoach.value ? undefined : (packageForm.coachId || undefined),
        startDate: packageForm.startDate,
        finishDate: packageForm.finishDate,
        days: packageForm.days,
        dayTimes: packageForm.dayTimes,
        comments: packageForm.comments,
        slotId: selectedSlot.value.id,
        equipmentIds: form.equipmentIds.length ? form.equipmentIds : undefined,
        equipmentQuantities: form.equipmentIds.length ? equipmentQuantitiesPayload() : undefined,
        paymentMethod: form.paymentMethod,
        paymentStatus: form.paymentStatus,
      },
    })
    if (result.slotsCreated) {
      flashMessage.value = t('owner.seasonPage.slotsCreatedFlash', { count: result.slotsCreated })
    }
    pendingRecurringPay.value = null
    await finishSlotAction()
  } catch (error) {
    applyRecurringConflictError('package', error)
  } finally {
    confirming.value = false
  }
}

async function saveEquipmentSelection() {
  if (!selectedSlot.value || saving.value) return
  const deskPayment = applyDeskPaymentForm({ submit: true })
  if (!deskPayment) return
  saving.value = true
  actionError.value = ''
  try {
    const guest = guestNamePayload()
    await $fetch('/api/owner/reserve', {
      method: 'POST',
      body: {
        slotId: selectedSlot.value.id,
        guestName: guest.guestName,
        guestFamily: guest.guestFamily,
        guestMobile: form.guestMobile,
        paymentMethod: deskPayment.method,
        paymentStatus: deskPayment.status,
        comments: form.comments,
        equipmentIds: form.equipmentIds,
        equipmentQuantities: equipmentQuantitiesPayload(),
        displayStatus: reserveDisplayStatus(),
        coachId: activeBooking(selectedSlot.value)?.coachId || null,
      },
    })
    await finishSlotAction()
  } catch {
    actionError.value = t('common.error')
  } finally {
    saving.value = false
  }
}

function reserveMenuLabel() {
  return isEditingBooking() ? t('owner.editBookingTitle') : t('owner.walkInReserve')
}

function canCancelSlot() {
  if (bookedSiblingSlots.value.length) return true
  return Boolean(activeBooking(selectedSlot.value)) && selectedSlot.value?.displayStatus !== 'BLOCKED'
}

function canBlockSlot() {
  if (batchMode.value) return canBatchBlock.value
  if (selectionBarBookedBlock.value) return canBatchBlockBooked.value
  if (selectionBarBlockedUnblock.value) return false
  return selectedSlot.value?.displayStatus === 'FREE' || selectedSlot.value?.displayStatus === 'BLOCKED'
}

function canUnblockSlot() {
  return selectedSlot.value?.displayStatus === 'BLOCKED'
}

function canReserveSlot() {
  return selectedSlot.value?.displayStatus !== 'CLOSED' && selectedSlot.value?.displayStatus !== 'BLOCKED'
}

function canShowSeasonReserve() {
  return recurringReserveEnabled.value
}

/** Package recurring stays hidden while coach product is frozen. */
function canShowPackageReserve() {
  return packagesEnabled.value && recurringReserveEnabled.value
}

function canMarkPaid() {
  if (batchMode.value) return false
  return slotsForMarkPaid().length > 0
}

function canMarkUnpaid() {
  if (batchMode.value) return false
  return slotsForMarkUnpaid().length > 0
}

function canShowCoachReserve() {
  return false
}

function slotStatusSummary() {
  const slot = selectedSlotFull.value || selectedSlot.value
  if (!slot) return ''
  const parts: string[] = []
  const pay = slotPaymentStatus(slot)
  if (pay) parts.push(t(`booking.paymentStatus.${pay}`))
  const mobile = activeBooking(slot)?.guestMobile
  if (mobile) parts.push(mobile)
  return parts.join(' · ')
}

function slotGuestName(slot: OwnerCalendarSlot | null | undefined = selectedSlot.value) {
  const booking = activeBooking(slot)
    || activeBooking(selectedSlotFull.value)
    || activeBooking(bookedSiblingSlots.value[0])
  if (booking) {
    return resolveLinkedGuestDisplayName({
      guestName: booking.guestName,
      guestFamily: booking.guestFamily,
      userName: booking.user?.name,
      userNameFamily: booking.user?.nameFamily,
    })
  }
  return formatGuestDisplayName(form.guestName, form.guestFamily)
}

function slotRowGuestName(slot: OwnerCalendarSlot) {
  const booking = activeBooking(slot)
  if (booking) {
    return resolveLinkedGuestDisplayName({
      guestName: booking.guestName,
      guestFamily: booking.guestFamily,
      userName: booking.user?.name,
      userNameFamily: booking.user?.nameFamily,
    })
  }
  return slotGuestName(slot)
}

const cancelReasons = ['CUSTOMER_REQUEST', 'NO_PAYMENT', 'SCHEDULE_CONFLICT'] as const

const rentalEquipments = computed(() =>
  (equipments.value || []).filter((item) => isOwnerDeskEquipmentPickerCategory(item.category)),
)

const equipmentPickerOptions = computed(() =>
  rentalEquipments.value.map((item) => ({
    id: item.id,
    label: equipmentOptionLabel(item),
  })),
)

function slotButtonClass(slot: OwnerCalendarSlot) {
  const classes = [slotClass(slot.displayStatus, slot), 'slot', 'calendar-slot-card', 'w-full', 'text-start']
  if (isSlotSelected(slot)) classes.push('slot-selected')
  return classes
}

function isNewReservation() {
  if (batchMode.value) return true
  return !activeBooking(selectedSlot.value) || selectedSlot.value?.displayStatus === 'FREE'
}

function guestFieldsValid() {
  syncGuestFieldsFromDom()
  // Canva single full-name field → family may be empty for one-word names.
  return Boolean(form.guestName.trim() && normalizeIranPhone(form.guestMobile))
}

function guestFieldsErrorMessage() {
  syncGuestFieldsFromDom()
  if (!form.guestName.trim() || !form.guestMobile.trim()) return t('owner.guestRequired')
  if (!normalizeIranPhone(form.guestMobile)) return t('owner.guestMobileInvalid')
  return ''
}

function toggleReserveEquipment(id: string) {
  if (form.equipmentIds.includes(id)) {
    form.equipmentIds = form.equipmentIds.filter((item) => item !== id)
    const next = { ...form.equipmentQuantities }
    delete next[id]
    form.equipmentQuantities = next
    return
  }
  const stockItem = (equipments.value || []).find((item) => item.id === id)
  if (equipmentAvailable(stockItem || { id }) < 1) return
  form.equipmentIds = [...form.equipmentIds, id]
  form.equipmentQuantities = { ...form.equipmentQuantities, [id]: 1 }
}

function equipmentQty(id: string) {
  if (!form.equipmentIds.includes(id)) return 0
  return Math.max(1, form.equipmentQuantities[id] || 1)
}

function setEquipmentQty(id: string, qty: number) {
  const stockItem = (equipments.value || []).find((item) => item.id === id)
  const stock = equipmentAvailable(stockItem || { id })
  const next = Math.min(stock, Math.max(0, Math.round(qty)))
  if (next <= 0) {
    form.equipmentIds = form.equipmentIds.filter((item) => item !== id)
    const quantities = { ...form.equipmentQuantities }
    delete quantities[id]
    form.equipmentQuantities = quantities
    return
  }
  if (!form.equipmentIds.includes(id)) {
    form.equipmentIds = [...form.equipmentIds, id]
  }
  form.equipmentQuantities = { ...form.equipmentQuantities, [id]: next }
}

function onEquipmentPickerUpdate(ids: string[]) {
  const previous = new Set(form.equipmentIds)
  const nextIds = [...ids]
  const quantities = { ...form.equipmentQuantities }
  for (const id of nextIds) {
    if (!previous.has(id)) {
      const stockItem = (equipments.value || []).find((item) => item.id === id)
      if (equipmentAvailable(stockItem || { id }) < 1) continue
      quantities[id] = 1
    }
  }
  for (const id of previous) {
    if (!nextIds.includes(id)) delete quantities[id]
  }
  form.equipmentIds = nextIds.filter((id) => {
    const stockItem = (equipments.value || []).find((item) => item.id === id)
    return equipmentAvailable(stockItem || { id }) >= 1
  })
  form.equipmentQuantities = quantities
}

function clampReserveEquipmentToAvailability() {
  for (const id of [...form.equipmentIds]) {
    const item = (equipments.value || []).find((row) => row.id === id)
    if (!item) continue
    const max = equipmentAvailable(item)
    if (max < 1) {
      form.equipmentIds = form.equipmentIds.filter((rowId) => rowId !== id)
      const next = { ...form.equipmentQuantities }
      delete next[id]
      form.equipmentQuantities = next
    }
    else if (equipmentQty(id) > max) {
      setEquipmentQty(id, max)
    }
  }
}

watch(
  () => [
    date.value,
    selectedClubId.value,
    selectedSlotIds.value.join(','),
    selectedSlot.value?.id,
    (equipments.value || []).filter((item) => isSellEquipmentCategory(item.category)).map((item) => item.id).join(','),
    data.value?.slots?.map((slot) => `${slot.id}:${slotActiveBooking(slot)?.id || ''}`).join('|'),
  ],
  () => {
    void refreshEquipmentLiveAvailability().then(() => {
      if (!form.equipmentIds.length) return
      clampReserveEquipmentToAvailability()
    })
  },
)

const payConfirmDateHeading = computed(() => {
  const j = isoToJalaali(date.value)
  return `${weekdayLabel.value} ${formatNumber(j.jd)} ${PERSIAN_MONTHS[j.jm - 1]}`
})

const reserveSummaryTitle = computed(() => {
  const courts = uniqueOrdered(slotsForReserve().map((slot) => slotCourtName(slot)).filter(Boolean))
  const court = courts.join(locale.value === 'fa' ? ' و ' : ' & ')
  return court ? `${payConfirmDateHeading.value} · ${court}` : payConfirmDateHeading.value
})

const reserveSummaryTime = computed(() => {
  const ranges = slotsForReserve().map((slot) => formatTimeRange(slot.startTime, slot.endTime))
  return uniqueOrdered(ranges).join(' · ')
})

const payConfirmCostLines = computed(() => {
  const lines: Array<{ label: string; amount: number }> = []
  const recurring = pendingRecurringPay.value
  if (recurring === 'season' || recurring === 'package') {
    const sessions = recurring === 'season' ? seasonBillableSessionCount.value : packageBillableSessionCount.value
    const court = recurring === 'season' ? seasonCourtPrice.value : packageCourtPrice.value
    const equip = recurring === 'season' ? seasonEquipmentPrice.value : packageEquipmentPrice.value
    const coach = recurring === 'package' && packageForm.coachId && selectedCoach.value
      ? (selectedCoach.value.sessionPrice || 0)
      : 0
    if (sessions > 0 && court) {
      lines.push({
        label: t('owner.priceBreakdown.sessionMultiplier', { count: formatNumber(sessions) }),
        amount: court * sessions,
      })
    }
    if (coach && sessions > 0) {
      lines.push({
        label: t('owner.priceBreakdown.coach'),
        amount: coach * sessions,
      })
    }
    if (equip && sessions > 0) {
      lines.push({
        label: t('owner.priceBreakdown.equipment'),
        amount: equip * sessions,
      })
    }
    return lines
  }
  for (const slot of slotsForReserve()) {
    lines.push({
      label: slotCourtName(slot)
        ? t('booking.confirmLineSlotCourt', {
          court: slotCourtName(slot),
          time: formatTimeLabel(slot.startTime || ''),
        })
        : t('booking.confirmLineSlot', {
          date: payConfirmDateHeading.value,
          time: formatTimeLabel(slot.startTime || ''),
        }),
      amount: slot.price ?? 0,
    })
  }
  for (const item of rentalEquipments.value) {
    if (!form.equipmentIds.includes(item.id)) continue
    if (item.category === 'CLUB' || !item.price) continue
    const qty = equipmentQty(item.id)
    lines.push({
      label: t('booking.confirmLineEquipment', {
        name: localizedField(item, 'nameFa', 'nameEn'),
        qty: formatNumber(qty),
      }),
      amount: item.price * qty,
    })
  }
  return lines
})

const payConfirmSubtotal = computed(() =>
  payConfirmCostLines.value.reduce((sum, line) => sum + line.amount, 0),
)
const payConfirmCourtSubtotal = computed(() => {
  const recurring = pendingRecurringPay.value
  if (recurring === 'season' || recurring === 'package') {
    const sessions = recurring === 'season' ? seasonBillableSessionCount.value : packageBillableSessionCount.value
    const court = recurring === 'season' ? seasonCourtPrice.value : packageCourtPrice.value
    return sessions > 0 ? court * sessions : 0
  }
  return slotsForReserve().reduce((sum, slot) => sum + (slot.price ?? 0), 0)
})
const payConfirmNonCourtSubtotal = computed(() =>
  Math.max(0, payConfirmSubtotal.value - payConfirmCourtSubtotal.value),
)
const payConfirmCharge = computed(() => resolveCourtOnlyDeskCharge({
  courtSubtotal: payConfirmCourtSubtotal.value,
  nonCourtSubtotal: payConfirmNonCourtSubtotal.value,
  percent: deskDiscount.value?.percent ?? parseDeskPercent(deskPercentInput.value),
}))
const payConfirmDiscountAmount = computed(() => payConfirmCharge.value.discountAmount)
const payConfirmTotal = computed(() => payConfirmCharge.value.amount)
const payConfirmDiscountLabel = computed(() => {
  if (deskDiscount.value) {
    return t('booking.confirmLineDiscount', {
      code: deskDiscount.value.code,
      percent: formatNumber(deskDiscount.value.percent),
    })
  }
  const percent = parseDeskPercent(deskPercentInput.value)
  if (percent > 0) return t('owner.deskPercentLine', { percent: formatNumber(percent) })
  return t('booking.discountCode')
})

async function applyDeskDiscount() {
  deskDiscountError.value = ''
  const clubId = selectedClubId.value
    || user.value?.memberships?.[0]?.club?.id
  if (!clubId || !deskDiscountInput.value.trim()) return
  deskDiscountApplying.value = true
  try {
    const result = await $fetch<{ code: string; percent: number; discountAmount: number }>('/api/discounts/validate', {
      method: 'POST',
      body: {
        code: deskDiscountInput.value,
        clubId,
        courtSubtotal: payConfirmCourtSubtotal.value,
        nonCourtSubtotal: payConfirmNonCourtSubtotal.value,
      },
    })
    deskDiscount.value = {
      code: result.code,
      percent: result.percent,
      discountAmount: result.discountAmount,
    }
    deskPercentInput.value = String(result.percent)
  } catch {
    deskDiscount.value = null
    deskDiscountError.value = t('booking.discountApplyFailed')
  } finally {
    deskDiscountApplying.value = false
  }
}

function clearDeskDiscount() {
  deskDiscount.value = null
  deskDiscountError.value = ''
  deskPercentInput.value = ''
}

function slotIsInPast(slot: OwnerCalendarSlot) {
  const slotDate = slot.date || date.value
  return isSlotStartInPast(slotDate, slot.startTime)
}

function canSubmitReserve() {
  if (saving.value) return false
  if (!guestFieldsValid()) return false
  if (!pilotNoCoach.value && sessionType.value === 'coach') {
    if (!clubCoaches.value.length) return false
    if (!form.coachId.trim()) return false
  }
  return true
}

function reserveFormTitle() {
  return isEditingBooking() ? t('owner.editBookingTitle') : t('owner.reserveFormTitle')
}

function confirmReserveLabel() {
  return isNewReservation() ? t('owner.confirmReserve') : t('common.save')
}

/** Canva today legend: آزاد / رزرو شده (red) / در انتظار (yellow) / مسدود / پرداخت */
const legend = computed(() => [
  { status: 'FREE', color: palette.calendarGrid.FREE, swatch: 'free' as const },
  { status: 'RESERVED', color: '#C41E1E', swatch: 'box' as const },
  { status: 'SEASON', color: palette.calendarGrid.RESERVED_RECURRING_BAR, swatch: 'box' as const },
  { status: 'PENDING', color: '#B68A3B', swatch: 'box' as const },
  { status: 'BLOCKED', color: '#2C2C2A', swatch: 'box' as const },
  { status: 'PAID_DOT', color: '#16A34A', swatch: 'dot' as const },
])

/** Distinct booking-type swatches (desk / online / coach / external uncertain). */
const bookingTypeLegend = computed(() => {
  const items: Array<{ key: string, color: string, label: string }> = [
    // Desk / owner-made — palette.schedule.clubBooking (not Inbox crimson).
    { key: 'club', color: palette.schedule.clubBooking, label: t('owner.legendClubReserve') },
    // Online / gateway — cool steel bar + IPG fill (not crimson, not desk burgundy).
    { key: 'online', color: palette.schedule.onlineBooking, label: t('owner.legendOnlineReserve') },
  ]
  if (!pilotNoCoach.value) {
    items.push({ key: 'coach', color: '#b68a3b', label: t('owner.legendCoachReserved') })
  }
  if (externalOverlayEnabled.value) {
    items.push({ key: 'uncertain', color: '#f59e0b', label: t('owner.legendUncertain') })
  }
  return items
})

type SeasonListRow = {
  id: string
  guestName: string
  guestFamily: string
  guestLabel: string
  guestMobile: string
  startDate: string | null
  finishDate: string | null
  daysJson: string
  timesJson: string
  comments: string | null
  createdAt: string
  status?: 'ACTIVE' | 'CANCELLED'
}

const seasonDeleteTarget = ref<SeasonListRow | null>(null)
const seasonDeletePending = ref(false)
const seasonDeleteError = ref('')
const seasonListSearch = ref('')
let seasonListSearchDebounce: ReturnType<typeof setTimeout> | undefined

const seasonListQueryParams = computed(() => {
  const q = seasonListSearch.value.trim()
  return {
    limit: OWNER_SEASON_LIST_DEFAULT_LIMIT,
    ...(q ? { q } : {}),
  }
})

const { data: seasonListData, pending: seasonListPending, refresh: refreshSeasonList } = await useAuthedFetch<{
  seasons: SeasonListRow[]
  total?: number
  truncated?: boolean
}>(
  '/api/owner/seasons',
  { query: seasonListQueryParams, immediate: false, watch: false },
)

const seasonListRows = computed(() => seasonListData.value?.seasons || [])
const seasonListTruncated = computed(() => Boolean(seasonListData.value?.truncated))

watch(calendarView, (view) => {
  if (view === 'season' && canShowSeasonReserve()) void refreshSeasonList()
})

watch(seasonListSearch, () => {
  if (calendarView.value !== 'season') return
  if (seasonListSearchDebounce) clearTimeout(seasonListSearchDebounce)
  seasonListSearchDebounce = setTimeout(() => void refreshSeasonList(), 300)
})

function seasonBookingQuery(row: SeasonListRow, mode: 'repeat' | 'edit'): Record<string, string> {
  if (mode === 'edit') return { edit: row.id }
  return { repeat: row.id }
}

function repeatSeasonBooking(row: SeasonListRow) {
  void navigateTo({ path: localePath('/owner/reserve/season'), query: seasonBookingQuery(row, 'repeat') })
}

function editSeasonBooking(row: SeasonListRow) {
  void navigateTo({ path: localePath('/owner/reserve/season'), query: seasonBookingQuery(row, 'edit') })
}

function openSeasonDelete(row: SeasonListRow) {
  seasonDeleteError.value = ''
  seasonDeleteTarget.value = row
}

function closeSeasonDelete() {
  seasonDeleteTarget.value = null
  seasonDeleteError.value = ''
  seasonDeletePending.value = false
}

async function confirmSeasonDelete() {
  const row = seasonDeleteTarget.value
  if (!row || seasonDeletePending.value) return
  seasonDeletePending.value = true
  seasonDeleteError.value = ''
  try {
    await $fetch(`/api/owner/seasons/${row.id}`, { method: 'DELETE' })
    closeSeasonDelete()
    await refreshSeasonList()
  }
  catch (err) {
    seasonDeleteError.value = fetchErrorMessage(err, t('common.error'))
  }
  finally {
    seasonDeletePending.value = false
  }
}

function openNewSeasonBooking() {
  openSeasonFormStandalone()
}

const sessionFilterOptions = computed(() => ([
  { value: 'all' as const, label: t('owner.sessionTypeFilterAll') },
  { value: 'free' as const, label: t('owner.sessionTypeFree') },
  { value: 'coach' as const, label: t('owner.sessionTypeCoach') },
]))

watch(sessionType, (next) => {
  if (pilotNoCoach.value || next !== 'coach') {
    if (next === 'free') form.coachId = ''
    return
  }
  if (!form.coachId && clubCoaches.value.length === 1) {
    form.coachId = clubCoaches.value[0]!.id
  }
})

watch(pilotNoCoach, (off) => {
  if (off) sessionFilter.value = 'all'
})

onMounted(() => {
  if (import.meta.client && window.matchMedia('(min-width: 431px)').matches) {
    selectionBarDetailsOpen.value = true
  }
})
</script>

<template>
  <div
    class="venus-page-stack owner-cal-page"
    :class="{ 'calendar-page-has-selection': selectedSlotIds.length && !showMenu }"
    :style="selectionBarClearancePx ? { paddingBottom: `${selectionBarClearancePx}px` } : undefined"
  >
    <p v-if="flashMessage" class="mx-4 mb-2 bg-brand-lavender px-3 py-2 text-start text-sm font-bold text-brand-navy" style="border-radius: var(--sz-canva-radius);">
      {{ flashMessage }}
      <button type="button" class="ms-2 text-xs font-bold text-brand-primary" @click="flashMessage = ''">{{ t('common.close') }}</button>
    </p>
    <section class="canva-photo-hero">
      <CanvaHeroImg
        :src="clubHeroImage"
        alt=""
        img-class="canva-photo-hero-media"
        img-style="object-position: 50% 40%;"
        fetchpriority="high"
      />
      <div class="canva-photo-hero-wash canva-photo-hero-wash--sot" />
      <CanvaOwnerHeroChrome />
      <div class="canva-photo-hero-body !min-h-[9.5rem] !pb-8 min-[431px]:!min-h-[3.25rem] min-[431px]:!pb-3 min-[431px]:!pt-3" />
    </section>

    <div class="canva-cal-sheet -mx-4 min-[431px]:mx-0">
      <h1 class="text-start text-base font-bold text-brand-navy min-[431px]:text-xl min-[431px]:leading-snug"><span class="min-[431px]:hidden">{{ clubCalendarTitle }}</span><span class="hidden min-[431px]:inline">{{ t('owner.calendarShort') }}</span></h1>
      <p class="owner-cal-welcome mt-1 text-start text-xs leading-relaxed text-brand-gray-600">
        {{ t('owner.calendarWelcome') }} · {{ calendarWelcomeLine }}
      </p>
      <p class="text-start text-xs text-brand-gray-600">{{ t('owner.calendarAllCourtsHint') }}</p>
      <label
        v-if="showClubSwitcher"
        class="canva-cal-club-switch"
      >
        <span class="sr-only">{{ t('owner.activeClub') }}</span>
        <select
          :value="selectedClubId || ''"
          class="canva-cal-club-select"
          :disabled="clubSwitching"
          @change="onSelectChange(($event.target as HTMLSelectElement).value)"
        >
          <option v-for="item in ownerMemberships" :key="item.club.id" :value="item.club.id">
            {{ clubOptionLabel(item) }}
          </option>
        </select>
      </label>
      <div class="canva-view-tabs mt-3">
        <button
          type="button"
          class="canva-view-tab"
          :class="calendarView === 'today' ? 'canva-view-tab-active canva-cal-tab-active' : ''"
          @click="calendarView = 'today'"
        >
          {{ t('owner.calendarDayTab') }}
        </button>
        <button
          type="button"
          class="canva-view-tab"
          :class="calendarView === 'overview' ? 'canva-view-tab-active canva-cal-tab-active' : ''"
          @click="calendarView = 'overview'"
        >
          {{ t('owner.overview') }}
        </button>
        <button
          v-if="canShowSeasonReserve()"
          type="button"
          class="canva-view-tab"
          :class="calendarView === 'season' ? 'canva-view-tab-active canva-cal-tab-active' : ''"
          @click="calendarView = 'season'"
        >
          {{ t('owner.seasonTab') }}
        </button>
      </div>

    <AppAsyncState :pending="pending" :error="error" skeleton-variant="calendar">
    <section v-if="calendarView === 'season'" class="space-y-3">
      <div class="flex flex-wrap gap-2">
        <button type="button" class="canva-cal-fab canva-cal-fab-reserve" @click="openNewSeasonBooking">
          {{ t('owner.seasonTabNew') }}
        </button>
      </div>
      <div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div class="block w-full max-w-md">
          <input
            id="owner-season-list-search"
            v-model="seasonListSearch"
            type="search"
            class="w-full border border-[rgba(44,44,42,.12)] bg-white px-3 py-2 text-start text-xs text-brand-navy"
            :placeholder="t('owner.seasonTabSearch')"
            :aria-label="t('owner.seasonTabSearch')"
            autocomplete="off"
          />
        </div>
        <p v-if="seasonListTruncated" class="text-start text-xs text-[#b68a3b]">
          {{ t('owner.seasonTabTruncated') }}
        </p>
      </div>
      <AppVenusSpinner v-if="seasonListPending" size="sm" />
      <CanvaEmptyState
        v-else-if="!seasonListRows.length"
        :title="t('owner.seasonTabEmpty')"
        icon="event_repeat"
      />
      <div v-else class="overflow-x-auto border border-[rgba(44,44,42,.08)] bg-white">
        <table class="min-w-full text-start text-xs">
          <thead class="border-b border-[rgba(44,44,42,.08)] bg-brand-cream/60 text-brand-gray-600">
            <tr>
              <th class="px-3 py-2 font-bold">{{ t('owner.seasonTabGuest') }}</th>
              <th class="px-3 py-2 font-bold">{{ t('owner.seasonTabRange') }}</th>
              <th class="px-3 py-2 font-bold">{{ t('owner.seasonTabStatus') }}</th>
              <th class="px-3 py-2 font-bold" />
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in seasonListRows"
              :key="row.id"
              class="border-b border-[rgba(44,44,42,.06)] last:border-0"
            >
              <td class="px-3 py-2.5">
                <p class="font-bold text-brand-navy">{{ row.guestLabel || formatGuestDisplayName(row.guestName, row.guestFamily) || '—' }}</p>
                <p v-if="row.guestMobile" class="mt-0.5 tabular-nums text-brand-gray-600" dir="ltr">
                  <bdi>{{ formatPhone(row.guestMobile) }}</bdi>
                </p>
              </td>
              <td class="px-3 py-2.5 tabular-nums text-brand-navy">
                <span v-if="row.startDate && row.finishDate">{{ formatDate(row.startDate) }} – {{ formatDate(row.finishDate) }}</span>
                <span v-else>—</span>
              </td>
              <td class="px-3 py-2.5 font-bold" :class="row.status === 'CANCELLED' ? 'text-[#C41E1E]' : 'text-[#16A34A]'">
                {{ row.status === 'CANCELLED' ? t('owner.seasonStatusCancelled') : t('owner.seasonStatusActive') }}
              </td>
              <td class="px-3 py-2.5">
                <div v-if="row.status !== 'CANCELLED'" class="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <button type="button" class="text-xs font-bold text-brand-primary underline" @click="editSeasonBooking(row)">
                    {{ t('owner.seasonTabEdit') }}
                  </button>
                  <button type="button" class="text-xs font-bold text-brand-primary underline" @click="repeatSeasonBooking(row)">
                    {{ t('owner.seasonTabRepeat') }}
                  </button>
                  <button type="button" class="text-xs font-bold text-brand-primary underline" @click="openSeasonDelete(row)">
                    {{ t('owner.seasonTabDelete') }}
                  </button>
                </div>
                <button v-else type="button" class="text-xs font-bold text-brand-primary underline" @click="repeatSeasonBooking(row)">
                  {{ t('owner.seasonTabRepeat') }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section v-else-if="calendarView === 'overview'" class="canva-overview-layout space-y-3">
      <div class="grid grid-cols-3 gap-2 min-[431px]:gap-4">
        <div class="canva-overview-kpi">
          <p class="text-[11px] font-bold text-brand-gray-600">{{ t('owner.overviewBookingsToday') }}</p>
          <p class="mt-1 text-2xl font-bold tabular-nums text-brand-primary">{{ formatNumber(overviewStats.bookingsToday) }}</p>
        </div>
        <div class="canva-overview-kpi">
          <p class="text-[11px] font-bold text-brand-gray-600">{{ t('owner.overviewReservedPct') }}</p>
          <p class="mt-1 text-2xl font-bold tabular-nums text-brand-primary">٪{{ formatNumber(overviewStats.reservedPct) }}</p>
        </div>
        <div class="canva-overview-kpi">
          <p class="text-[11px] font-bold text-brand-gray-600">{{ t('owner.overviewFreeSlots') }}</p>
          <p class="mt-1 text-2xl font-bold tabular-nums text-brand-primary">{{ formatNumber(overviewStats.free) }}</p>
        </div>
      </div>

      <div class="space-y-3">
        <h2 class="text-start text-sm font-bold text-brand-navy">• {{ t('owner.overviewPerCourt') }}</h2>
        <CanvaEmptyState v-if="!overviewStats.perCourt.length" :title="t('owner.emptyCourtsTitle')" doodle="bench" />
        <div v-for="court in overviewStats.perCourt" :key="court.id" class="space-y-1.5">
          <div class="flex items-center justify-between gap-2 text-xs font-bold">
            <span class="text-start text-brand-navy">{{ court.name }}</span>
            <span class="tabular-nums text-brand-gray-500">٪ {{ formatNumber(court.pct) }}</span>
          </div>
          <div class="canva-overview-bar">
            <div class="canva-overview-bar-fill" :style="{ width: `${court.pct}%` }" />
          </div>
        </div>
      </div>
    </section>

    <section v-else-if="calendarView === 'today'" class="space-y-3" :class="String(locale) === 'en' ? 'calendar-latin' : ''">
      <!-- Canva closed Today (9): legend · centered date nav · multi-court GRID (bulk رزرو/مسدود via selection bar) -->
      <div v-if="!pilotNoCoach" class="space-y-2">
        <div class="canva-session-filter-row" role="group" :aria-label="t('owner.sessionTypeFilterHint')">
          <button
            v-for="opt in sessionFilterOptions"
            :key="opt.value"
            type="button"
            class="canva-session-filter-btn"
            :class="sessionFilter === opt.value ? 'canva-session-filter-btn-on' : ''"
            @click="sessionFilter = opt.value"
          >
            {{ opt.label }}
          </button>
        </div>
        <AppFilterClearButton :show="sessionFilterActive" @click="clearCalendarSessionFilter" />
      </div>
      <div v-if="bookingTypeLegend.length" class="canva-legend-row">
        <div v-for="item in bookingTypeLegend" :key="item.key" class="canva-legend-item">
          <span class="canva-legend-swatch" :style="{ background: item.color }" aria-hidden="true" />
          {{ item.label }}
        </div>
      </div>
      <div class="canva-legend-row">
        <div v-for="item in legend" :key="item.status" class="canva-legend-item">
          <span
            v-if="item.swatch === 'dot'"
            class="canva-legend-paid-dot"
            aria-hidden="true"
          />
          <span
            v-else
            class="canva-legend-swatch"
            :class="item.swatch === 'free' ? 'canva-legend-swatch-free' : ''"
            :style="item.swatch === 'free' ? undefined : { background: item.color }"
          />
          {{ item.status === 'PAID_DOT' ? t('owner.legendPaid') : item.status === 'SEASON' ? t('owner.legendSeason') : statusLabel(item.status) }}
        </div>
        <span class="canva-cal-legend-note">
          <span aria-hidden="true">★</span>
          {{ t('owner.legendNote') }}
        </span>
      </div>

      <div class="canva-cal-grid-shell">
        <div class="canva-cal-date-nav">
          <div class="canva-cal-date-nav-center">
            <button type="button" class="canva-cal-date-nav-btn" :aria-label="t('calendar.prevMonth')" @click="shiftDate(-1)">
              <AppIcon name="chevron_right" size="sm" />
            </button>
            <button
              type="button"
              class="canva-cal-date-nav-label"
              :aria-label="t('owner.pickDate')"
              @click="showDatePicker = true"
            >
              {{ dateNavLabel }}
            </button>
            <button type="button" class="canva-cal-date-nav-btn" :aria-label="t('calendar.nextMonth')" @click="shiftDate(1)">
              <AppIcon name="chevron_left" size="sm" />
            </button>
          </div>
        </div>

        <div class="canva-cal-split">
        <div class="canva-cal-body">
          <AppVenusSpinner v-if="pending && !courts.length" size="sm" />
          <div v-else-if="!courts.length">
            <CanvaEmptyState :title="t('owner.emptyCourtsTitle')" doodle="bench" />
          </div>
          <div v-else-if="!hours.length">
            <CanvaEmptyState :title="t('owner.emptySlotsTitle')" :body="t('owner.emptySlotsBody')" doodle="seat" />
          </div>
          <div v-else class="canva-cal-grid-scroll">
            <div class="canva-cal-grid" :style="{ gridTemplateColumns }">
              <div class="canva-cal-grid-corner" />
              <div
                v-for="(court, idx) in courts"
                :key="court.id"
                class="canva-cal-grid-court"
                :title="courtColumnLabel(court, idx)"
              >
                {{ courtColumnLabel(court, idx) }}
              </div>
              <template v-for="hour in hours" :key="hour">
                <div class="canva-cal-grid-time">
                  <bdi dir="ltr" class="tabular-nums">{{ formatTimeLabel(hour) }}</bdi>
                </div>
                <button
                  v-for="court in courts"
                  :key="`${court.id}-${hour}`"
                  type="button"
                  class="canva-cal-grid-cell"
                  :class="gridCellClasses(court.id, hour)"
                  :title="slotCellTitle(cellSlot(court.id, hour))"
                  :aria-pressed="gridSlotShowsSelectCheck(cellSlot(court.id, hour)) ? isSlotSelected(cellSlot(court.id, hour)!) : undefined"
                  :disabled="!cellSlot(court.id, hour)"
                  :data-owner-cal-slot="cellSlot(court.id, hour)?.id"
                  :data-owner-cal-court-id="court.id"
                  :data-owner-cal-hour="hour.slice(0, 5)"
                  @pointerdown="cellSlot(court.id, hour) && onSlotPointerDown(cellSlot(court.id, hour)!)"
                  @pointerup="onSlotPointerEnd"
                  @pointerleave="onSlotPointerEnd"
                  @pointercancel="onSlotPointerEnd"
                  @contextmenu.prevent
                  @click="handleSlotClick(cellSlot(court.id, hour))"
                >
                  <span
                    v-if="cellSlot(court.id, hour) && (cellSlot(court.id, hour)!.displayStatus !== 'FREE' || isExternalOnlyOccupied(cellSlot(court.id, hour)) || isManuallyBlocked(cellSlot(court.id, hour)) || isManuallyReleased(cellSlot(court.id, hour)))"
                    class="canva-cal-grid-cell-bar"
                    :class="gridCellBarClass(cellSlot(court.id, hour))"
                  />
                  <span v-if="hasSlotNote(cellSlot(court.id, hour))" class="canva-cal-grid-note-star" aria-hidden="true">★</span>
                  <span class="canva-cal-grid-cell-body">
                    <span v-if="pending && cellSlot(court.id, hour)?.displayStatus === 'FREE' && !isExternalOnlyOccupied(cellSlot(court.id, hour))" class="canva-cal-grid-cell-label text-brand-gray-500">{{ t('common.loading') }}</span>
                    <span v-else-if="isPastFreeSlot(cellSlot(court.id, hour)) && !isExternalOnlyOccupied(cellSlot(court.id, hour))" class="canva-cal-grid-cell-label">{{ t('owner.slotPast') }}</span>
                    <span v-else-if="slotGuestLine(cellSlot(court.id, hour))" class="canva-cal-grid-cell-label">{{ slotGuestLine(cellSlot(court.id, hour)) }}</span>
                    <span
                      v-else-if="gridSlotShowsSelectCheck(cellSlot(court.id, hour)) && isSlotSelected(cellSlot(court.id, hour)!)"
                      class="canva-cal-grid-cell-label"
                    >{{ t('owner.slotSelected') }}</span>
                    <span
                      v-if="slotBookingEquipmentLines(cellSlot(court.id, hour)).length"
                      class="canva-cal-grid-cell-sub canva-cal-grid-equip"
                    >{{ slotBookingEquipmentLines(cellSlot(court.id, hour)).join(' · ') }}</span>
                    <span
                      v-if="slotCoachBadge(cellSlot(court.id, hour))"
                      class="canva-slot-coach-chip"
                    >{{ slotCoachBadge(cellSlot(court.id, hour)) }}</span>
                    <span
                      v-if="slotPaymentBadge(cellSlot(court.id, hour))"
                      class="canva-slot-pay-chip"
                      :class="slotPaymentBadgeClass(cellSlot(court.id, hour))"
                    >{{ slotPaymentBadge(cellSlot(court.id, hour)) }}</span>
                    <span v-if="slotNoteLine(cellSlot(court.id, hour))" class="canva-cal-grid-cell-sub canva-cal-grid-note-line">{{ slotNoteLine(cellSlot(court.id, hour)) }}</span>
                  </span>
                  <span
                    v-if="gridSlotShowsSelectCheck(cellSlot(court.id, hour))"
                    class="canva-cal-grid-check"
                    :class="isSlotSelected(cellSlot(court.id, hour)!) ? 'canva-cal-grid-check-on' : ''"
                    aria-hidden="true"
                  />
                </button>
              </template>
            </div>
          </div>
          <button
            v-if="calendarView === 'today' && hours.length"
            type="button"
            class="canva-cal-booked-select-toggle canva-cal-booked-select-toggle-below"
            :class="bookedSelectMode ? 'canva-cal-booked-select-toggle-on' : ''"
            :aria-pressed="bookedSelectMode"
            @click="toggleBookedSelectMode"
          >
            {{ bookedSelectMode ? t('owner.selectionBar.bookedSelectDone') : t('owner.selectionBar.bookedSelect') }}
          </button>
        </div>
        <aside class="canva-cal-side" :aria-label="t('owner.currentBooking')">
          <template v-if="panelSlot">
            <h3 class="canva-cal-side-title">
              {{ slotCourtName(panelSlot) }} — <bdi dir="ltr" class="tabular-nums">{{ formatTimeLabel(panelSlot.startTime) }}</bdi>
            </h3>
            <span class="canva-cal-side-tag" :class="`canva-cal-side-tag-${String(panelSlot.displayStatus || 'FREE').toLowerCase()}`">{{ statusLabel(panelSlot.displayStatus) }}</span>
            <template v-if="panelSlot.displayStatus !== 'FREE'">
              <div class="canva-cal-side-kv">
                <span>{{ t('owner.guestLabel') }}</span>
                <b>{{ slotGuestLine(panelSlot) || '—' }}</b>
              </div>
              <div class="canva-cal-side-kv">
                <span>{{ t('owner.guestMobile') }}</span>
                <bdi dir="ltr" class="tabular-nums">{{ activeBooking(panelSlot)?.guestMobile ? formatPhone(activeBooking(panelSlot)?.guestMobile) : '—' }}</bdi>
              </div>
              <div v-if="slotNoteLine(panelSlot)" class="canva-cal-side-note">{{ slotNoteLine(panelSlot) }}</div>
              <div v-if="slotBookingEquipmentLines(panelSlot).length" class="canva-cal-side-kv">
                <span>{{ t('owner.equipments') }}</span>
                <span class="max-w-[60%] text-start font-bold text-brand-navy">{{ slotBookingEquipmentLines(panelSlot).join('، ') }}</span>
              </div>
            </template>
          </template>
        </aside>
        </div>
      </div>
    </section>

    <Teleport to="body">
      <div
        v-if="showOwnerSelectionBar"
        ref="selectionBarRef"
        class="canva-selection-bar canva-selection-bar-owner-cal"
        :class="selectionBarDetailsOpen ? 'canva-selection-bar-expanded' : 'canva-selection-bar-compact'"
        role="region"
        :aria-label="t('owner.selectionBar.title')"
      >
        <div class="canva-selection-bar-inner">
          <div class="min-w-0 flex-1">
            <div class="canva-selection-bar-head flex items-start justify-between gap-2">
              <p class="text-xs font-bold text-brand-gray-600">
                {{ t('owner.selectionBar.title') }}
                <span class="tabular-nums text-brand-navy">({{ selectedSlotIds.length }})</span>
              </p>
              <button
                type="button"
                class="canva-selection-bar-details-toggle shrink-0 text-[11px] font-bold text-brand-primary min-[431px]:hidden"
                :aria-expanded="selectionBarDetailsOpen"
                @click="selectionBarDetailsOpen = !selectionBarDetailsOpen"
              >
                {{ selectionBarDetailsOpen ? t('owner.selectionBar.hideDetails') : t('owner.selectionBar.showDetails') }}
              </button>
            </div>
            <p v-if="!selectionBarDetailsOpen" class="mt-1 text-start text-[11px] leading-relaxed text-brand-gray-600 min-[431px]:hidden">
              {{ t('owner.selectionBar.tapMoreSlotsHint') }}
            </p>
            <p v-if="selectionBarDetailsOpen && selectionCourtsLabel" class="mt-0.5 truncate text-start text-sm font-bold text-brand-navy">
              <bdi>{{ selectionCourtsLabel }}</bdi><span class="px-1 text-brand-gray-500" aria-hidden="true">·</span><bdi>{{ formattedDate }}</bdi>
            </p>
            <div v-show="selectionBarDetailsOpen" class="canva-selection-bar-chips">
              <span
                v-for="slot in selectedSlotsFull"
                :key="slot.id"
                class="canva-selection-bar-chip"
              >
                {{ slotCourtName(slot) }}
                <bdi dir="ltr" class="tabular-nums">{{ formatTimeLabel(slot.startTime) }}</bdi>
              </span>
            </div>
            <div
              v-if="selectionHasUnavailableSlot || actionError"
              id="owner-cal-selection-error"
              class="canva-selection-bar-error"
              role="alert"
            >
              <p v-if="selectionBarMixedOccupied">{{ t('owner.selectionBar.mixedBlockBooked') }}</p>
              <p v-else-if="selectionHasUnavailableSlot">{{ t('booking.errors.slotNotAvailable') }}</p>
              <p v-if="actionError && !selectionHasUnavailableSlot">{{ actionError }}</p>
            </div>
          </div>
          <div class="canva-selection-bar-actions">
            <button
              v-if="selectionBarBlockedUnblock"
              type="button"
              class="canva-selection-bar-btn-primary"
              :disabled="saving || selectionBarMixedOccupied"
              @click="openSelectionUnblock"
            >
              {{ t('owner.unblock') }}
            </button>
            <button
              v-else-if="selectionBarBookedBlock"
              type="button"
              class="canva-selection-bar-btn-primary"
              :disabled="saving || selectionBarMixedOccupied"
              @click="openSelectionBlock"
            >
              {{ t('owner.block') }}
            </button>
            <button
              v-else-if="canSelectionCancel"
              type="button"
              class="canva-selection-bar-btn-primary"
              :disabled="saving"
              @click="openSelectionCancel"
            >
              {{ t('owner.cancelBooking') }}
            </button>
            <button
              v-else-if="!canSelectionCancel"
              type="button"
              class="canva-selection-bar-btn-primary"
              :aria-describedby="selectionHasUnavailableSlot || actionError ? 'owner-cal-selection-error' : undefined"
              @click="openSelectionReserve"
            >
              {{ t('owner.reserve') }}
            </button>
            <button
              v-if="!selectionBarBookedBlock && !selectionBarBlockedUnblock && !canSelectionCancel"
              type="button"
              class="canva-selection-bar-btn-secondary"
              :disabled="!canBatchBlock"
              @click="openSelectionBlock"
            >
              {{ t('owner.block') }}
            </button>
            <button
              type="button"
              class="canva-selection-bar-btn-ghost"
              @click="bookedSelectMode ? exitBookedSelectMode() : clearFreeMultiSelection()"
            >
              {{ t('owner.selectionBar.clear') }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <OwnerLegalFooter />

    <AppModal
      :open="Boolean(seasonDeleteTarget)"
      patterned
      close-icon
      :title="t('owner.seasonTabDeleteTitle')"
      max-width-class="max-w-md"
      @close="closeSeasonDelete"
    >
      <p class="text-start text-sm leading-7 text-brand-navy">
        {{ t('owner.seasonTabDeleteBody') }}
      </p>
      <p v-if="seasonDeleteTarget" class="mt-2 text-start text-sm font-bold text-brand-navy">
        {{ seasonDeleteTarget.guestLabel || formatGuestDisplayName(seasonDeleteTarget.guestName, seasonDeleteTarget.guestFamily) }}
      </p>
      <p v-if="seasonDeleteError" class="venus-alert-error mt-3 text-start text-xs">{{ seasonDeleteError }}</p>
      <div class="mt-5 flex flex-col gap-2 sm:flex-row-reverse">
        <button
          type="button"
          class="canva-gate-btn-primary flex-1"
          :disabled="seasonDeletePending"
          @click="confirmSeasonDelete"
        >
          {{ seasonDeletePending ? t('common.loading') : t('owner.seasonTabDelete') }}
        </button>
        <button type="button" class="canva-gate-btn-secondary flex-1" :disabled="seasonDeletePending" @click="closeSeasonDelete">
          {{ t('common.cancel') }}
        </button>
      </div>
    </AppModal>

    <AppModal
      :open="showDatePicker"
      patterned
      close-icon
      max-width-class="canva-phone-shell canva-owner-date-modal max-w-sm"
      @close="showDatePicker = false"
    >
      <div class="canva-owner-date-body">
        <AppJalaliCalendar
          v-model="date"
          variant="owner"
          :day-marks="occupancyMarks"
          @select="onDatePicked"
          @view-change="onDatePickerViewChange"
        />
      </div>
    </AppModal>

    <AppModal
      :open="showMenu"
      :patterned="activePanel !== 'reserve'"
      :popup-redesign="activePanel === 'reserve'"
      :redesign-wide="activePanel === 'reserve'"
      :redesign-tall="activePanel === 'reserve'"
      :show-back="activePanel === 'reserve'"
      sheet
      :title="activePanel === 'reserve' ? reserveMenuLabel() : slotModalTitle"
      :hide-title-bar="activePanel === 'payConfirm'"
      :aria-label="activePanel === 'reserve' ? reserveMenuLabel() : slotModalTitle"
      max-width-class="canva-owner-slot-modal"
      @close="closeMenu"
      @back="backToMenu"
    >
      <div class="venus-modal-shell min-h-0 flex-1">
        <div v-if="activePanel === 'detail'" class="venus-modal-panel !border-0">
          <div class="venus-modal-panel-body !pt-1">
            <template v-if="showBlockedDetailPanel">
              <div
                v-if="canUnblockBlockSeries"
                class="mb-3 border border-[rgba(44,44,42,.08)] bg-[#f3e9d3] px-3 py-3 text-start"
              >
                <p class="text-sm font-bold text-brand-navy">
                  <template v-if="blockSeriesSummaryPending && !blockSeriesSummary">
                    {{ t('common.loading') }}
                  </template>
                  <template v-else>
                    {{ t('owner.blockSeriesLabel', { count: formatNumber(blockSeriesSummary?.count || 0) }) }}
                  </template>
                </p>
                <p v-if="blockSeriesRangeLabel()" class="mt-1 text-xs font-bold text-brand-navy/80">
                  {{ blockSeriesRangeLabel() }}
                </p>
              </div>

              <div class="canva-detail-row">
                <span class="text-brand-gray-500">{{ t('owner.guestLabel') }}</span>
                <span class="max-w-[60%] text-start font-bold text-brand-navy">{{ slotGuestName() || t('owner.slotBlockedLabel') }}</span>
              </div>
              <div class="canva-detail-row">
                <span class="text-brand-gray-500">{{ t('owner.guestMobile') }}</span>
                <bdi dir="ltr" class="font-bold tabular-nums text-brand-navy">{{ activeBooking(selectedSlotFull)?.guestMobile ? formatPhone(activeBooking(selectedSlotFull)?.guestMobile) : '—' }}</bdi>
              </div>
              <div v-if="slotNoteLine(selectedSlotFull)" class="canva-detail-row border-b-0">
                <span class="text-brand-gray-500">{{ t('owner.noteLabel') }}</span>
                <span class="max-w-[60%] whitespace-pre-line text-start font-bold text-brand-navy">{{ slotNoteLine(selectedSlotFull) }}</span>
              </div>

              <div v-if="showBlockedUnblockChecks" class="mt-3 space-y-2">
                <label
                  v-for="slot in blockedSiblingSlots"
                  :key="slot.id"
                  class="flex flex-wrap items-center justify-start gap-x-2 gap-y-1 bg-[#eceae6] px-3 py-2.5 text-start text-xs font-bold text-brand-navy"
                  style="border-radius: var(--sz-canva-radius);"
                >
                  <input
                    type="checkbox"
                    class="canva-settings-checkbox"
                    :checked="isSlotSelected(slot)"
                    @change="toggleBlockedSlot(slot)"
                  >
                  <span class="min-w-0 truncate">{{ slotRowGuestName(slot) || t('owner.slotBlockedLabel') }}</span>
                  <bdi dir="ltr" class="shrink-0 tabular-nums">{{ formatTimeRange(slot.startTime, slot.endTime) }}</bdi>
                  <span class="shrink-0">{{ formatDayNumber(slot.date || date) }} {{ formatMonth(slot.date || date) }}</span>
                  <span class="min-w-0 truncate">{{ slotCourtName(slot) }}</span>
                </label>
              </div>

              <p v-if="actionError" class="venus-alert-error mt-3">{{ actionError }}</p>
              <button
                v-if="canUnblockBlockSeries"
                type="button"
                class="canva-detail-cancel mt-3 w-full"
                @click="openFutureUnblockForm"
              >
                {{ t('owner.unblockFromHere') }}
              </button>
              <button
                v-if="canUnblockBlockSeries"
                type="button"
                class="canva-detail-cancel mt-2 w-full"
                @click="openSeriesUnblockForm"
              >
                {{ t('owner.unblockSeries') }}
              </button>
              <div class="canva-detail-actions">
                <button type="button" class="canva-detail-cancel" :disabled="!slotsForUnblock().length" @click="openUnblockForm">
                  {{ t('owner.unblock') }}
                </button>
                <button type="button" class="canva-detail-note" @click="openAdvancedBlockUnblock">
                  {{ t('owner.unblockAdvanced') }}
                </button>
              </div>
            </template>

            <template v-else>
            <div
              v-if="canCancelSeries"
              class="mb-3 border border-[rgba(44,44,42,.08)] bg-[#f3e9d3] px-3 py-3 text-start"
            >
              <p class="text-sm font-bold text-brand-navy">
                <template v-if="seriesSummaryPending && !seriesSummary">
                  {{ t('common.loading') }}
                </template>
                <template v-else-if="seriesSummary?.kind === 'package'">
                  {{ t('owner.packageSeriesLabel', { count: formatNumber(seriesSummary.count) }) }}
                </template>
                <template v-else>
                  {{ t('owner.seasonSeriesLabel', { count: formatNumber(seriesSummary?.count || 0) }) }}
                </template>
              </p>
              <p v-if="seriesRangeLabel()" class="mt-1 text-xs font-bold text-brand-navy/80">
                {{ seriesRangeLabel() }}
              </p>
              <div v-if="canEditSeasonRange && !seasonRangeEditing" class="mt-3">
                <button
                  type="button"
                  class="canva-detail-note w-full"
                  @click="openSeasonRangeEditor"
                >
                  {{ t('owner.seasonRangeEdit') }}
                </button>
              </div>
              <div v-if="canEditSeasonRange && seasonRangeEditing" class="mt-3 space-y-3">
                <p class="text-xs font-bold text-brand-gray-600">{{ t('owner.seasonFinishLabel') }}</p>
                <AppJalaliCalendar
                  v-model="seasonRangeFinish"
                  :min-date="seriesSummary?.startDate || undefined"
                />
                <p
                  v-if="seasonRangePreview && seasonRangePreview.action !== 'noop'"
                  class="text-start text-xs font-bold text-brand-navy"
                >
                  <template v-if="seasonRangePreview.action === 'extend'">
                    {{ t('owner.seasonRangePreviewExtend', {
                      count: formatNumber(seasonRangePreview.createCount || 0),
                      skipped: formatNumber(seasonRangePreview.skipCount || 0),
                    }) }}
                  </template>
                  <template v-else>
                    {{ t('owner.seasonRangePreviewShorten', {
                      count: formatNumber(seasonRangePreview.cancelCount || 0),
                    }) }}
                  </template>
                </p>
                <div class="flex flex-wrap gap-2">
                  <button
                    type="button"
                    class="canva-detail-paid flex-1"
                    :disabled="saving || !seasonRangeDirty"
                    @click="previewOrApplySeasonRange"
                  >
                    {{ saving ? t('common.loading') : seasonRangeApplyLabel() }}
                  </button>
                  <button
                    type="button"
                    class="canva-detail-note"
                    :disabled="saving"
                    @click="closeSeasonRangeEditor"
                  >
                    {{ t('common.cancel') }}
                  </button>
                </div>
              </div>
            </div>

            <div class="canva-detail-row">
              <span class="text-brand-gray-500">{{ t('owner.guestLabel') }}</span>
              <span class="max-w-[60%] text-start font-bold text-brand-navy">{{ slotGuestName() || '—' }}</span>
            </div>
            <div class="canva-detail-row">
              <span class="text-brand-gray-500">{{ t('owner.guestMobile') }}</span>
              <bdi dir="ltr" class="font-bold tabular-nums text-brand-navy">{{ activeBooking(selectedSlotFull)?.guestMobile ? formatPhone(activeBooking(selectedSlotFull)?.guestMobile) : '—' }}</bdi>
            </div>
            <div v-if="bookingSourceLabel(activeBooking(selectedSlotFull)?.source)" class="canva-detail-row">
              <span class="text-brand-gray-500">{{ t('owner.bookingSourceLabel') }}</span>
              <span class="max-w-[60%] text-start font-bold text-brand-navy">{{ bookingSourceLabel(activeBooking(selectedSlotFull)?.source) }}</span>
            </div>
            <div v-if="!pilotNoCoach" class="canva-detail-row">
              <span class="text-brand-gray-500">{{ t('owner.coachLabel') }}</span>
              <span class="max-w-[60%] text-start font-bold text-brand-navy">{{ detailCoachLabel() }}</span>
            </div>
            <div class="canva-detail-row">
              <span class="text-brand-gray-500">{{ t('owner.financeTable.income') }}</span>
              <span class="font-bold tabular-nums text-brand-navy">{{ formatCurrency(detailBookingAmount(selectedSlotFull)) }}</span>
            </div>
            <div class="canva-detail-row" :class="{ 'border-b-0': !slotNoteLine(selectedSlotFull) && !slotBookingEquipmentLines(selectedSlotFull).length }">
              <span class="text-brand-gray-500">{{ t('owner.paymentStatusLabel') }}</span>
              <span class="font-bold text-brand-navy">
                {{ slotPaymentStatus(selectedSlotFull) ? t(`booking.paymentStatus.${slotPaymentStatus(selectedSlotFull)}`) : '—' }}
              </span>
            </div>
            <div
              v-if="slotBookingEquipmentLines(selectedSlotFull).length"
              class="canva-detail-row"
              :class="{ 'border-b-0': !slotNoteLine(selectedSlotFull) }"
            >
              <span class="text-brand-gray-500">{{ t('owner.equipments') }}</span>
              <span class="max-w-[60%] text-start font-bold text-brand-navy">{{ slotBookingEquipmentLines(selectedSlotFull).join('، ') }}</span>
            </div>
            <div v-if="slotNoteLine(selectedSlotFull)" class="canva-detail-row border-b-0">
              <span class="text-brand-gray-500">{{ t('owner.noteLabel') }}</span>
              <span class="max-w-[60%] whitespace-pre-line text-start font-bold text-brand-navy">{{ slotNoteLine(selectedSlotFull) }}</span>
            </div>

            <div v-if="showBookedCancelChecks" class="mt-3 space-y-2">
              <label
                v-for="slot in bookedSiblingSlots"
                :key="slot.id"
                class="flex flex-wrap items-center justify-start gap-x-2 gap-y-1 bg-[#eceae6] px-3 py-2.5 text-start text-xs font-bold text-brand-navy"
                style="border-radius: var(--sz-canva-radius);"
              >
                <input
                  type="checkbox"
                  class="canva-settings-checkbox"
                  :checked="isSlotSelected(slot)"
                  @change="toggleBookedSlot(slot)"
                >
                <span class="min-w-0 truncate">{{ slotRowGuestName(slot) }}</span>
                <bdi dir="ltr" class="shrink-0 tabular-nums">{{ formatTimeRange(slot.startTime, slot.endTime) }}</bdi>
                <span class="shrink-0">{{ formatDayNumber(slot.date || date) }} {{ formatMonth(slot.date || date) }}</span>
                <span class="min-w-0 truncate">{{ slotCourtName(slot) }}</span>
              </label>
            </div>

            <p v-if="actionError" class="venus-alert-error mt-3">{{ actionError }}</p>
            <button
              v-if="canCancelSeries"
              type="button"
              class="canva-detail-cancel mt-3 w-full"
              @click="openSeriesCancelForm"
            >
              {{ t('owner.cancelSeason') }}
            </button>
            <!-- Desk cash collection on this sheet — online-pending walk-ins stay unpaid until marked -->
            <button
              v-if="canMarkPaid()"
              type="button"
              class="canva-detail-paid"
              :disabled="saving"
              @click="doMarkPaid"
            >
              {{ saving ? t('common.loading') : t('owner.markPaidCash') }}
            </button>
            <button
              v-if="canMarkUnpaid()"
              type="button"
              class="canva-detail-unpaid"
              :disabled="saving"
              @click="doMarkUnpaid"
            >
              {{ saving ? t('common.loading') : t('owner.markUnpaid') }}
            </button>
            <button
              v-if="canSeriesMarkPaid"
              type="button"
              class="canva-detail-paid !mt-3"
              :disabled="saving"
              @click="doSeriesPayment('PAID')"
            >
              {{ saving ? t('common.loading') : seriesPayLabel('PAID') }}
            </button>
            <button
              v-if="canSeriesMarkUnpaid"
              type="button"
              class="canva-detail-unpaid"
              :disabled="saving"
              @click="doSeriesPayment('PAY_AT_CLUB')"
            >
              {{ saving ? t('common.loading') : seriesPayLabel('PAY_AT_CLUB') }}
            </button>
            <div class="canva-detail-actions">
              <button type="button" class="canva-detail-cancel" :disabled="!slotsForCancel().length" @click="openCancelForm">
                {{ t('owner.cancelBooking') }}
              </button>
              <button type="button" class="canva-detail-note" @click="openCommentsForm">
                <AppIcon v-if="!slotNoteLine(selectedSlotFull)" name="add" size="sm" />
                {{ slotNoteLine(selectedSlotFull) ? t('owner.editNote') : t('owner.addNote') }}
              </button>
            </div>
            </template>
          </div>
        </div>

        <div v-if="activePanel === 'unblock'" class="venus-modal-panel">
          <div class="venus-modal-panel-header">
            <AppBackButton class="canva-sheet-back-pos" @click="backToMenu" />
            <h3 class="mt-1 text-start font-bold text-brand-navy">{{ t('owner.unblock') }}</h3>
          </div>
          <div class="venus-modal-panel-body venus-form-stack">
            <AppFormField :label="t('owner.guestName')">
              <input v-model="form.guestName" class="neo-input" readonly aria-readonly="true">
            </AppFormField>
            <AppFormField :label="t('owner.guestFamily')">
              <input v-model="form.guestFamily" class="neo-input" readonly>
            </AppFormField>
            <AppFormField :label="t('owner.guestMobile')">
              <input v-model="form.guestMobile" dir="ltr" class="neo-input tabular-nums" readonly>
            </AppFormField>
            <p v-if="unblockSeries" class="text-start text-sm font-bold text-brand-navy">{{ t('owner.unblockSeriesHint') }}</p>
            <p v-else-if="unblockFuture" class="text-start text-sm font-bold text-brand-navy">{{ t('owner.unblockFutureHint') }}</p>
            <template v-else>
              <p class="text-start text-xs font-bold text-brand-gray-600">{{ t('owner.unblockedSessions') }}</p>
              <ul class="space-y-1 text-start text-sm font-bold text-brand-gray-600">
                <li v-for="slot in (blockedSiblingSlots.length > 1 ? blockedSiblingSlots : slotsForUnblock())" :key="slot.id">
                  <label class="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      class="h-4 w-4 accent-brand-primary"
                      :checked="isSlotSelected(slot)"
                      @change="toggleBlockedSlot(slot)"
                    >
                    <span>
                      {{ formatWeekday(slot.date || date, 'long') }} {{ formatDayNumber(slot.date || date) }} {{ formatMonth(slot.date || date) }}
                      · <bdi dir="ltr">{{ formatTimeLabel(slot.startTime) }}</bdi>
                      <template v-if="blockedSiblingSlots.length > 1"> · {{ slotCourtName(slot) }}</template>
                    </span>
                  </label>
                </li>
              </ul>
            </template>
          </div>
          <div class="venus-modal-footer space-y-2">
            <p v-if="actionError" class="venus-alert-error">{{ actionError }}</p>
            <button
              type="button"
              class="canva-sheet-submit"
              :disabled="saving || (!unblockSeries && !unblockFuture && !slotsForUnblock().length)"
              @click="doUnblockScoped"
            >
              {{
                unblockSeries
                  ? t('owner.unblockSeries')
                  : (unblockFuture ? t('owner.unblockFromHere') : t('owner.unblock'))
              }}
            </button>
          </div>
        </div>

        <div v-if="activePanel === 'external'" class="venus-modal-panel !border-0">
          <div class="venus-modal-panel-body !pt-1">
            <p class="mb-3 text-start text-sm leading-6 text-brand-navy/80">
              {{ isExternalUncertain(selectedSlotFull) ? t('owner.externalUncertainHint') : t('owner.externalBookingHint') }}
            </p>
            <div
              v-for="detail in externalSourceDetails(selectedSlotFull)"
              :key="detail.source"
              class="canva-detail-row"
            >
              <span class="text-brand-gray-500">{{ t('owner.bookingSourceLabel') }}</span>
              <span class="max-w-[60%] text-start font-bold text-brand-navy">
                {{ detail.externalClubTitle ? `${detail.siteLabel} — ${detail.externalClubTitle}` : detail.siteLabel }}
              </span>
            </div>
            <div class="canva-detail-row">
              <span class="text-brand-gray-500">{{ t('owner.manualOverrideExternalState') }}</span>
              <span class="font-bold text-brand-navy">{{ externalStateLabel(selectedSlotFull) || t('owner.manualOverrideExternalFree') }}</span>
            </div>
            <div v-if="isManuallyReleased(selectedSlotFull) || isManuallyBlocked(selectedSlotFull)" class="canva-detail-row">
              <span class="text-brand-gray-500">{{ t('owner.manualOverrideLabel') }}</span>
              <span class="font-bold text-brand-navy">
                {{ isManuallyReleased(selectedSlotFull) ? t('owner.manualOverrideReleased') : t('owner.manualOverrideBlocked') }}
              </span>
            </div>
            <div class="canva-detail-row border-b-0">
              <span class="text-brand-gray-500">{{ t('owner.manualOverrideFinalState') }}</span>
              <span class="font-bold text-brand-navy">
                {{ isManuallyReleased(selectedSlotFull) || (!isManuallyBlocked(selectedSlotFull) && !isExternalOnlyOccupied(selectedSlotFull) && !isExternalUncertain(selectedSlotFull))
                  ? t('owner.manualOverrideFinalAvailable')
                  : t('owner.manualOverrideFinalBlocked') }}
              </span>
            </div>
            <p v-if="!isManuallyBlocked(selectedSlotFull)" class="mt-3 text-start text-xs font-medium text-brand-gray-600">
              {{ t('owner.externalBookingReserveHint') }}
            </p>
            <div class="venus-form-stack mt-3">
              <AppFormField :label="t('owner.comments')" field-id="owner-external-note">
                <textarea
                  id="owner-external-note"
                  v-model="form.comments"
                  class="neo-textarea"
                  rows="3"
                  :placeholder="t('owner.externalBookingNoteHint')"
                />
              </AppFormField>
              <p class="text-start text-xs text-brand-gray-600">{{ t('owner.externalBookingNoteHint') }}</p>
            </div>
            <p v-if="actionError" class="venus-alert-error mt-3">{{ actionError }}</p>
            <button
              v-if="externalOverlayEnabled && !isManuallyReleased(selectedSlotFull) && !isManuallyBlocked(selectedSlotFull) && (isExternalOnlyOccupied(selectedSlotFull) || isExternalUncertain(selectedSlotFull))"
              type="button"
              class="canva-gate-btn-primary mt-4"
              :disabled="saving"
              @click="doCreateManualOverride('RELEASE')"
            >
              {{ saving ? t('common.loading') : t('owner.manualOverrideReleaseAction') }}
            </button>
            <button
              v-if="externalOverlayEnabled && (isManuallyReleased(selectedSlotFull) || isManuallyBlocked(selectedSlotFull))"
              type="button"
              class="canva-gate-btn-primary mt-4"
              :disabled="saving"
              @click="doRemoveManualOverride"
            >
              {{ saving ? t('common.loading') : t('owner.manualOverrideRestoreAction') }}
            </button>
            <button
              v-if="!isManuallyBlocked(selectedSlotFull)"
              type="button"
              class="canva-gate-btn-secondary mt-2"
              @click="openExternalReserve"
            >
              {{ t('owner.externalBookingReserve') }}
            </button>
            <button
              type="button"
              class="canva-gate-btn-secondary mt-2"
              :disabled="saving || (!form.comments.trim() && !externalOwnerNote(selectedSlotFull))"
              @click="doSaveExternalNote"
            >
              {{ saving ? t('common.loading') : t('owner.confirmNote') }}
            </button>
            <button
              v-if="externalOwnerNote(selectedSlotFull)"
              type="button"
              class="canva-gate-btn-secondary mt-2"
              :disabled="saving"
              @click="doDeleteNote(doSaveExternalNote)"
            >
              {{ t('owner.deleteNote') }}
            </button>
            <button type="button" class="canva-gate-btn-secondary mt-2" @click="closeMenu">
              {{ t('common.close') }}
            </button>
          </div>
        </div>

        <div v-if="activePanel === 'cancel'" class="venus-modal-panel">
          <div class="venus-modal-panel-header">
            <AppBackButton class="canva-sheet-back-pos" @click="backToMenu" />
            <h3 class="mt-1 text-start font-bold text-brand-navy">{{ t('owner.cancel') }}</h3>
          </div>
          <div class="venus-modal-panel-body venus-form-stack">
            <AppFormField :label="t('owner.guestName')">
              <input v-model="form.guestName" class="neo-input" readonly aria-readonly="true">
            </AppFormField>
            <AppFormField :label="t('owner.guestFamily')">
              <input v-model="form.guestFamily" class="neo-input" readonly>
            </AppFormField>
            <AppFormField :label="t('owner.guestMobile')">
              <input v-model="form.guestMobile" dir="ltr" class="neo-input tabular-nums" readonly>
            </AppFormField>
            <p v-if="cancelSeries" class="text-start text-sm font-bold text-brand-navy">{{ t('owner.cancelSeasonHint') }}</p>
            <template v-else>
              <p class="text-start text-xs font-bold text-brand-gray-600">{{ t('owner.cancelledSessions') }}</p>
              <ul class="space-y-1 text-start text-sm font-bold text-brand-gray-600">
                <li v-for="slot in slotsForCancel()" :key="slot.id">
                  <label class="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      class="h-4 w-4 accent-brand-primary"
                      :checked="!cancelExcludedIds.includes(slot.id)"
                      @change="toggleCancelSlot(slot.id)"
                    >
                    <span>
                      {{ formatWeekday(slot.date || date, 'long') }} {{ formatDayNumber(slot.date || date) }} {{ formatMonth(slot.date || date) }}
                      · <bdi dir="ltr">{{ formatTimeLabel(slot.startTime) }}</bdi>
                    </span>
                  </label>
                </li>
              </ul>
            </template>
            <p class="text-start text-xs text-brand-gray-600">{{ t(cancelMoneyNoteKey) }}</p>
            <AppFormField :label="t('owner.cancelReasonPlaceholder')">
              <select v-model="cancelReason" class="neo-select">
                <option value="">{{ t('owner.cancelReasonPlaceholder') }}</option>
                <option v-for="reason in cancelReasons" :key="reason" :value="reason">{{ t(`owner.cancelReasons.${reason}`) }}</option>
              </select>
            </AppFormField>
          </div>
          <div class="venus-modal-footer space-y-2">
            <p v-if="actionError" class="venus-alert-error">{{ actionError }}</p>
            <button type="button" class="canva-sheet-submit" :disabled="!cancelReason || saving || (cancelSeries ? !canCancelSeries : !cancelCheckedSlots().length)" @click="doCancel">{{ cancelSeries ? t('owner.cancelSeason') : t('owner.cancelBooking') }}</button>
          </div>
        </div>

        <div v-if="activePanel === 'reserve'" class="venus-modal-panel !border-0">
          <div class="venus-modal-panel-header !border-0 !pb-1 !pt-2">
            <div v-if="isNewReservation()" class="canva-reserve-head-links">
              <button
                v-if="selectedSlotIds.length || slotsForReserve().length > 1"
                type="button"
                class="canva-reserve-head-link"
                @click="returnToGridMultiSelect"
              >
                <AppIcon name="add" size="sm" />
                {{ t('owner.selectionBar.addMoreSlots') }}
              </button>
              <button
                v-if="canShowSeasonReserve()"
                type="button"
                class="canva-reserve-head-link"
                data-owner-reserve-season
                :disabled="saving"
                @click="openSeasonReserveButton"
              >
                {{ t('owner.seasonReserve') }}
              </button>
              <button
                v-if="canShowPackageReserve()"
                type="button"
                class="canva-reserve-head-link"
                :disabled="saving"
                @click="openPackageForm"
              >
                {{ t('owner.packageReserve') }}
              </button>
              <button type="button" class="canva-reserve-head-link" @click="openBlockFromReserve">
                <AppIcon name="block" size="sm" />
                {{ t('owner.blockThisHour') }}
              </button>
              <button type="button" class="canva-reserve-head-link" @click="openNoteFromReserve">
                <AppIcon name="add" size="sm" />
                {{ t('owner.addNote') }}
              </button>
            </div>
            <div v-if="slotsForReserve().length" class="popup-redesign-summary popup-redesign-reserve-summary">
              <div class="popup-redesign-summary-dt" aria-hidden="true">
                <b>{{ formatNumber(isoToJalaali(date).jd) }}</b>
                <small>{{ PERSIAN_MONTHS[isoToJalaali(date).jm - 1] }}</small>
              </div>
              <div class="popup-redesign-summary-tx">
                <b>{{ reserveSummaryTitle }}</b>
                <small><bdi dir="ltr" class="tabular-nums">{{ reserveSummaryTime }}</bdi></small>
              </div>
            </div>
          </div>
          <form class="venus-modal-panel-body venus-form-stack !pt-1" @submit.prevent="isNewReservation() ? openPayConfirm() : doReserve()">
            <div class="grid gap-3 sm:grid-cols-2">
              <AppFormField :label="t('owner.guestName')" required field-id="owner-reserve-guest-name">
                <div class="relative">
                  <input
                    id="owner-reserve-guest-name"
                    ref="guestNameInput"
                    v-model="form.guestName"
                    class="neo-input"
                    autocomplete="given-name"
                    required
                    :aria-required="true"
                    :aria-expanded="guestSearchOpen && guestSearchSource === 'name'"
                    aria-autocomplete="list"
                    aria-controls="owner-reserve-guest-suggestions-name"
                    @input="onGuestNameFieldInput"
                    @focus="onGuestNameFieldInput"
                    @blur="closeGuestSearchSoon"
                  >
                  <OwnerGuestSearchDropdown
                    list-id="owner-reserve-guest-suggestions-name"
                    :open="guestSearchOpen && guestSearchSource === 'name'"
                    :pending="guestSearchPending"
                    :suggestions="guestSuggestions"
                    @select="selectGuestSuggestion"
                  />
                </div>
              </AppFormField>
              <AppFormField :label="t('owner.guestFamily')" field-id="owner-reserve-guest-family">
                <input
                  id="owner-reserve-guest-family"
                  ref="guestFamilyInput"
                  v-model="form.guestFamily"
                  class="neo-input"
                  autocomplete="family-name"
                >
              </AppFormField>
            </div>
            <AppFormField :label="t('owner.guestMobile')" required field-id="owner-reserve-guest-mobile">
              <div class="relative">
                <input
                  id="owner-reserve-guest-mobile"
                  ref="guestMobileInput"
                  v-model="form.guestMobile"
                  dir="ltr"
                  class="neo-input tabular-nums"
                  autocomplete="tel"
                  inputmode="tel"
                  required
                  :aria-required="true"
                  :aria-expanded="guestSearchOpen && guestSearchSource === 'mobile'"
                  aria-autocomplete="list"
                  aria-controls="owner-reserve-guest-suggestions-mobile"
                  placeholder="۰۹xxxxxxxxx"
                  @input="onGuestMobileInput"
                  @focus="onGuestMobileInput"
                  @blur="closeGuestSearchSoon"
                >
                <OwnerGuestSearchDropdown
                  list-id="owner-reserve-guest-suggestions-mobile"
                  :open="guestSearchOpen && guestSearchSource === 'mobile'"
                  :pending="guestSearchPending"
                  :suggestions="guestSuggestions"
                  @select="selectGuestSuggestion"
                />
              </div>
            </AppFormField>

            <div v-if="!pilotNoCoach">
              <p class="popup-redesign-lbl">{{ t('owner.sessionType') }}</p>
              <div class="popup-redesign-seg" role="radiogroup" :aria-label="t('owner.sessionType')">
                <button
                  type="button"
                  role="radio"
                  :aria-checked="sessionType === 'free'"
                  :class="{ 'is-on': sessionType === 'free' }"
                  @click="sessionType = 'free'"
                >{{ t('owner.sessionTypeFree') }}</button>
                <button
                  type="button"
                  role="radio"
                  :aria-checked="sessionType === 'coach'"
                  :class="{ 'is-on': sessionType === 'coach' }"
                  @click="sessionType = 'coach'"
                >{{ t('owner.sessionTypeCoach') }}</button>
              </div>
              <AppFormField
                v-if="sessionType === 'coach'"
                class="mt-3"
                :label="t('owner.coachLabel')"
                field-id="owner-reserve-coach"
              >
                <select
                  id="owner-reserve-coach"
                  v-model="form.coachId"
                  class="neo-select"
                >
                  <option value="">{{ t('owner.coachPlaceholder') }}</option>
                  <option v-for="coach in clubCoaches" :key="coach.id" :value="coach.id">
                    {{ localizedField(coach, 'nameFa', 'nameEn') }}
                  </option>
                </select>
                <p v-if="!clubCoaches.length" class="mt-1 text-xs text-brand-primary">
                  {{ t('owner.sessionTypeCoachEmpty') }}
                </p>
                <p v-else-if="!form.coachId" class="mt-1 text-xs text-brand-gray-500">
                  {{ t('owner.sessionTypeCoachRequired') }}
                </p>
              </AppFormField>
            </div>

            <div>
              <p class="mb-1 text-xs font-bold text-brand-gray-600">{{ t('owner.equipments') }}</p>
              <div v-if="rentalEquipments.length" class="space-y-0">
                <label
                  v-for="item in rentalEquipments"
                  :key="item.id"
                  class="canva-equip-row"
                >
                  <span class="inline-flex min-w-0 items-center gap-2">
                    <input
                      type="checkbox"
                      class="canva-settings-checkbox"
                      :checked="form.equipmentIds.includes(item.id)"
                      @change="toggleReserveEquipment(item.id)"
                    >
                    <span class="text-start">{{ localizedField(item, 'nameFa', 'nameEn') }}</span>
                  </span>
                  <span class="inline-flex shrink-0 items-center gap-2">
                    <span
                      v-if="form.equipmentIds.includes(item.id)"
                      class="canva-qty-step"
                    >
                      <button type="button" class="canva-qty-step-btn" @click.prevent="setEquipmentQty(item.id, equipmentQty(item.id) - 1)">−</button>
                      <span class="tabular-nums">{{ formatNumber(equipmentQty(item.id)) }}</span>
                      <button
                        type="button"
                        class="canva-qty-step-btn"
                        :disabled="equipmentQty(item.id) >= equipmentAvailable(item)"
                        @click.prevent="setEquipmentQty(item.id, equipmentQty(item.id) + 1)"
                      >+</button>
                    </span>
                    <span class="tabular-nums text-brand-gray-600">
                      {{ item.category === 'CLUB' || !item.price ? t('owner.free') : formatCurrency(item.price) }}
                    </span>
                  </span>
                </label>
              </div>
              <p v-else class="text-xs text-brand-gray-500">{{ t('common.empty') }}</p>
            </div>

            <AppFormField v-if="isEditingBooking()" :label="t('owner.slotStatusLabel')" field-id="owner-reserve-slot-status">
              <select id="owner-reserve-slot-status" v-model="form.displayStatus" class="neo-select">
                <option v-for="status in deskSlotStatuses" :key="status" :value="status">
                  {{ statusLabel(status) }}
                </option>
              </select>
            </AppFormField>
            <AppFormField v-if="isEditingBooking()" :label="t('owner.paymentMethod')" field-id="owner-reserve-payment-method">
              <select id="owner-reserve-payment-method" v-model="form.paymentMethod" class="neo-select" :disabled="deskOnlinePaidLocked">
                <option v-if="!payAtClubMode && form.paymentStatus !== 'PAID'" value="IPG">{{ t('owner.paymentMethods.IPG') }}</option>
                <option value="CASH">{{ t('owner.paymentMethods.CASH') }}</option>
              </select>
            </AppFormField>
            <AppFormField v-if="isEditingBooking()" :label="t('owner.paymentStatusLabel')" field-id="owner-reserve-payment-status">
              <select id="owner-reserve-payment-status" v-model="form.paymentStatus" class="neo-select" :disabled="deskOnlinePaidLocked">
                <option value="PAY_AT_CLUB">{{ t('booking.paymentStatus.PAY_AT_CLUB') }}</option>
                <option value="PAID">{{ t('booking.paymentStatus.PAID') }}</option>
              </select>
            </AppFormField>
            <p v-if="isEditingBooking() && deskOnlinePaidLocked" class="text-start text-[11px] text-brand-gray-500">
              {{ t('owner.deskOnlinePaidLocked') }}
            </p>
            <p v-else-if="isEditingBooking() && deskPaymentHint" class="text-start text-[11px] text-brand-gray-500">
              {{ deskPaymentHint }}
            </p>
            <AppFormField v-if="isEditingBooking()" :label="t('owner.comments')" field-id="owner-reserve-comments">
              <textarea id="owner-reserve-comments" v-model="form.comments" class="neo-textarea" rows="2" />
            </AppFormField>

            <p
              v-if="isNewReservation() && !recurringReserveEnabled"
              class="text-start text-[11px] text-brand-gray-500"
            >
              {{ t('owner.recurringDisabledHint') }}
            </p>
            <AppFormField
              v-if="isNewReservation() && form.comments.trim()"
              :label="t('owner.comments')"
              field-id="owner-reserve-comments-note"
            >
              <textarea id="owner-reserve-comments-note" v-model="form.comments" class="neo-textarea" rows="2" />
            </AppFormField>
            <OwnerBookingPriceSummary
              :court-price="courtPrice"
              :equipment-price="reserveEquipmentPrice"
            />
          </form>
          <div class="venus-modal-footer !space-y-2 !pt-3">
            <p v-if="!guestFieldsValid()" class="text-xs font-medium text-brand-gray-600">{{ guestFieldsErrorMessage() || t('owner.guestRequired') }}</p>
            <p v-if="actionError" class="venus-alert-error">{{ actionError }}</p>
            <button
              type="button"
              class="canva-sheet-submit"
              :disabled="!canSubmitReserve()"
              @click="isNewReservation() ? openPayConfirm() : doReserve()"
            >{{ saving ? t('common.loading') : confirmReserveLabel() }}</button>
            <button
              v-if="isEditingBooking() && canMarkPaid()"
              type="button"
              class="canva-sheet-submit"
              :disabled="saving"
              @click="doMarkPaid"
            >
              {{ saving ? t('common.loading') : t('owner.markPaidCash') }}
            </button>
            <button
              v-if="isEditingBooking() && canMarkUnpaid()"
              type="button"
              class="canva-sheet-submit-secondary"
              :disabled="saving"
              @click="doMarkUnpaid"
            >
              {{ saving ? t('common.loading') : t('owner.markUnpaid') }}
            </button>
          </div>
        </div>

        <div v-if="activePanel === 'payConfirm'" class="venus-modal-panel canva-desk-pay-panel !border-0">
          <div class="venus-modal-panel-header !border-0 !pb-1 !pt-2">
            <AppBackButton class="canva-sheet-back-pos" @click="backFromPayConfirm" />
            <h3 class="mt-1 text-start font-bold text-brand-navy">{{ t('owner.deskConfirmTitle') }}</h3>
            <p class="mt-1 text-start text-sm font-bold text-brand-navy">{{ clubCalendarTitle }}</p>
          </div>
          <div class="venus-modal-panel-body canva-desk-pay !pt-1">
            <div class="text-start">
              <p class="canva-confirm-book-date">{{ payConfirmDateHeading }}</p>
              <ul class="mt-2 space-y-2">
                <li
                  v-for="slot in slotsForReserve()"
                  :key="slot.id"
                  class="canva-confirm-book-slot-row"
                >
                  <span
                    v-if="slotCourtName(slot)"
                    class="canva-confirm-book-slot-court"
                  >
                    <span class="canva-confirm-book-dot" aria-hidden="true" />
                    {{ slotCourtName(slot) }}
                  </span>
                  <span class="canva-confirm-book-time">
                    <bdi dir="ltr">{{ formatTimeLabel(slot.startTime) }}</bdi>
                  </span>
                </li>
              </ul>
            </div>
            <div class="canva-confirm-book-costs canva-desk-pay-costs mt-4 text-start">
              <div
                v-for="(line, idx) in payConfirmCostLines"
                :key="idx"
                class="canva-confirm-book-cost-row"
              >
                <span class="canva-confirm-book-cost-label">{{ line.label }}</span>
                <span class="canva-confirm-book-cost-amount" dir="ltr">{{ formatCurrency(line.amount) }}</span>
              </div>
              <div v-if="!pendingRecurringPay || pendingRecurringPay === 'season'" class="canva-confirm-book-discount">
                <div class="canva-confirm-book-discount-row">
                  <input
                    v-model="deskDiscountInput"
                    type="text"
                    class="canva-confirm-book-discount-input"
                    :placeholder="t('booking.discountPlaceholder')"
                    :disabled="deskDiscountApplying || saving || confirming"
                    autocomplete="off"
                    @keydown.enter.prevent="applyDeskDiscount"
                  >
                  <button
                    v-if="deskDiscount"
                    type="button"
                    class="canva-confirm-book-discount-btn"
                    :disabled="saving || confirming"
                    @click="clearDeskDiscount"
                  >
                    {{ t('booking.discountClear') }}
                  </button>
                  <button
                    v-else
                    type="button"
                    class="canva-confirm-book-discount-btn"
                    :disabled="deskDiscountApplying || saving || confirming || !deskDiscountInput.trim()"
                    @click="applyDeskDiscount"
                  >
                    {{ deskDiscountApplying ? t('common.loading') : t('booking.discountApply') }}
                  </button>
                </div>
                <div class="canva-desk-pay-percent text-start">
                  <label class="canva-confirm-book-discount-note" for="owner-desk-percent">{{ t('owner.deskPercentLabel') }}</label>
                  <input
                    id="owner-desk-percent"
                    v-model="deskPercentInput"
                    type="text"
                    inputmode="numeric"
                    class="canva-confirm-book-discount-input mt-1 w-full"
                    :placeholder="t('owner.deskPercentPlaceholder')"
                    :disabled="saving || confirming"
                    autocomplete="off"
                    @input="onDeskPercentInput"
                  >
                </div>
                <p v-if="deskDiscountError" class="canva-confirm-book-discount-note text-brand-primary">{{ deskDiscountError }}</p>
                <p v-else class="canva-confirm-book-discount-note">{{ t('owner.deskPercentHint') }}</p>
              </div>
              <div v-if="!pendingRecurringPay || pendingRecurringPay === 'season'" class="canva-confirm-book-cost-row">
                <span class="canva-confirm-book-cost-label">{{ payConfirmDiscountLabel }}</span>
                <span class="canva-confirm-book-cost-amount" dir="ltr">{{ formatCurrency(payConfirmDiscountAmount) }}</span>
              </div>
              <div class="canva-confirm-book-cost-row canva-desk-pay-total font-bold text-brand-navy" data-testid="desk-pay-total">
                <span class="canva-confirm-book-cost-label">{{ t('owner.priceBreakdown.total') }}</span>
                <span class="canva-confirm-book-cost-amount" dir="ltr">{{ formatCurrency(payConfirmTotal) }}</span>
              </div>
            </div>
          </div>
          <div class="venus-modal-footer canva-desk-pay-footer">
            <p v-if="actionError" class="venus-alert-error" role="alert">{{ actionError }}</p>
            <button
              type="button"
              class="canva-gate-btn-primary w-full"
              :disabled="saving || confirming"
              @click.stop="confirmDeskPay('cash')"
            >
              {{ (saving || confirming) && deskPayMode === 'cash' ? t('common.loading') : t('owner.payCash') }}
            </button>
            <button
              type="button"
              class="canva-desk-pay-tertiary w-full"
              :disabled="saving || confirming"
              @click.stop="backFromPayConfirm"
            >
              {{ t('common.back') }}
            </button>
            <button
              type="button"
              class="canva-gate-btn-secondary w-full"
              :disabled="saving || confirming"
              @click.stop="confirmDeskPay('unpaid')"
            >
              {{ (saving || confirming) && deskPayMode === 'unpaid' ? t('common.loading') : ((payAtClubMode || pendingRecurringPay) ? t('owner.reserveUnpaid') : t('owner.sendPayLink')) }}
            </button>
          </div>
        </div>

        <div v-if="activePanel === 'payLinkSent'" class="venus-modal-panel !border-0">
          <div class="venus-modal-panel-header !border-0 !pb-1 !pt-2">
            <h3 class="font-bold text-brand-navy">{{ t('owner.payLinkSentTitle') }}</h3>
          </div>
          <div class="venus-modal-panel-body venus-form-stack !pt-1">
            <p class="text-start text-sm text-brand-gray-600">
              {{
                payLinkSmsStatus === 'sent'
                  ? t('owner.payLinkSentHintAuto')
                  : payLinkSmsStatus === 'failed'
                    ? t('owner.payLinkSentHintAutoFailed')
                    : t('owner.payLinkSentHint')
              }}
            </p>
            <p v-if="lastPayLink" class="break-all text-start text-sm font-bold text-brand-navy" dir="ltr">
              {{ lastPayLink.url }}
            </p>
          </div>
          <div class="venus-modal-footer space-y-2">
            <button type="button" class="canva-gate-btn-primary w-full" @click="copyPayLink">
              {{ payLinkCopied ? t('owner.payLinkCopied') : t('owner.copyPayLink') }}
            </button>
            <button
              type="button"
              class="canva-gate-btn-secondary w-full"
              :disabled="payLinkSmsPending || !lastPayLink || payLinkSmsStatus === 'sent'"
              @click="sendPayLinkSms"
            >
              {{
                payLinkSmsPending
                  ? t('owner.payLinkSmsSending')
                  : payLinkSmsStatus === 'sent'
                    ? t('owner.payLinkSmsSent')
                    : t('owner.sendPayLinkSms')
              }}
            </button>
            <p v-if="payLinkSmsError" class="text-start text-sm text-red-600">{{ payLinkSmsError }}</p>
            <a
              v-if="payLinkWhatsappHref"
              class="canva-gate-btn-secondary flex w-full items-center justify-center"
              :href="payLinkWhatsappHref"
              target="_blank"
              rel="noopener noreferrer"
            >
              {{ t('owner.sendPayLinkWhatsapp') }}
            </a>
            <button type="button" class="canva-gate-btn-secondary w-full" @click="closeMenu">
              {{ t('common.close') }}
            </button>
          </div>
        </div>

        <div v-if="activePanel === 'block'" class="venus-modal-panel">
          <div class="venus-modal-panel-header">
            <AppBackButton class="canva-sheet-back-pos" @click="backToMenu" />
            <h3 class="mt-1 text-start font-bold text-brand-navy">
              {{ blockSheetMode === 'unblock' ? t('owner.unblock') : t('owner.blockFormTitle') }}
            </h3>
          </div>
          <form class="venus-modal-panel-body venus-form-stack" @submit.prevent="doBlock">
            <ul v-if="slotsForBlock().length" class="space-y-1 text-start text-sm font-bold text-brand-navy">
              <li v-for="slot in slotsForBlock()" :key="slot.id">
                {{ slotCellLabel(slot) }}
              </li>
            </ul>
            <p
              v-if="(blockWeeklyMultiActive || blockSeasonActive) && slotsForBlock().length > 1"
              class="text-start text-[11px] font-medium text-brand-gray-600"
            >
              {{ t('owner.blockWeekly.patternHint') }}
            </p>

            <div
              v-if="blockWeeklyEnabled"
              class="flex flex-wrap gap-2"
              role="group"
              :aria-label="blockSheetMode === 'unblock' ? t('owner.unblockSeason.repeatModeLabel') : t('owner.blockSeason.repeatModeLabel')"
            >
              <button
                type="button"
                class="canva-chip"
                :class="blockRepeatMode === 'weekly' ? 'canva-settings-chip-active' : 'canva-settings-chip-idle'"
                @click="setBlockRepeatMode('weekly')"
              >
                {{ t('owner.blockWeekly.title') }}
              </button>
              <button
                type="button"
                class="canva-chip"
                :class="blockRepeatMode === 'season' ? 'canva-settings-chip-active' : 'canva-settings-chip-idle'"
                @click="setBlockRepeatMode('season')"
              >
                {{ blockSheetMode === 'unblock' ? t('owner.unblockSeason.title') : t('owner.blockSeason.title') }}
              </button>
            </div>

            <div
              v-if="blockWeeklyStepperVisible"
              class="flex items-center justify-between gap-3 border border-brand-gray-200 bg-white px-3 py-2.5"
              style="border-radius: var(--sz-canva-radius);"
            >
              <div class="min-w-0 text-start">
                <p class="text-sm font-bold text-brand-navy">{{ t('owner.blockWeekly.weeksLabel') }}</p>
                <p class="text-[11px] font-medium text-brand-gray-600">{{ t('owner.blockWeekly.weeksHint') }}</p>
              </div>
              <div class="canva-qty-step shrink-0" role="group" :aria-label="t('owner.blockWeekly.weeksLabel')">
                <button
                  type="button"
                  class="canva-qty-step-btn"
                  :disabled="blockWeeks <= 1 || previewing || saving"
                  @click.prevent="setBlockWeeks(blockWeeks - 1)"
                >−</button>
                <span class="min-w-[1.5rem] text-center tabular-nums" dir="ltr">{{ formatNumber(blockWeeks) }}</span>
                <button
                  type="button"
                  class="canva-qty-step-btn"
                  :disabled="blockWeeks >= WEEKLY_OCCURRENCE_MAX_WEEKS || previewing || saving"
                  @click.prevent="setBlockWeeks(blockWeeks + 1)"
                >+</button>
              </div>
            </div>

            <div v-if="blockSeasonActive" class="space-y-3">
              <p class="text-start text-[11px] font-medium text-brand-gray-600">
                {{ blockSheetMode === 'unblock' ? t('owner.unblockSeason.hint') : t('owner.blockSeason.hint') }}
              </p>
              <AppFormField
                :label="blockSheetMode === 'unblock' ? t('owner.unblockSeason.dateRange') : t('owner.blockSeason.dateRange')"
                required
              >
                <AppDateRangeInput
                  v-model:start="blockSeasonForm.startDate"
                  v-model:end="blockSeasonForm.finishDate"
                  hide-label
                  :invalid="blockSeasonDateRangeInvalid || !blockSeasonForm.finishDate"
                  :invalid-message="!blockSeasonForm.finishDate ? t('owner.seasonPage.finishRequired') : t('owner.packagesPage.dateRangeInvalid')"
                  @update:start="clearBlockWeeklyPreview()"
                  @update:end="clearBlockWeeklyPreview()"
                />
              </AppFormField>
              <div>
                <p class="mb-2 text-xs font-bold text-brand-gray-600">{{ t('owner.packagesPage.weekdays') }}</p>
                <div class="flex flex-wrap gap-2">
                  <button
                    v-for="day in weekdayOptions"
                    :key="`block-season-${day}`"
                    type="button"
                    class="canva-chip"
                    :class="blockSeasonForm.days.includes(day) ? 'canva-settings-chip-active' : 'canva-settings-chip-idle'"
                    @click="toggleBlockSeasonDay(day)"
                  >
                    {{ t(`owner.weekdays.${day}`) }}
                  </button>
                </div>
              </div>
              <OwnerDayTimeSchedules
                v-model:day-times="blockSeasonForm.dayTimes"
                :days="blockSeasonForm.days"
                :options="scheduleTimeOptions"
                compact
                @update:day-times="clearBlockWeeklyPreview()"
              />
            </div>

            <div
              v-if="blockSeasonPreview && blockSeasonBlockActive"
              class="space-y-3 bg-brand-lavender px-4 py-3 text-start text-sm font-bold text-brand-navy"
              style="border-radius: var(--sz-canva-radius);"
            >
              <p>{{ t('owner.blockWeekly.previewSummary', { create: formatNumber(blockSeasonPreview.willBlockCount), skip: formatNumber(blockSeasonPreview.skippedCount) }) }}</p>
              <div v-if="blockSeasonPreview.willBlock.length" class="space-y-1">
                <p class="text-[11px] font-bold text-brand-gray-600">{{ t('owner.blockWeekly.willBlockTitle') }}</p>
                <ul class="max-h-36 space-y-1 overflow-y-auto text-xs font-medium text-brand-navy">
                  <li
                    v-for="(item, idx) in blockSeasonPreview.willBlock"
                    :key="`block-season-${item.slotId || ''}-${item.date}-${item.startTime}-${idx}`"
                  >
                    {{ formatDate(item.date) }} · <bdi dir="ltr">{{ formatTimeLabel(item.startTime) }}</bdi>
                  </li>
                </ul>
              </div>
              <div v-if="blockSeasonPreview.conflicts.length" class="space-y-1">
                <p class="text-[11px] font-bold text-brand-gray-600">{{ t('owner.blockWeekly.conflictsTitle') }}</p>
                <ul class="max-h-28 space-y-1 overflow-y-auto text-xs font-medium text-brand-gray-600">
                  <li
                    v-for="(item, idx) in blockSeasonPreview.conflicts.slice(0, 12)"
                    :key="`block-season-skip-${item.date}-${item.startTime}-${idx}`"
                  >
                    {{ formatDate(item.date) }} · <bdi dir="ltr">{{ formatTimeLabel(item.startTime) }}</bdi>
                    — {{ t(`owner.blockWeekly.conflictReason.${item.reason}`) }}
                  </li>
                </ul>
              </div>
              <label v-if="blockSeasonPreview.skippedCount > 0" class="canva-recurring-check">
                <input v-model="blockAcceptSkips" type="checkbox" class="canva-settings-checkbox">
                <span>{{ t('owner.blockWeekly.acceptSkips') }}</span>
              </label>
            </div>

            <div
              v-if="unblockSeasonPreview && blockSeasonUnblockActive"
              class="space-y-3 bg-brand-lavender px-4 py-3 text-start text-sm font-bold text-brand-navy"
              style="border-radius: var(--sz-canva-radius);"
            >
              <p>{{ t('owner.blockWeekly.previewUnblockSummary', { create: formatNumber(unblockSeasonPreview.willUnblockCount), skip: formatNumber(unblockSeasonPreview.skippedCount) }) }}</p>
              <div v-if="unblockSeasonPreview.willUnblock.length" class="space-y-1">
                <p class="text-[11px] font-bold text-brand-gray-600">{{ t('owner.blockWeekly.willUnblockTitle') }}</p>
                <ul class="max-h-36 space-y-1 overflow-y-auto text-xs font-medium text-brand-navy">
                  <li
                    v-for="(item, idx) in unblockSeasonPreview.willUnblock"
                    :key="`unblock-season-${item.slotId || ''}-${item.date}-${item.startTime}-${idx}`"
                  >
                    {{ formatDate(item.date) }} · <bdi dir="ltr">{{ formatTimeLabel(item.startTime) }}</bdi>
                  </li>
                </ul>
              </div>
              <div v-if="unblockSeasonPreview.conflicts.length" class="space-y-1">
                <p class="text-[11px] font-bold text-brand-gray-600">{{ t('owner.blockWeekly.unblockConflictsTitle') }}</p>
                <ul class="max-h-28 space-y-1 overflow-y-auto text-xs font-medium text-brand-gray-600">
                  <li
                    v-for="(item, idx) in unblockSeasonPreview.conflicts.slice(0, 12)"
                    :key="`unblock-season-skip-${item.date}-${item.startTime}-${idx}`"
                  >
                    {{ formatDate(item.date) }} · <bdi dir="ltr">{{ formatTimeLabel(item.startTime) }}</bdi>
                    — {{ t(`owner.blockWeekly.unblockConflictReason.${item.reason}`) }}
                  </li>
                </ul>
              </div>
              <label v-if="unblockSeasonPreview.skippedCount > 0" class="canva-recurring-check">
                <input v-model="blockAcceptSkips" type="checkbox" class="canva-settings-checkbox">
                <span>{{ t('owner.blockWeekly.acceptUnblockSkips') }}</span>
              </label>
            </div>

            <div
              v-if="blockPreview && blockWeeklyBlockMultiActive"
              class="space-y-3 bg-brand-lavender px-4 py-3 text-start text-sm font-bold text-brand-navy"
              style="border-radius: var(--sz-canva-radius);"
            >
              <p>{{ t('owner.blockWeekly.previewSummary', { create: formatNumber(blockPreview.willBlockCount), skip: formatNumber(blockPreview.skippedCount) }) }}</p>
              <div v-if="blockPreview.willBlock.length" class="space-y-1">
                <p class="text-[11px] font-bold text-brand-gray-600">{{ t('owner.blockWeekly.willBlockTitle') }}</p>
                <ul class="max-h-36 space-y-1 overflow-y-auto text-xs font-medium text-brand-navy">
                  <li
                    v-for="(item, idx) in blockPreview.willBlock"
                    :key="`block-${item.slotId || ''}-${item.date}-${item.startTime}-${idx}`"
                  >
                    {{ formatDate(item.date) }} · <bdi dir="ltr">{{ formatTimeLabel(item.startTime) }}</bdi>
                  </li>
                </ul>
              </div>
              <div v-if="blockPreview.conflicts.length" class="space-y-1">
                <p class="text-[11px] font-bold text-brand-gray-600">{{ t('owner.blockWeekly.conflictsTitle') }}</p>
                <ul class="max-h-28 space-y-1 overflow-y-auto text-xs font-medium text-brand-gray-600">
                  <li
                    v-for="(item, idx) in blockPreview.conflicts.slice(0, 12)"
                    :key="`block-skip-${item.date}-${item.startTime}-${idx}`"
                  >
                    {{ formatDate(item.date) }} · <bdi dir="ltr">{{ formatTimeLabel(item.startTime) }}</bdi>
                    — {{ t(`owner.blockWeekly.conflictReason.${item.reason}`) }}
                  </li>
                </ul>
              </div>
              <label v-if="blockPreview.skippedCount > 0" class="canva-recurring-check">
                <input v-model="blockAcceptSkips" type="checkbox" class="canva-settings-checkbox">
                <span>{{ t('owner.blockWeekly.acceptSkips') }}</span>
              </label>
            </div>

            <div
              v-if="unblockPreview && blockWeeklyUnblockMultiActive"
              class="space-y-3 bg-brand-lavender px-4 py-3 text-start text-sm font-bold text-brand-navy"
              style="border-radius: var(--sz-canva-radius);"
            >
              <p>{{ t('owner.blockWeekly.previewUnblockSummary', { create: formatNumber(unblockPreview.willUnblockCount), skip: formatNumber(unblockPreview.skippedCount) }) }}</p>
              <div v-if="unblockPreview.willUnblock.length" class="space-y-1">
                <p class="text-[11px] font-bold text-brand-gray-600">{{ t('owner.blockWeekly.willUnblockTitle') }}</p>
                <ul class="max-h-36 space-y-1 overflow-y-auto text-xs font-medium text-brand-navy">
                  <li
                    v-for="(item, idx) in unblockPreview.willUnblock"
                    :key="`unblock-${item.slotId || ''}-${item.date}-${item.startTime}-${idx}`"
                  >
                    {{ formatDate(item.date) }} · <bdi dir="ltr">{{ formatTimeLabel(item.startTime) }}</bdi>
                  </li>
                </ul>
              </div>
              <div v-if="unblockPreview.conflicts.length" class="space-y-1">
                <p class="text-[11px] font-bold text-brand-gray-600">{{ t('owner.blockWeekly.unblockConflictsTitle') }}</p>
                <ul class="max-h-28 space-y-1 overflow-y-auto text-xs font-medium text-brand-gray-600">
                  <li
                    v-for="(item, idx) in unblockPreview.conflicts.slice(0, 12)"
                    :key="`unblock-skip-${item.date}-${item.startTime}-${idx}`"
                  >
                    {{ formatDate(item.date) }} · <bdi dir="ltr">{{ formatTimeLabel(item.startTime) }}</bdi>
                    — {{ t(`owner.blockWeekly.unblockConflictReason.${item.reason}`) }}
                  </li>
                </ul>
              </div>
              <label v-if="unblockPreview.skippedCount > 0" class="canva-recurring-check">
                <input v-model="blockAcceptSkips" type="checkbox" class="canva-settings-checkbox">
                <span>{{ t('owner.blockWeekly.acceptUnblockSkips') }}</span>
              </label>
            </div>

            <template v-if="blockSheetMode === 'block'">
              <p class="text-start text-[11px] font-medium text-brand-gray-600">
                {{ t('owner.blockSeason.nameOnGridHint') }}
              </p>
              <div class="venus-form-grid">
                <AppFormField :label="t('owner.guestName')" field-id="owner-block-guest-name">
                  <div class="relative">
                    <input
                      id="owner-block-guest-name"
                      ref="blockGuestNameInput"
                      v-model="form.guestName"
                      class="neo-input"
                      autocomplete="given-name"
                      :aria-expanded="guestSearchOpen && guestSearchSource === 'name'"
                      aria-autocomplete="list"
                      aria-controls="owner-block-guest-suggestions-name"
                      @input="onGuestNameFieldInput"
                      @focus="onGuestNameFieldInput"
                      @blur="closeGuestSearchSoon"
                    >
                    <OwnerGuestSearchDropdown
                      list-id="owner-block-guest-suggestions-name"
                      :open="guestSearchOpen && guestSearchSource === 'name'"
                      :pending="guestSearchPending"
                      :suggestions="guestSuggestions"
                      @select="selectGuestSuggestion"
                    />
                  </div>
                </AppFormField>
                <AppFormField :label="t('owner.guestFamily')" field-id="owner-block-guest-family">
                  <input
                    id="owner-block-guest-family"
                    ref="blockGuestFamilyInput"
                    v-model="form.guestFamily"
                    class="neo-input"
                    autocomplete="family-name"
                  >
                </AppFormField>
              </div>
              <AppFormField :label="t('owner.guestMobile')" field-id="owner-block-guest-mobile">
                <div class="relative">
                  <input
                    id="owner-block-guest-mobile"
                    ref="blockGuestMobileInput"
                    v-model="form.guestMobile"
                    dir="ltr"
                    class="neo-input tabular-nums"
                    autocomplete="tel"
                    inputmode="tel"
                    :aria-expanded="guestSearchOpen && guestSearchSource === 'mobile'"
                    aria-autocomplete="list"
                    aria-controls="owner-block-guest-suggestions-mobile"
                    @input="onGuestMobileInput"
                    @focus="onGuestMobileInput"
                    @blur="closeGuestSearchSoon"
                  >
                  <OwnerGuestSearchDropdown
                    list-id="owner-block-guest-suggestions-mobile"
                    :open="guestSearchOpen && guestSearchSource === 'mobile'"
                    :pending="guestSearchPending"
                    :suggestions="guestSuggestions"
                    @select="selectGuestSuggestion"
                  />
                </div>
              </AppFormField>
              <AppFormField :label="t('owner.comments')" field-id="owner-block-comments">
                <textarea id="owner-block-comments" v-model="form.comments" class="neo-textarea" rows="3" />
              </AppFormField>
            </template>
          </form>
          <div class="venus-modal-footer">
            <p
              v-if="blockSeasonBlockActive && !blockSeasonPreview"
              class="text-start text-xs font-medium text-brand-primary"
            >
              {{ t('owner.blockSeason.previewRequired') }}
            </p>
            <p
              v-if="blockSeasonUnblockActive && !unblockSeasonPreview"
              class="text-start text-xs font-medium text-brand-primary"
            >
              {{ t('owner.unblockSeason.previewRequired') }}
            </p>
            <p
              v-if="blockWeeklyBlockMultiActive && !blockPreview"
              class="text-start text-xs font-medium text-brand-primary"
            >
              {{ t('owner.blockWeekly.previewRequired') }}
            </p>
            <p
              v-if="blockWeeklyUnblockMultiActive && !unblockPreview"
              class="text-start text-xs font-medium text-brand-primary"
            >
              {{ t('owner.blockWeekly.previewUnblockRequired') }}
            </p>
            <p v-if="actionError" class="venus-alert-error">{{ actionError }}</p>
            <button
              v-if="blockWeeklyMultiActive || blockSeasonActive"
              type="button"
              class="canva-gate-btn-secondary"
              :disabled="previewing || saving"
              @click="runBlockWeeklyPreview"
            >
              {{
                previewing
                  ? t('common.loading')
                  : (blockSeasonUnblockActive
                    ? t('owner.unblockSeason.preview')
                    : (blockSheetMode === 'unblock'
                      ? t('owner.blockWeekly.previewUnblock')
                      : (blockRepeatMode === 'season' ? t('owner.blockSeason.preview') : t('owner.blockWeekly.preview'))))
              }}
            </button>
            <button
              v-if="blockSheetMode === 'unblock'"
              type="button"
              class="canva-gate-btn-primary"
              :disabled="
                saving
                  || previewing
                  || (
                    blockSeasonUnblockActive
                    && (
                      !unblockSeasonPreview
                      || !unblockSeasonPreview.willUnblockCount
                      || (unblockSeasonPreview.skippedCount > 0 && !blockAcceptSkips)
                    )
                  )
                  || (
                    blockWeeklyUnblockMultiActive
                    && (
                      !unblockPreview
                      || unblockPreview.weeks !== blockWeeks
                      || !unblockPreview.willUnblockCount
                      || (unblockPreview.skippedCount > 0 && !blockAcceptSkips)
                    )
                  )
              "
              @click="doUnblock"
            >
              {{
                saving
                  ? t('common.loading')
                  : (blockSeasonUnblockActive
                    ? t('owner.unblockSeason.confirm')
                    : (blockWeeklyUnblockMultiActive ? t('owner.blockWeekly.confirmUnblockWeekly') : t('owner.unblock')))
              }}
            </button>
            <button
              v-if="blockSheetMode === 'block'"
              type="button"
              class="canva-gate-btn-primary"
              :disabled="
                saving
                  || previewing
                  || (
                    blockSeasonBlockActive
                    && (
                      !blockSeasonPreview
                      || !blockSeasonPreview.willBlockCount
                      || (blockSeasonPreview.skippedCount > 0 && !blockAcceptSkips)
                    )
                  )
                  || (
                    blockWeeklyBlockMultiActive
                    && (
                      !blockPreview
                      || blockPreview.weeks !== blockWeeks
                      || !blockPreview.willBlockCount
                      || (blockPreview.skippedCount > 0 && !blockAcceptSkips)
                    )
                  )
              "
              @click="doBlock"
            >
              {{
                saving
                  ? t('common.loading')
                  : (blockSeasonActive ? t('owner.blockSeason.confirm') : t('owner.confirmBlock'))
              }}
            </button>
          </div>
        </div>

        <div v-if="activePanel === 'comments'" class="venus-modal-panel">
          <div class="venus-modal-panel-header">
            <AppBackButton class="canva-sheet-back-pos" @click="backToMenu" />
            <h3 class="mt-1 text-start font-bold text-brand-navy">{{ t('owner.comments') }}</h3>
          </div>
          <div class="venus-modal-panel-body venus-form-stack">
            <AppFormField :label="t('owner.comments')">
              <textarea v-model="form.comments" class="neo-textarea" rows="6" />
            </AppFormField>
            <p v-if="reserveFlowReturn && isNewReservation()" class="text-start text-[11px] text-brand-gray-500">
              {{ t('owner.noteDraftHint') }}
            </p>
          </div>
          <div class="venus-modal-footer">
            <p v-if="actionError" class="venus-alert-error">{{ actionError }}</p>
            <button
              type="button"
              class="canva-gate-btn-primary"
              :disabled="saving || (!reserveFlowReturn && !form.comments.trim() && !activeBooking(selectedSlot))"
              @click="doSaveNote"
            >
              {{ saving ? t('common.loading') : (reserveFlowReturn ? t('owner.saveNoteToForm') : t('owner.confirmNote')) }}
            </button>
            <button
              v-if="!reserveFlowReturn && slotNoteLine(selectedSlotFull)"
              type="button"
              class="canva-gate-btn-secondary"
              :disabled="saving"
              @click="doDeleteNote(doSaveNote)"
            >
              {{ t('owner.deleteNote') }}
            </button>
          </div>
        </div>

        <div v-if="canShowPackageReserve() && activePanel === 'package'" class="venus-modal-panel">
          <div class="venus-modal-panel-header">
            <AppBackButton class="canva-sheet-back-pos" @click="backToMenu" />
          </div>
          <div class="venus-modal-panel-body">
            <div
              v-if="slotsForReserve().length"
              class="mb-3 space-y-1"
            >
              <p class="text-start text-[11px] font-bold text-brand-gray-600">{{ t('owner.seasonPage.anchorSlotLabel') }}</p>
              <div class="flex flex-wrap justify-start gap-1 text-xs font-bold text-brand-navy">
                <span
                  v-for="slot in slotsForReserve()"
                  :key="slot.id"
                  class="border border-brand-primary bg-brand-lavender px-2 py-1"
                  style="border-radius: var(--sz-canva-radius);"
                >
                  {{ slotCellLabel(slot) }}
                  · {{ formatDayNumber(slot.date || date) }} {{ formatMonth(slot.date || date) }}
                </span>
              </div>
            </div>
            <p v-if="packageSelectionHint" class="mb-3 text-start text-[11px] font-medium text-brand-primary">
              {{ packageSelectionHint }}
            </p>
            <label v-if="packageSelectionHasGap" class="canva-recurring-check mb-3">
              <input v-model="packageAcceptGap" type="checkbox" class="canva-settings-checkbox">
              <span>{{ t('owner.seasonPage.acceptGap') }}</span>
            </label>
            <div class="venus-form-stack">
              <AppFormField v-if="!pilotNoCoach" :label="t('owner.coachLabel')">
                <select v-model="packageForm.coachId" class="neo-select">
                  <option value="">{{ t('owner.coachPlaceholder') }}</option>
                  <option v-for="coach in clubCoaches" :key="coach.id" :value="coach.id">
                    {{ localizedField(coach, 'nameFa', 'nameEn') }} — {{ formatCurrency(coach.sessionPrice) }}
                  </option>
                </select>
              </AppFormField>
              <div class="grid gap-3 sm:grid-cols-2">
                <AppFormField :label="t('owner.guestName')" required field-id="owner-package-guest-name">
                  <div class="relative">
                    <input
                      id="owner-package-guest-name"
                      v-model="form.guestName"
                      class="neo-input"
                      autocomplete="given-name"
                      required
                      :aria-expanded="guestSearchOpen && guestSearchSource === 'name'"
                      aria-autocomplete="list"
                      aria-controls="owner-package-guest-suggestions-name"
                      @input="onGuestNameFieldInput"
                      @focus="onGuestNameFieldInput"
                      @blur="closeGuestSearchSoon"
                    >
                    <OwnerGuestSearchDropdown
                      list-id="owner-package-guest-suggestions-name"
                      :open="guestSearchOpen && guestSearchSource === 'name'"
                      :pending="guestSearchPending"
                      :suggestions="guestSuggestions"
                      @select="selectGuestSuggestion"
                    />
                  </div>
                </AppFormField>
                <AppFormField :label="t('owner.guestFamily')" field-id="owner-package-guest-family">
                  <input
                    id="owner-package-guest-family"
                    v-model="form.guestFamily"
                    class="neo-input"
                    autocomplete="family-name"
                  >
                </AppFormField>
              </div>
              <AppFormField :label="t('owner.guestMobile')" required field-id="owner-package-guest-mobile">
                <div class="relative">
                  <input
                    id="owner-package-guest-mobile"
                    v-model="form.guestMobile"
                    dir="ltr"
                    class="neo-input tabular-nums"
                    autocomplete="tel"
                    inputmode="tel"
                    required
                    :aria-expanded="guestSearchOpen && guestSearchSource === 'mobile'"
                    aria-autocomplete="list"
                    aria-controls="owner-package-guest-suggestions-mobile"
                    :placeholder="t('owner.guestMobile')"
                    @input="onGuestMobileInput"
                    @focus="onGuestMobileInput"
                    @blur="closeGuestSearchSoon"
                  >
                  <OwnerGuestSearchDropdown
                    list-id="owner-package-guest-suggestions-mobile"
                    :open="guestSearchOpen && guestSearchSource === 'mobile'"
                    :pending="guestSearchPending"
                    :suggestions="guestSuggestions"
                    @select="selectGuestSuggestion"
                  />
                </div>
              </AppFormField>
              <AppFormField :label="t('owner.packagesPage.dateRange')" required>
                <AppDateRangeInput
                  v-model:start="packageForm.startDate"
                  v-model:end="packageForm.finishDate"
                  hide-label
                  :day-marks="occupancyMarks"
                  :invalid="packageDateRangeInvalid || packageStartInPast || !packageForm.finishDate"
                  :invalid-message="packageStartInPast ? t('owner.errors.startDateInPast') : (!packageForm.finishDate ? t('owner.seasonPage.finishRequired') : t('owner.packagesPage.dateRangeInvalid'))"
                />
                <p class="mt-1 text-start text-[11px] text-brand-gray-500">{{ t('owner.seasonPage.defaultRangeHint') }}</p>
              </AppFormField>
              <div>
                <p class="mb-2 text-xs font-bold text-brand-gray-600">{{ t('owner.packagesPage.weekdays') }}</p>
                <div class="flex flex-wrap gap-2">
                  <button
                    v-for="day in weekdayOptions"
                    :key="day"
                    type="button"
                    class="canva-chip"
                    :class="packageForm.days.includes(day) ? 'canva-settings-chip-active' : 'canva-settings-chip-idle'"
                    @click="togglePackageDay(day)"
                  >
                    {{ t(`owner.weekdays.${day}`) }}
                  </button>
                </div>
              </div>
              <OwnerDayTimeSchedules
                v-model:day-times="packageForm.dayTimes"
                :days="packageForm.days"
                :options="scheduleTimeOptions"
                compact
              />
              <div>
                <p class="mb-1 text-xs font-bold text-brand-gray-600">{{ t('owner.equipments') }}</p>
                <div v-if="rentalEquipments.length" class="space-y-0">
                  <label
                    v-for="item in rentalEquipments"
                    :key="`package-eq-${item.id}`"
                    class="canva-equip-row"
                  >
                    <span class="inline-flex min-w-0 items-center gap-2">
                      <input
                        type="checkbox"
                        class="canva-settings-checkbox"
                        :checked="form.equipmentIds.includes(item.id)"
                        @change="toggleReserveEquipment(item.id)"
                      >
                      <span class="text-start">{{ localizedField(item, 'nameFa', 'nameEn') }}</span>
                    </span>
                    <span class="inline-flex shrink-0 items-center gap-2">
                      <span
                        v-if="form.equipmentIds.includes(item.id)"
                        class="canva-qty-step"
                      >
                        <button type="button" class="canva-qty-step-btn" @click.prevent="setEquipmentQty(item.id, equipmentQty(item.id) - 1)">−</button>
                        <span class="tabular-nums">{{ formatNumber(equipmentQty(item.id)) }}</span>
                        <button
                          type="button"
                          class="canva-qty-step-btn"
                          :disabled="equipmentQty(item.id) >= equipmentAvailable(item)"
                          @click.prevent="setEquipmentQty(item.id, equipmentQty(item.id) + 1)"
                        >+</button>
                      </span>
                      <span class="tabular-nums text-brand-gray-600">
                        {{ item.category === 'CLUB' || !item.price ? t('owner.free') : formatCurrency(item.price) }}
                      </span>
                    </span>
                  </label>
                </div>
                <p v-else class="text-xs text-brand-gray-500">{{ t('common.empty') }}</p>
              </div>
              <AppFormField :label="t('owner.comments')">
                <textarea v-model="packageForm.comments" class="neo-textarea" rows="3" />
              </AppFormField>
            </div>
            <p v-if="packageSessionLabel && !packagePreview" class="mt-4 bg-brand-lavender px-4 py-3 text-sm font-bold text-brand-navy" style="border-radius: var(--sz-canva-radius);">
              {{ packageSessionLabel }}
            </p>
            <div
              v-if="packagePreview"
              class="mt-4 space-y-3 bg-brand-lavender px-4 py-3 text-start text-sm font-bold text-brand-navy"
              style="border-radius: var(--sz-canva-radius);"
            >
              <p>{{ t('owner.seasonPage.previewSummary', { create: packagePreview.willCreateCount, skip: packagePreview.skippedCount }) }}</p>
              <div v-if="packagePreview.willCreate.length" class="space-y-1">
                <p class="text-[11px] font-bold text-brand-gray-600">{{ t('owner.seasonPage.willCreateTitle') }}</p>
                <ul class="max-h-36 space-y-1 overflow-y-auto text-xs font-medium text-brand-navy">
                  <li
                    v-for="(item, idx) in packagePreview.willCreate"
                    :key="`pkg-create-${item.date}-${item.startTime}-${idx}`"
                  >
                    {{ formatDate(item.date) }} · <bdi dir="ltr">{{ formatTimeLabel(item.startTime) }}</bdi>
                  </li>
                </ul>
              </div>
              <div v-if="packagePreview.conflicts.length" class="space-y-1">
                <p class="text-[11px] font-bold text-brand-gray-600">{{ t('owner.seasonPage.conflictsTitle') }}</p>
                <p class="text-[11px] font-medium text-brand-gray-600">{{ t('owner.seasonPage.conflictSoftHint') }}</p>
                <ul class="max-h-28 space-y-1 overflow-y-auto text-xs font-medium text-brand-gray-600">
                  <li v-for="(item, idx) in packagePreview.conflicts.slice(0, 12)" :key="`pkg-skip-${item.date}-${item.startTime}-${idx}`">
                    {{ formatDate(item.date) }} · <bdi dir="ltr">{{ formatTimeLabel(item.startTime) }}</bdi>
                    — {{ t(`owner.seasonPage.conflictReason.${item.reason}`) }}
                  </li>
                </ul>
              </div>
            </div>
          </div>
          <div class="venus-modal-footer space-y-2">
            <OwnerBookingPriceSummary
              :court-price="packageCourtPrice"
              :coach-price="packageForm.coachId && selectedCoach ? selectedCoach.sessionPrice : undefined"
              :equipment-price="packageEquipmentPrice"
              :session-count="packageBillableSessionCount"
              :preview-confirmed="Boolean(packagePreview?.willCreateCount)"
              show-estimated
            />
            <p v-if="!guestFieldsValid()" class="text-xs font-medium text-brand-gray-600">{{ guestFieldsErrorMessage() || t('owner.guestRequired') }}</p>
            <p
              v-else-if="!packagePreview && packageDatesValid && guestFieldsValid() && packageForm.days.length && packageScheduleValid()"
              class="text-start text-xs font-medium text-brand-primary"
            >
              {{ t('owner.seasonPage.previewRequired') }}
            </p>
            <p v-if="actionError" class="venus-alert-error">{{ actionError }}</p>
            <button
              type="button"
              class="canva-gate-btn-secondary"
              :disabled="previewing || confirming || !packageForm.days.length || !packageScheduleValid() || !packageDatesValid || !guestFieldsValid() || (packageSelectionHasGap && !packageAcceptGap)"
              @click="runPackagePreview"
            >{{ previewing ? t('common.loading') : t('owner.seasonPage.preview') }}</button>
            <button
              type="button"
              class="canva-gate-btn-primary"
              :disabled="previewing || confirming || !packagePreview || !packagePreview.willCreateCount || !guestFieldsValid() || (packageSelectionHasGap && !packageAcceptGap)"
              @click="doPackageReserve()"
            >{{ confirming ? t('common.loading') : t('owner.packagePage.confirm') }}</button>
          </div>
        </div>

        <div v-if="activePanel === 'equipment'" class="venus-modal-panel">
          <div class="venus-modal-panel-header">
            <AppBackButton class="canva-sheet-back-pos" @click="backToMenu" />
            <h3 class="mt-1 text-start font-bold text-brand-navy">{{ t('owner.equipments') }}</h3>
          </div>
          <div class="venus-modal-panel-body venus-form-stack">
            <AppFormField :label="t('owner.equipmentsPage.selectForBooking')">
              <OwnerEquipmentPicker
                :model-value="form.equipmentIds"
                :options="equipmentPickerOptions"
                @update:model-value="onEquipmentPickerUpdate"
              />
            </AppFormField>
          </div>
          <div class="venus-modal-footer">
            <OwnerBookingPriceSummary
              :court-price="courtPrice"
              :equipment-price="reserveEquipmentPrice"
            />
            <p v-if="actionError" class="venus-alert-error">{{ actionError }}</p>
            <button type="button" class="canva-gate-btn-primary" :disabled="saving" @click="saveEquipmentSelection">{{ saving ? t('common.loading') : t('common.save') }}</button>
          </div>
        </div>
      </div>
    </AppModal>
    </AppAsyncState>
    </div>
  </div>
</template>

<style scoped>
.slot {
  cursor: pointer;
}

.calendar-shell {
  background: #fff;
}

.calendar-grid {
  grid-template-columns: 5.5rem repeat(auto-fit, minmax(8.5rem, 1fr));
  gap: 0.75rem;
}

.calendar-toolbar-pill,
.calendar-tab {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  border-radius: 0.5rem;
  border: 1px solid #e4e7ec;
  background: #fff;
  padding: 0.7rem 1rem;
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--sz-navy);
  cursor: pointer;
  box-shadow: 0px 1px 2px 0px rgba(16, 24, 40, 0.05);
  transition: all 0.2s ease;
}

.calendar-tab-active {
  border-color: var(--sz-accent);
  background: var(--sz-accent-soft);
  color: var(--sz-accent);
  font-weight: 600;
}

.calendar-column-head {
  display: flex;
  min-width: 0;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.2rem;
  padding: 0.5rem 0.55rem 0.25rem;
}

.calendar-column-day {
  font-size: 0.7rem;
  font-weight: 500;
  color: #98a2b3;
}

.calendar-latin .calendar-column-day {
  letter-spacing: 0.06em;
}

.calendar-column-title {
  font-size: 0.95rem;
  font-weight: 600;
  color: var(--sz-navy);
}

.calendar-time-cell,
.calendar-slot-cell {
  min-height: 6rem;
  padding: 0.25rem;
}

.calendar-time-cell {
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 1rem;
}

.calendar-time {
  font-size: 0.78rem;
  font-weight: 600;
  color: #98a2b3;
}

.calendar-slot-card {
  display: flex;
  min-height: 100%;
  flex-direction: column;
  align-items: flex-start;
  justify-content: flex-start;
  gap: 0.45rem;
  border-radius: 0.5rem;
  padding: 0.95rem;
  transition: transform 0.2s ease, box-shadow 0.2s ease;
  box-shadow: 0px 1px 2px 0px rgba(16, 24, 40, 0.05);
}

.calendar-slot-card:hover {
  transform: translateY(-2px);
  box-shadow: 0px 4px 8px -2px rgba(16, 24, 40, 0.1);
}

.calendar-slot-card.slot-selected {
  outline: 3px solid var(--sz-accent);
  outline-offset: 2px;
}

.calendar-selection-bar {
  position: fixed;
  inset-inline: 0;
  bottom: calc(var(--sz-tab-bar-height) + var(--sz-safe-bottom));
  z-index: 55;
  border-top: 1px solid #e4e7ec;
  background: rgba(255, 255, 255, 0.97);
  backdrop-filter: blur(10px);
  box-shadow: 0 -8px 24px rgba(16, 24, 40, 0.12);
  padding: 0.85rem 1rem calc(0.85rem + var(--sz-safe-bottom));
}

.calendar-selection-bar-inner {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  max-width: 100%;
}

.calendar-selection-bar-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.calendar-page-has-selection :deep(.canva-cal-grid-scroll) {
  padding-bottom: 0.75rem;
}

@media (min-width: 1024px) {
  .calendar-selection-bar {
    inset-inline-start: var(--sz-side-nav-width);
    inset-inline-end: 0;
    bottom: 0;
    padding: 1rem 2rem;
  }

  .calendar-selection-bar-inner {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    margin: 0 auto;
    max-width: none;
  }

  .calendar-selection-bar-actions {
    flex-wrap: nowrap;
    shrink: 0;
  }

}

.calendar-slot-time {
  font-size: 0.68rem;
  font-weight: 700;
  letter-spacing: 0;
  opacity: 0.8;
}

.calendar-slot-title {
  font-size: 0.84rem;
  font-weight: 700;
  line-height: 1.35;
}

.calendar-slot-meta {
  font-size: 0.72rem;
  line-height: 1.4;
  opacity: 0.78;
}

.calendar-slot-pay {
  display: inline-block;
  margin-top: 0.15rem;
  padding: 0.1rem 0.35rem;
  border-radius: 0.25rem;
  font-size: 0.62rem;
  font-weight: 800;
  line-height: 1.2;
  letter-spacing: 0;
  width: fit-content;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.calendar-slot-pay-unpaid {
  background: rgba(255, 251, 235, 0.95);
  color: #b45309;
}

.calendar-slot-pay-paid {
  background: rgba(236, 253, 245, 0.95);
  color: #047857;
}

.neo-menu-item-paid {
  color: #047857;
  font-weight: 800;
}

.neo-menu-item-unpaid {
  color: #b45309;
  font-weight: 800;
}

.calendar-legend-item {
  display: inline-flex;
  align-items: center;
  gap: 0.6rem;
  border-radius: 0.5rem;
  background: #f9fafb;
  padding: 0.7rem 0.95rem;
  font-size: 0.78rem;
  font-weight: 500;
  color: #344054;
}

.calendar-legend-dot {
  height: 0.7rem;
  width: 0.7rem;
  border-radius: 999px;
}

:deep(.canva-cal-grid-cell.slot-free) {
  background: var(--sz-cal-grid-free);
  color: #4a4a46;
}

:deep(.canva-cal-grid-cell.slot-free.canva-cal-grid-cell-selected) {
  background: #dbeafe;
  color: #1e3a8a;
  box-shadow: inset 0 0 0 2px #2563eb;
}

:deep(.canva-cal-grid-cell.slot-past) {
  background: #dedcd8;
  color: #8e8c88;
}

:deep(.canva-cal-grid-cell.slot-reserved),
:deep(.canva-cal-grid-cell.slot-reserved-cash),
:deep(.canva-cal-grid-cell.slot-public),
:deep(.canva-cal-grid-cell.slot-team) {
  background: var(--sz-cal-grid-reserved-paid);
  color: #2c2c2a;
}

:deep(.canva-cal-grid-cell.slot-blocked) {
  background: var(--sz-cal-grid-blocked);
  color: #fff;
}

:deep(.canva-cal-grid-cell.slot-reserved-unpaid) {
  background: var(--sz-cal-grid-reserved-unpaid);
  color: #2c2c2a;
}

:deep(.canva-cal-grid-cell.slot-reserved-ipg) {
  background: var(--sz-cal-grid-reserved-ipg);
  color: #2c2c2a;
}

:deep(.canva-cal-grid-cell.slot-reserved-recurring) {
  background: var(--sz-cal-grid-reserved-recurring);
  color: #2c2c2a;
}

:deep(.canva-cal-grid-cell.slot-reserved-coach) {
  background: #f3e9d3;
  color: #2c2c2a;
  box-shadow: 0 2px 7px rgba(44, 44, 42, 0.035), inset -4px 0 0 #b68a3b;
}

:deep(.canva-cal-grid-cell.slot-reserved-club) {
  box-shadow: 0 2px 7px rgba(44, 44, 42, 0.035), inset -4px 0 0 #4A1420;
}

:deep(.canva-cal-grid-cell.canva-cal-grid-cell-filtered-out) {
  opacity: 0.28;
}

:deep(.canva-cal-grid-cell.slot-pending) {
  background: var(--sz-cal-grid-pending);
  color: #2c2c2a;
}

:deep(.canva-cal-grid-cell.slot-cancel) {
  background: #eceae6;
  color: #4a4a46;
}

:deep(.canva-cal-grid-cell.slot-closed) {
  background: #2a2a28;
  color: #fff;
}

@media (max-width: 640px) {
  .calendar-time-cell,
  .calendar-slot-cell {
    min-height: 6.25rem;
  }
}

/* SoT owner-calendar .cell (inbox-all-pages.html L216-221): free vs past, 4px right stripe,
   charcoal selection outline; past slots show «گذشته» (selection logic unchanged). */
:deep(.canva-cal-grid-cell) {
  min-height: 66px;
  border: 1px solid rgba(44, 44, 42, 0.11);
  border-radius: 10px !important;
  box-shadow: 0 2px 7px rgba(44, 44, 42, 0.035);
}
:deep(.canva-cal-grid-cell .canva-cal-grid-cell-bar) {
  width: 4px;
}
:deep(.canva-cal-grid-cell.slot-free) {
  background: #faf9f7;
  color: #77736e;
  box-shadow: 0 2px 7px rgba(44, 44, 42, 0.035), inset -4px 0 0 #d4d2ce;
}
:deep(.canva-cal-grid-cell.slot-past) {
  background: #dedcd8;
  color: #8e8c88;
  box-shadow: 0 2px 7px rgba(44, 44, 42, 0.035), inset -4px 0 0 #c8c6c2;
}
/* SoT pink wash only for crimson Inbox cash / public / team — not unpaid, IPG, or season. */
:deep(.canva-cal-grid-cell.slot-reserved),
:deep(.canva-cal-grid-cell.slot-reserved-cash),
:deep(.canva-cal-grid-cell.slot-public),
:deep(.canva-cal-grid-cell.slot-team) {
  background: rgba(196, 30, 30, 0.055);
}
:deep(.canva-cal-grid-cell.slot-reserved-unpaid) {
  background: var(--sz-cal-grid-reserved-unpaid);
  color: #2c2c2a;
}
:deep(.canva-cal-grid-cell.slot-reserved-ipg) {
  background: var(--sz-cal-grid-reserved-ipg);
  color: #2c2c2a;
}
:deep(.canva-cal-grid-cell.slot-reserved-recurring) {
  background: var(--sz-cal-grid-reserved-recurring);
  color: #2c2c2a;
}
:deep(.canva-cal-grid-cell.slot-pending) {
  background: #fbf3e3;
}
:deep(.canva-cal-grid-cell .canva-cal-grid-cell-bar-pending) {
  background: #e8a317;
}
:deep(.canva-cal-grid-cell.slot-pending .canva-slot-pay-chip) {
  background: #f59e0b;
  color: #fff;
  padding: 1px 6px;
  border-radius: 0;
}
:deep(.canva-cal-grid-cell.slot-blocked) {
  background: rgba(44, 44, 42, 0.08);
  color: #2c2c2a;
}
:deep(.canva-cal-grid-cell.slot-blocked .canva-cal-grid-cell-label),
:deep(.canva-cal-grid-cell.slot-blocked .canva-cal-grid-cell-sub) {
  color: #2c2c2a;
}
:deep(.canva-cal-grid-cell.slot-closed) {
  background: #2c2c2a;
  color: #fff;
}
:deep(.canva-cal-grid-cell.slot-closed .canva-cal-grid-cell-label) {
  color: #fff;
  font-weight: 700;
  white-space: normal;
}
:deep(.canva-cal-grid-cell .canva-cal-grid-cell-label) {
  font-size: 12.5px;
  font-weight: 600;
  letter-spacing: 0;
}
:deep(.canva-cal-grid-cell.canva-cal-grid-cell-selected),
:deep(.canva-cal-grid-cell.slot-free.canva-cal-grid-cell-selected) {
  background: #fff;
  color: #2c2c2a;
  box-shadow: none;
  outline: 2px solid #2c2c2a;
  outline-offset: 1px;
}
:deep(.canva-cal-grid-cell.slot-free.canva-cal-grid-cell-selected .canva-cal-grid-cell-label) {
  color: #2c2c2a;
}
:deep(.canva-cal-grid-note-star) {
  color: #b68a3b;
}
:deep(.canva-cal-grid-note-line) {
  color: #b68a3b;
  width: 100%;
  text-align: start;
}
:deep(.canva-cal-grid-equip) {
  color: #2c2c2a;
  font-weight: 500;
  font-size: 11.5px;
  width: 100%;
  text-align: start;
}
:deep(.canva-cal-grid-cell-body) {
  gap: 2px;
  align-items: stretch;
  width: 100%;
  min-width: 0;
}
:deep(.canva-cal-grid-cell-label) {
  width: 100%;
  text-align: start;
}
:deep(.canva-cal-grid-cell .canva-cal-grid-check),
:deep(.canva-cal-grid-cell.slot-past .canva-cal-grid-check:not(.canva-cal-grid-check-on)) {
  opacity: 0.35;
  pointer-events: none;
}
:deep(.canva-cal-grid-cell.slot-past .canva-cal-grid-cell-label) {
  color: #8e8c88;
  font-weight: 600;
}
:deep(.canva-cal-grid-cell .canva-slot-pay-chip),
:deep(.canva-cal-grid-cell .canva-slot-coach-chip) {
  align-self: flex-start;
  width: max-content;
  max-width: 100%;
  margin-inline-end: auto;
  white-space: nowrap;
  overflow: visible;
  text-overflow: clip;
  text-align: start;
  letter-spacing: 0;
}

/* SoT owner-calendar two-column: grid + sticky detail side panel (left in RTL). */
.canva-cal-split { display: block; }
.canva-cal-side { display: none; }
@media (min-width: 1280px) {
  .canva-cal-split {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 300px;
    gap: 20px;
    align-items: start;
  }
  .canva-cal-side {
    display: block;
    position: sticky;
    top: 90px;
    background: #fff;
    border: 1px solid rgba(44, 44, 42, 0.08);
    padding: 22px;
  }
}
.canva-cal-side-title { font-size: 14px; font-weight: 700; color: #2c2c2a; margin-bottom: 16px; }
.canva-cal-side-tag {
  display: block; font-size: 10.5px; font-weight: 600; padding: 3px 10px;
  background: rgba(44, 44, 42, 0.06); color: #6b6b67; margin-bottom: 18px;
}
.canva-cal-side-tag-reserved, .canva-cal-side-tag-public, .canva-cal-side-tag-team {
  background: rgba(196, 30, 30, 0.08); color: #c41e1e;
}
.canva-cal-side-tag-pending { background: #f3e9d3; color: #9a7530; }
.canva-cal-side-tag-blocked { background: #2c2c2a; color: #fff; }
.canva-cal-side-kv {
  display: flex; justify-content: space-between; gap: 8px; font-size: 12.5px;
  padding: 9px 0; border-bottom: 1px solid rgba(44, 44, 42, 0.06);
}
.canva-cal-side-kv span { color: #8f8f8b; }
.canva-cal-side-kv b, .canva-cal-side-kv bdi { font-weight: 700; color: #2c2c2a; }
.canva-cal-side-note {
  margin-top: 14px; border: 1px solid rgba(44, 44, 42, 0.08); padding: 10px 12px;
  font-size: 12px; line-height: 1.9; color: #2c2c2a;
}
.canva-cal-side-empty { font-size: 11.5px; color: #8f8f8b; text-align: center; padding: 6px; }
</style>
