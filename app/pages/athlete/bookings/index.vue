<script setup lang="ts">
/** Reserve history: status summary, Jalali calendar with status dots, status chips, cards → details sheet. */
import { athleteListPrice, parseSeriesPaymentMeta } from '#shared/athleteSeason.ts'
import { filterBookingsByTime } from '#shared/bookingTimeFilter.ts'
import { sortBookingHistoryItems } from '#shared/bookingHistorySort.ts'
import { PERSIAN_MONTHS, isoToJalaali, jalaaliDaysInMonth, jalaaliToIso, toPersianDigits } from '#shared/jalali.ts'
import { canCancelReservation } from '#shared/cancelPolicy.ts'
import { athleteCancelConfirmKey, athleteCancelErrorNoticeKey, athleteCancelNoticeKey, isCashPaidBooking } from '#shared/cancelNotice.ts'
import { canManageReservation } from '#shared/localDate.ts'
import { isBookingEligibleForClubReview } from '#shared/clubReview.ts'
import { bookingTrackingCode } from '#shared/bookingTrackingCode.ts'
import { isHoldExpiredPaymentFailure, readPaymentFailReason } from '#shared/onlinePaymentHold.ts'
import {
  athleteBookingPaymentStatus,
  athleteEffectiveBookingStatus,
  athleteHistoryDisplayStatus,
  type AthleteHistoryDisplayStatus,
} from '#shared/athleteHistoryStatus.ts'

definePageMeta({ layout: 'dashboard-athlete', middleware: ['auth', 'role'], role: 'ATHLETE', ssr: false })

interface CourtBooking {
  id: string
  status: string
  cancellationReason?: string | null
  payment?: { status?: string; amount?: number; method?: string | null; metadataJson?: string | null } | null
  paymentStatus?: string | null
  paymentMethod?: string | null
  seasonBookingId?: string | null
  seasonSessionCount?: number | null
  noShowAt?: string | null
  review?: { id: string } | null
  bookingEquipments?: Array<{
    priceAtBooking?: number
    quantity?: number
    equipment?: { nameFa?: string; nameEn?: string } | null
  }>
  slot: {
    id: string
    date: string
    startTime: string
    endTime?: string
    price?: number
    court: {
      id: string
      nameFa?: string
      nameEn?: string
      image?: string | null
      club: {
        id: string
        slug: string
        nameFa: string
        nameEn: string
        image?: string | null
        addressFa?: string | null
        addressEn?: string | null
        phone?: string | null
        cancellationWindowHours: number
        insideWindowRefundBps?: number
        rescheduleWindowHours?: number
      }
    }
  }
}

interface CoachSessionRow {
  id: string
  status: string
  date: string
  startTime: string
  price?: number
  paymentStatus?: string | null
  payment?: { status?: string; amount?: number; metadataJson?: string | null } | null
  coach: {
    id: string
    nameFa?: string
    nameEn?: string
    photo?: string | null
    club?: { cancellationWindowHours?: number | null } | null
  }
}

interface PackageBookingRow {
  id: string
  status: string
  createdAt: string
  price: number
  paymentStatus?: string | null
  payment?: { status?: string; amount?: number; method?: string | null } | null
  package: {
    id: string
    title: string
    startDate?: string | null
    timesJson?: string | null
    club: {
      id: string
      slug: string
      nameFa?: string
      nameEn?: string
      addressFa?: string | null
      addressEn?: string | null
      phone?: string | null
      image?: string | null
    }
    court?: { image?: string | null } | null
  }
}

type HistoryKind = 'court' | 'coach' | 'package'
type HistoryItem = {
  id: string
  kind: HistoryKind
  status: string
  date: string
  title: string
  subtitle: string
  address: string
  phone: string
  timeLabel: string
  startTime: string
  endTime?: string
  sessionTieBreaker: string
  price: number
  trackingCode: string
  paymentStatus?: string | null
  /** Cash at the club (active, or cancelled with a desk-cash return) — never a wallet refund. */
  cashAtClub?: boolean
  paymentMethod?: string | null
  bookingPaymentMethod?: string | null
  holdExpired?: boolean
  slug?: string
  clubId?: string
  packageId?: string
  coachId?: string
  image?: string
  equipmentLines: string[]
  seasonLabel: string
  raw: CourtBooking | null
  reviewEligible?: boolean
  hasReview?: boolean
}

const { t } = useI18n()
const localePath = useLocalePath()
const { localizedField } = useLocalizedField()
const { formatCurrency, formatTimeRange, formatTimeLabel, formatNumber, formatYear, formatIsoDate, formatFaDigits, formatWeekday, formatDayNumber, formatMonth, formatPhone } = useFormatters()
const { today } = useLocalDate()
const { fetchErrorMessage } = useFetchError()
const { pilotNoCoach, packagesEnabled } = usePilotFlags()
const { startChat, starting: chatStarting } = useStartChat('ATHLETE')
const chatStartError = ref('')

async function openHistoryChat(item: HistoryItem) {
  chatStartError.value = ''
  try {
    if (item.kind === 'package' && item.packageId) {
      await startChat({ kind: 'PACKAGE_GROUP', packageId: item.packageId })
      return
    }
    if (item.kind === 'coach' && item.coachId) {
      await startChat({ kind: 'COACH_ATHLETE', coachId: item.coachId })
      return
    }
    if (item.clubId) {
      await startChat({ kind: 'CLUB_ATHLETE', clubId: item.clubId })
    }
  } catch {
    chatStartError.value = t('chat.startFailed')
  }
}
const { data, pending, error, refresh } = await useAuthedFetch<{
  courtBookings?: CourtBooking[]
  coachSessions?: CoachSessionRow[]
  packageBookings?: PackageBookingRow[]
}>('/api/bookings/mine')
const { data: wallet } = await useAuthedFetch<{ balance?: number }>('/api/wallet', { lazy: true })
const {
  paymentStatusLabel,
  paymentStatusBadgeClass,
  isPayAtClubStatus,
  paidHonestyNote,
} = useBookingLabels()
const { onlineEnabled, startCheckout, canPayOnline, canCoverWithWallet, canSplitWithWallet, isPaid } = useCheckout()
const payingId = ref<string | null>(null)
const actionError = ref('')
const paymentFlash = ref('')
const paymentFlashTone = ref<'success' | 'error'>('success')
const rescheduleTarget = ref<CourtBooking | null>(null)
const rescheduleDate = ref(today())
const rescheduleSlotId = ref('')
const reschedulePending = ref(false)
const rescheduleDayChips = computed(() => {
  const start = today()
  const [year, month, day] = start.split('-').map(Number)
  const base = Date.UTC(year!, month! - 1, day!)
  const days: string[] = []
  for (let i = 0; i < 7; i++) {
    days.push(new Date(base + i * 86400000).toISOString().slice(0, 10))
  }
  if (rescheduleDate.value && !days.includes(rescheduleDate.value)) days.push(rescheduleDate.value)
  return days
})
type DisplayStatus = AthleteHistoryDisplayStatus
type StatusFilter = 'all' | 'unpaid' | 'paid' | 'cancelled'
type TimeFilter = 'upcoming' | 'past' | 'all'
const statusFilter = ref<StatusFilter>('all')
/** HTML prototype: پیش‌رو / گذشته / همه — AND with payment status chips. */
const timeFilter = ref<TimeFilter>('upcoming')
const monthAnchor = ref(today())
const selectedDayIso = ref<string | null>(null)
const detailKey = ref<string | null>(null)
const confirmingCancel = ref(false)
const cancelPending = ref(false)
const noticeBody = ref('')
const reviewSheetOpen = ref(false)
const reviewTarget = ref<{ bookingId: string; clubName: string; clubSlug: string } | null>(null)

const PERSIAN_WEEKDAYS = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'] as const
const viewYear = ref(1404)
const viewMonth = ref(1)

function syncCalFromAnchor() {
  const j = isoToJalaali(monthAnchor.value || today())
  viewYear.value = j.jy
  viewMonth.value = j.jm
}
watch(monthAnchor, syncCalFromAnchor, { immediate: true })

const monthLabel = computed(() => `${PERSIAN_MONTHS[viewMonth.value - 1]} ${formatYear(viewYear.value)}`)

const calendarCells = computed(() => {
  const daysInMonth = jalaaliDaysInMonth(viewYear.value, viewMonth.value)
  const [gy, gm, gd] = jalaaliToIso(viewYear.value, viewMonth.value, 1).split('-').map(Number)
  const weekday = new Date(gy!, gm! - 1, gd!).getDay()
  const leadingBlanks = (weekday + 1) % 7
  const cells: Array<{ day: number | null; iso: string | null }> = []
  for (let i = 0; i < leadingBlanks; i++) cells.push({ day: null, iso: null })
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push({ day, iso: jalaaliToIso(viewYear.value, viewMonth.value, day) })
  }
  while (cells.length % 7 !== 0) cells.push({ day: null, iso: null })
  return cells
})

function prevMonth() {
  selectedDayIso.value = null
  if (viewMonth.value === 1) {
    viewMonth.value = 12
    viewYear.value -= 1
  }
  else {
    viewMonth.value -= 1
  }
  monthAnchor.value = jalaaliToIso(viewYear.value, viewMonth.value, 1)
}

function nextMonth() {
  selectedDayIso.value = null
  if (viewMonth.value === 12) {
    viewMonth.value = 1
    viewYear.value += 1
  }
  else {
    viewMonth.value += 1
  }
  monthAnchor.value = jalaaliToIso(viewYear.value, viewMonth.value, 1)
}

function selectDay(iso: string) {
  // Keep the tapped day selected (second tap clears). Do not bounce monthAnchor first —
  // that remount feel made the highlight look like it disappeared.
  if (selectedDayIso.value === iso) {
    selectedDayIso.value = null
    return
  }
  selectedDayIso.value = iso
  const j = isoToJalaali(iso)
  if (j.jy !== viewYear.value || j.jm !== viewMonth.value) {
    viewYear.value = j.jy
    viewMonth.value = j.jm
    monthAnchor.value = iso
  }
}

const route = useRoute()
const highlightBookingId = computed(() => {
  if (typeof route.query.booking === 'string') return route.query.booking
  if (typeof route.query.coachSession === 'string') return route.query.coachSession
  if (typeof route.query.packageBooking === 'string') return route.query.packageBooking
  return ''
})

function paymentFlashForOutcome(
  outcome: string,
  bookings: CourtBooking[] | undefined,
): { tone: 'success' | 'error'; text: string } | null {
  if (outcome === 'success') {
    return { tone: 'success', text: t('booking.paymentSuccessRich') }
  }
  if (outcome === 'cancelled') {
    const id = typeof route.query.booking === 'string' ? route.query.booking : ''
    const row = id && bookings ? bookings.find((b) => b.id === id) : null
    if (row && athleteEffectiveBookingStatus(row) === 'CANCELLED') {
      return { tone: 'error', text: t('booking.receiptCancelled') }
    }
    return { tone: 'error', text: t('booking.paymentGatewayAbortedRetry') }
  }
  if (outcome === 'error') {
    return { tone: 'error', text: t('booking.paymentError') }
  }
  return null
}

watch(
  () => route.query.payment,
  async (value) => {
    if (typeof value === 'string' && value) await refresh()
    const flash = typeof value === 'string' ? paymentFlashForOutcome(value, data.value?.courtBookings) : null
    if (flash) {
      paymentFlashTone.value = flash.tone
      paymentFlash.value = flash.text
    }
  },
  { immediate: true },
)

watch(
  () => data.value?.courtBookings,
  () => {
    const value = route.query.payment
    if (typeof value !== 'string' || !value) return
    const flash = paymentFlashForOutcome(value, data.value?.courtBookings)
    if (flash) {
      paymentFlashTone.value = flash.tone
      paymentFlash.value = flash.text
    }
  },
)

const { data: replacementSlots, refresh: refreshSlots } = await useAuthedFetch<Array<{
  id: string
  startTime: string
  endTime?: string
  court: { nameFa?: string; nameEn?: string }
}>>('/api/slots/available', {
  query: computed(() => ({
    club: rescheduleTarget.value?.slot?.court?.club?.slug,
    date: rescheduleDate.value,
  })),
  immediate: false,
})

const rescheduleWindowHours = computed(() =>
  rescheduleTarget.value?.slot?.court?.club?.rescheduleWindowHours ?? 24,
)

/** Available API omits past slots only — hide ones still inside the club reschedule window. */
const visibleReplacementSlots = computed(() => {
  const date = rescheduleDate.value
  const hours = rescheduleWindowHours.value
  return (replacementSlots.value || []).filter((slot) =>
    canManageReservation(date, slot.startTime, hours),
  )
})

const rescheduleEmptyMessage = computed(() => {
  if (!rescheduleTarget.value || !replacementSlots.value) return ''
  if (replacementSlots.value.length === 0) return t('booking.noSlots')
  if (visibleReplacementSlots.value.length === 0) return t('booking.noSlotsInWindow')
  return ''
})

watch(rescheduleDate, () => {
  if (!rescheduleTarget.value) return
  rescheduleSlotId.value = ''
  actionError.value = ''
})

watch(visibleReplacementSlots, (slots) => {
  if (rescheduleSlotId.value && !slots.some((slot) => slot.id === rescheduleSlotId.value)) {
    rescheduleSlotId.value = ''
  }
})

async function openReschedule(booking: CourtBooking) {
  actionError.value = ''
  rescheduleTarget.value = booking
  rescheduleDate.value = booking.slot.date
  rescheduleSlotId.value = ''
  await refreshSlots()
}

function closeReschedule() {
  if (reschedulePending.value) return
  rescheduleTarget.value = null
  rescheduleSlotId.value = ''
  actionError.value = ''
}

function itemKey(item: HistoryItem) {
  return `${item.kind}-${item.id}`
}

function openDetail(item: HistoryItem) {
  actionError.value = ''
  confirmingCancel.value = false
  detailKey.value = itemKey(item)
}

function closeDetail() {
  if (cancelPending.value) return
  detailKey.value = null
  confirmingCancel.value = false
}

/** iOS Safari: let the AppModal leave transition finish before another sheet opens. */
function waitSheetLeave() {
  return new Promise((resolve) => setTimeout(resolve, 220))
}

async function rescheduleFromDetail(item: HistoryItem) {
  closeDetail()
  await waitSheetLeave()
  await openReschedule(item.raw as CourtBooking)
}

function closeNotice() {
  noticeBody.value = ''
}

async function confirmCancel() {
  const item = detailItem.value
  if (!item) return
  if (!canCancel(item)) {
    if (item.kind === 'court' || item.kind === 'coach') {
      const raw = item.raw
      const session = item.kind === 'coach'
        ? (data.value?.coachSessions || []).find((row) => row.id === item.id)
        : null
      const date = item.kind === 'court' ? raw?.slot?.date : session?.date
      const startTime = item.kind === 'court' ? raw?.slot?.startTime : session?.startTime
      const hours = item.kind === 'court'
        ? (raw?.slot?.court?.club?.cancellationWindowHours ?? 12)
        : (session?.coach?.club?.cancellationWindowHours ?? 12)
      if (
        date
        && startTime
        && canCancelReservation({ actor: 'athlete', date, startTime })
        && !canCancelReservation({
          actor: 'athlete',
          date,
          startTime,
          cancellationWindowHours: hours,
        })
      ) {
        actionError.value = t('booking.errors.cancellationWindowPassed')
      }
      else {
        actionError.value = t('booking.errors.slotAlreadyStarted')
      }
    }
    else {
      actionError.value = t('booking.errors.slotAlreadyStarted')
    }
    confirmingCancel.value = false
    return
  }
  const { kind, id } = item
  cancelPending.value = true
  actionError.value = ''
  try {
    const endpoint = kind === 'court'
      ? `/api/bookings/${id}/cancel`
      : kind === 'coach'
        ? `/api/coach-sessions/${id}/cancel`
        : `/api/package-bookings/${id}/cancel`
    const result = await $fetch<{
      refund?: {
        walletCredited?: boolean
        refunded?: boolean
        gatewayRefunded?: boolean
        refundChannel?: string | null
        deskCashReturn?: string | null
        reversePending?: boolean
      }
      moneyOutcome?: 'full_wallet_refund' | 'partial_wallet_refund' | 'zero_refund'
    }>(endpoint, { method: 'PATCH' })
    const noticeKey = athleteCancelNoticeKey({
      moneyOutcome: result.moneyOutcome,
      walletCredited: result.refund?.walletCredited,
      refunded: result.refund?.refunded,
      gatewayRefunded: result.refund?.gatewayRefunded,
      refundChannel: result.refund?.refundChannel,
      deskCashReturn: result.refund?.deskCashReturn,
      reversePending: result.refund?.reversePending,
      paymentAmount: item.price,
    })
    const notice = noticeKey ? t(noticeKey) : ''
    cancelPending.value = false
    closeDetail()
    await refresh()
    if (notice) {
      await waitSheetLeave()
      noticeBody.value = notice
    }
  }
  catch (err: unknown) {
    const raw = fetchErrorMessage(err, t('booking.actionFailed'))
    const pendingKey = athleteCancelErrorNoticeKey(raw)
    actionError.value = pendingKey ? t(pendingKey) : raw
    confirmingCancel.value = false
  }
  finally {
    cancelPending.value = false
  }
}

async function payBooking(item: HistoryItem, useWallet: boolean | 'full' | 'partial' = false) {
  if (payingId.value) return
  payingId.value = item.id
  actionError.value = ''
  try {
    await startCheckout(
      item.kind === 'coach'
        ? { coachSessionId: item.id, useWallet }
        : item.kind === 'package'
          ? { packageBookingId: item.id, useWallet }
          : { bookingId: item.id, useWallet },
    )
    await refresh()
  }
  catch (err: unknown) {
    actionError.value = fetchErrorMessage(err, t('booking.actionFailed'))
  }
  finally {
    payingId.value = null
  }
}

async function rescheduleCourt() {
  if (!rescheduleTarget.value || !rescheduleSlotId.value) return
  const target = visibleReplacementSlots.value.find((slot) => slot.id === rescheduleSlotId.value)
  if (!target || !canManageReservation(rescheduleDate.value, target.startTime, rescheduleWindowHours.value)) {
    actionError.value = t('booking.errors.startTimeTooSoon')
    rescheduleSlotId.value = ''
    return
  }
  if (!canManageReservation(
    rescheduleTarget.value.slot.date,
    rescheduleTarget.value.slot.startTime,
    rescheduleWindowHours.value,
  )) {
    actionError.value = t('booking.errors.rescheduleWindowPassed')
    return
  }
  actionError.value = ''
  reschedulePending.value = true
  try {
    await $fetch(`/api/bookings/${rescheduleTarget.value.id}/reschedule`, {
      method: 'PATCH',
      body: { slotId: rescheduleSlotId.value },
    })
    rescheduleTarget.value = null
    rescheduleSlotId.value = ''
    actionError.value = ''
    await refresh()
  }
  catch (err: unknown) {
    actionError.value = fetchErrorMessage(err, t('booking.actionFailed'))
  }
  finally {
    reschedulePending.value = false
  }
}

function paymentOf(row: { payment?: { status?: string } | null; paymentStatus?: string | null }) {
  return row.payment?.status || row.paymentStatus || null
}

function openReviewSheet(item: HistoryItem) {
  if (!item.reviewEligible || item.kind !== 'court') return
  reviewTarget.value = {
    bookingId: item.id,
    clubName: item.title,
    clubSlug: item.slug || '',
  }
  reviewSheetOpen.value = true
}

async function onReviewSubmitted() {
  reviewSheetOpen.value = false
  reviewTarget.value = null
  await refresh()
}

function monthKeyJalali(iso: string) {
  const j = isoToJalaali(iso)
  return `${j.jy}-${String(j.jm).padStart(2, '0')}`
}

const historyItems = computed((): HistoryItem[] => {
  const items: HistoryItem[] = []
  for (const b of (data.value?.courtBookings || []) as CourtBooking[]) {
    const courtName = formatFaDigits(localizedField(b.slot.court, 'nameFa', 'nameEn'))
    const clubName = localizedField(b.slot.court.club, 'nameFa', 'nameEn')
    const equipLines = (b.bookingEquipments || []).map((row) => {
      const name = row.equipment ? formatFaDigits(localizedField(row.equipment, 'nameFa', 'nameEn')) : ''
      if (!name) return ''
      const qty = Math.max(1, row.quantity || 1)
      return t('athlete.historyEquipmentQty', { qty: formatNumber(qty), name })
    }).filter(Boolean) as string[]
    const payStatus = athleteBookingPaymentStatus(b)
    const effectiveStatus = athleteEffectiveBookingStatus(b)
    items.push({
      id: b.id,
      kind: 'court',
      status: effectiveStatus,
      date: b.slot.date,
      title: clubName || courtName,
      subtitle: courtName,
      address: localizedField(b.slot.court.club, 'addressFa', 'addressEn') || '',
      phone: b.slot.court.club.phone || '',
      timeLabel: formatTimeLabel(b.slot.startTime),
      startTime: b.slot.startTime,
      endTime: b.slot.endTime,
      sessionTieBreaker: courtName,
      price: athleteListPrice({
        meta: parseSeriesPaymentMeta(b.payment?.metadataJson),
        paymentAmount: b.payment?.amount,
        slotPrice: b.slot.price || 0,
      }),
      trackingCode: bookingTrackingCode(b.id),
      paymentStatus: payStatus,
      paymentMethod: b.payment?.method ?? null,
      bookingPaymentMethod: b.paymentMethod ?? null,
      cashAtClub: isCashPaidBooking({
        paymentMethod: b.payment?.method,
        bookingPaymentMethod: b.paymentMethod,
        paymentStatus: payStatus,
      }) || (
        (b.payment?.method === 'CASH' || (!b.payment?.method && b.paymentMethod === 'CASH'))
        && payStatus === 'REFUNDED'
        && readRefundChannel(b.payment?.metadataJson) === 'desk_cash'
      ),
      holdExpired: isHoldExpiredPaymentFailure({
        status: payStatus,
        failReason: readPaymentFailReason(b.payment?.metadataJson),
        cancellationReason: b.cancellationReason,
      }),
      slug: b.slot.court.club.slug,
      clubId: b.slot.court.club.id,
      image: b.slot.court.image || b.slot.court.club.image || '/placeholders/club.svg',
      equipmentLines: equipLines,
      seasonLabel: b.seasonBookingId && b.seasonSessionCount && b.seasonSessionCount > 1
        ? t('booking.seasonSeriesLabel', { count: formatNumber(b.seasonSessionCount) })
        : '',
      hasReview: Boolean(b.review?.id),
      reviewEligible: isBookingEligibleForClubReview({
        status: effectiveStatus,
        noShowAt: b.noShowAt,
        review: b.review,
        slot: b.slot,
      }),
      raw: b,
    })
  }
  // Package history stays frozen; coach sessions list only when the coach product is on.
  if (!pilotNoCoach.value) {
    for (const s of (data.value?.coachSessions || []) as CoachSessionRow[]) {
      items.push({
        id: s.id,
        kind: 'coach',
        status: athleteEffectiveBookingStatus(s),
        date: s.date,
        title: localizedField(s.coach, 'nameFa', 'nameEn'),
        subtitle: t('home.findCoach'),
        address: '',
        phone: '',
        timeLabel: formatTimeLabel(s.startTime),
        startTime: s.startTime,
        sessionTieBreaker: localizedField(s.coach, 'nameFa', 'nameEn'),
        price: athleteListPrice({
          meta: parseSeriesPaymentMeta(s.payment?.metadataJson),
          paymentAmount: s.payment?.amount,
          slotPrice: s.price || 0,
        }),
        trackingCode: bookingTrackingCode(s.id),
        paymentStatus: athleteBookingPaymentStatus(s),
        coachId: s.coach.id,
        image: s.coach.photo || '/placeholders/coach.svg',
        equipmentLines: [],
        seasonLabel: '',
        raw: null,
      })
    }
  }
  for (const p of data.value?.packageBookings || []) {
    const date = p.package.startDate || p.createdAt.slice(0, 10)
    let startTime = ''
    if (p.package.timesJson) {
      try {
        const times = JSON.parse(p.package.timesJson) as unknown
        if (Array.isArray(times) && typeof times[0] === 'string') startTime = times[0].slice(0, 5)
        else if (times && typeof times === 'object') {
          const firstDay = Object.values(times as Record<string, unknown>)[0]
          if (Array.isArray(firstDay) && typeof firstDay[0] === 'string') startTime = firstDay[0].slice(0, 5)
          else if (firstDay && typeof firstDay === 'object') {
            startTime = String((firstDay as { startTime?: unknown }).startTime || '').slice(0, 5)
          }
        }
      }
      catch {
        startTime = ''
      }
    }
    const clubName = localizedField(p.package.club, 'nameFa', 'nameEn')
    items.push({
      id: p.id,
      kind: 'package',
      status: p.status,
      date,
      title: clubName || p.package.title,
      subtitle: p.package.title,
      address: localizedField(p.package.club, 'addressFa', 'addressEn') || '',
      phone: p.package.club.phone || '',
      timeLabel: startTime ? formatTimeLabel(startTime) : '',
      startTime,
      sessionTieBreaker: p.package.title,
      price: p.payment?.amount ?? p.price,
      trackingCode: bookingTrackingCode(p.id),
      paymentStatus: p.payment?.status || p.paymentStatus,
      paymentMethod: p.payment?.method || null,
      slug: p.package.club.slug,
      clubId: p.package.club.id,
      packageId: p.package.id,
      image: p.package.court?.image || p.package.club.image || '/placeholders/club.svg',
      equipmentLines: [],
      seasonLabel: '',
      raw: null,
    })
  }
  return items
})

const detailItem = computed(() =>
  historyItems.value.find((item) => itemKey(item) === detailKey.value) || null,
)

watch(
  [historyItems, highlightBookingId],
  async () => {
    const id = highlightBookingId.value
    if (!id) return
    const item = historyItems.value.find((row) => row.id === id)
    if (!item) return
    monthAnchor.value = item.date
    selectedDayIso.value = item.date
    await nextTick()
    if (!import.meta.client) return
    document.getElementById(`booking-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  },
  { immediate: true },
)

const visibleHistory = computed(() => {
  // Scope to the visible Jalali month so past months do not dump into the list.
  const key = `${viewYear.value}-${String(viewMonth.value).padStart(2, '0')}`
  return historyItems.value.filter((item) => monthKeyJalali(item.date) === key)
})

function historyStatus(item: HistoryItem): 'done' | 'pending' | 'cancelled' {
  if (item.status === 'CANCELLED') return 'cancelled'
  if (item.date < today()) return 'done'
  return 'pending'
}

/** Badge / dot status: booking status first; payment only when the reservation is still live. */
function displayStatus(item: HistoryItem): DisplayStatus {
  return athleteHistoryDisplayStatus(item, today())
}

const STATUS_LABEL_KEY: Record<DisplayStatus, string> = {
  paid: 'athlete.historyStatusPaid',
  unpaid: 'athlete.historyStatusUnpaid',
  done: 'athlete.historyStatusDone',
  cancelled: 'athlete.historyStatusCancelled',
}

const STATUS_NOTE_KEY: Record<DisplayStatus, string> = {
  paid: 'athlete.historyNotePaid',
  unpaid: 'athlete.historyNoteUnpaid',
  done: 'athlete.historyNoteDone',
  cancelled: 'athlete.historyNoteCancelled',
}

function statusNoteKey(item: HistoryItem) {
  if (item.status === 'CANCELLED' && item.holdExpired) return 'athlete.historyNoteHoldExpired'
  return STATUS_NOTE_KEY[displayStatus(item)]
}

/** Literal names so Tailwind keeps these `@layer components` classes in the build. */
const DOT_CLASS: Record<DisplayStatus, string> = {
  paid: 'canva-history-dot-paid',
  unpaid: 'canva-history-dot-unpaid',
  done: 'canva-history-dot-done',
  cancelled: 'canva-history-dot-cancelled',
}

const BADGE_CLASS: Record<DisplayStatus, string> = {
  paid: 'canva-history-badge-paid',
  unpaid: 'canva-history-badge-unpaid',
  done: 'canva-history-badge-done',
  cancelled: 'canva-history-badge-cancelled',
}

const legendStatuses: DisplayStatus[] = ['paid', 'unpaid', 'done', 'cancelled']

const timeChips: Array<{ value: TimeFilter; labelKey: string }> = [
  { value: 'upcoming', labelKey: 'athlete.historyTimeUpcoming' },
  { value: 'past', labelKey: 'athlete.historyTimePast' },
  { value: 'all', labelKey: 'athlete.historyFilterAllTimes' },
]

const statusChips: Array<{ value: StatusFilter; labelKey: string }> = [
  { value: 'all', labelKey: 'athlete.historyFilterAllStatuses' },
  { value: 'unpaid', labelKey: 'athlete.historyStatusUnpaid' },
  { value: 'paid', labelKey: 'athlete.historyStatusPaid' },
  { value: 'cancelled', labelKey: 'athlete.historyStatusCancelled' },
]

const summary = computed(() => {
  const todayIso = today()
  const monthItems = visibleHistory.value
  const timeScoped = filterBookingsByTime(monthItems, timeFilter.value, todayIso)
  const live = timeScoped.filter((item) => item.status !== 'CANCELLED' && item.date >= todayIso)
  return {
    upcoming: live.length,
    unpaid: live.filter((item) => displayStatus(item) === 'unpaid').length,
    cancelled: timeScoped.filter((item) => displayStatus(item) === 'cancelled').length,
  }
})

const dayStatuses = computed(() => {
  const map = new Map<string, DisplayStatus[]>()
  for (const item of visibleHistory.value) {
    const list = map.get(item.date) || []
    const status = displayStatus(item)
    if (!list.includes(status)) list.push(status)
    map.set(item.date, list)
  }
  return map
})

function statusesOn(iso: string | null) {
  return (iso && dayStatuses.value.get(iso)) || []
}

function dayAriaLabel(iso: string) {
  const count = visibleHistory.value.filter((item) => item.date === iso).length
  const base = `${formatIsoDate(iso)}، ${formatWeekday(iso)}`
  return count ? `${base}، ${t('athlete.historyCount', { count: formatNumber(count) })}` : base
}

const filteredItems = computed(() => {
  let list = visibleHistory.value
  if (selectedDayIso.value) {
    list = list.filter((item) => item.date === selectedDayIso.value)
  }
  else if (statusFilter.value !== 'all') {
    list = list.filter((item) => displayStatus(item) === statusFilter.value)
  }
  else {
    list = filterBookingsByTime(list, timeFilter.value, today())
  }
  return sortBookingHistoryItems(
    list.map((item) => ({
      ...item,
      tieBreaker: item.sessionTieBreaker,
    })),
    timeFilter.value,
    today(),
  )
})
const panelKey = ref<string | null>(null)
watch(detailKey, (k) => { if (k) panelKey.value = k })
const panelItem = computed(() => {
  const item = filteredItems.value.find((i) => itemKey(i) === panelKey.value) || filteredItems.value[0]
  return item ? { key: itemKey(item), item } : null
})

const hasAnyBookings = computed(() => visibleHistory.value.length > 0)

const listTitle = computed(() => selectedDayIso.value
  ? t('athlete.historyDayList', { date: formatIsoDate(selectedDayIso.value) })
  : t('athlete.historyMonthList', { month: monthLabel.value }))

const historyEmptyTitle = computed(() => {
  if (selectedDayIso.value) return t('athlete.historyEmptyDay')
  if ((statusFilter.value !== 'all' || timeFilter.value !== 'all') && hasAnyBookings.value) {
    return t('athlete.historyEmptyStatus')
  }
  return t('athlete.historyEmptyMonth')
})

const historyEmptyBody = computed(() => {
  if (selectedDayIso.value) {
    return hasAnyBookings.value
      ? t('athlete.historyEmptyDayFilterBody')
      : t('athlete.historyEmptyDayBody')
  }
  if ((statusFilter.value !== 'all' || timeFilter.value !== 'all') && hasAnyBookings.value) {
    return t('athlete.historyEmptyStatusBody')
  }
  return t('athlete.historyEmptyMonthBody')
})

function clearListFilters() {
  selectedDayIso.value = null
  statusFilter.value = 'all'
  // Empty CTA is «نمایش همه رزروها» — match HTML «همه», not reset to پیش‌رو.
  timeFilter.value = 'all'
}

function rebookTo(item: HistoryItem) {
  if (item.kind === 'coach') {
    return item.coachId
      ? localePath(`/book/coach/${item.coachId}`)
      : localePath('/coaches')
  }
  if (!item.slug) return localePath('/clubs')
  /** Club detail hydrates from `date` / `slot` / `court` / `time` (legacy book redirect + rebook). */
  const todayIso = today()
  const priorDate = item.date || ''
  const date = priorDate && priorDate >= todayIso ? priorDate : todayIso
  const query: Record<string, string> = { date }
  const courtId = item.raw?.slot?.court?.id
  if (courtId) query.court = courtId
  const slotId = item.raw?.slot?.id
  const startTime = item.raw?.slot?.startTime?.slice(0, 5)
  // Same-day rebook can reuse the prior slot id when still FREE.
  if (priorDate >= todayIso && slotId) {
    query.slot = slotId
  }
  else if (startTime) {
    // Past booking: match free slot(s) with the same clock time on the new date.
    query.time = startTime
  }
  return localePath({ path: `/clubs/${item.slug}`, query })
}

function canCancel(item: HistoryItem) {
  if (item.status === 'CANCELLED' || historyStatus(item) !== 'pending') return false
  if (item.kind === 'court') {
    const slot = item.raw?.slot
    if (!slot) return false
    const hours = slot.court?.club?.cancellationWindowHours ?? 12
    return canCancelReservation({
      actor: 'athlete',
      date: slot.date,
      startTime: slot.startTime,
      cancellationWindowHours: hours,
    })
  }
  if (item.kind === 'coach') {
    const session = (data.value?.coachSessions || []).find((row) => row.id === item.id)
    if (!session) return false
    const hours = session.coach?.club?.cancellationWindowHours ?? 12
    return canCancelReservation({
      actor: 'athlete',
      date: session.date,
      startTime: session.startTime,
      cancellationWindowHours: hours,
    })
  }
  if (item.kind === 'package') {
    // Server enforces first-session start; allow UI attempt until then.
    return true
  }
  return true
}

function cancelRefundBps(item: HistoryItem): number {
  if (item.kind === 'court') {
    const slot = item.raw?.slot
    if (!slot) return 10_000
    const hours = slot.court.club.cancellationWindowHours ?? 12
    if (canManageReservation(slot.date, slot.startTime, hours)) return 10_000
    return Math.max(0, Math.min(10_000, Number(slot.court.club.insideWindowRefundBps ?? 10_000)))
  }
  if (item.kind === 'coach') {
    const session = (data.value?.coachSessions || []).find((row) => row.id === item.id)
    if (!session) return 10_000
    const hours = session.coach?.club?.cancellationWindowHours ?? 12
    if (canManageReservation(session.date, session.startTime, hours)) return 10_000
    return 10_000
  }
  return 10_000
}

function readRefundChannel(raw?: string | null): string {
  if (!raw) return ''
  try {
    const meta = JSON.parse(raw) as { refundChannel?: unknown }
    return typeof meta.refundChannel === 'string' ? meta.refundChannel : ''
  }
  catch {
    return ''
  }
}

function cancelConfirmText(item: HistoryItem) {
  const key = athleteCancelConfirmKey({
    paymentMethod: item.paymentMethod,
    bookingPaymentMethod: item.bookingPaymentMethod,
    paymentStatus: item.paymentStatus,
    refundBps: cancelRefundBps(item),
    paymentAmount: item.price,
  })
  return key === 'booking.confirmCancelPartialRefund'
    ? t(key, { pct: formatNumber(Math.round(cancelRefundBps(item) / 100)) })
    : t(key)
}

/** Window warnings talk about wallet money — only for online/wallet-paid bookings. */
function walletRefundApplies(item: HistoryItem) {
  return !item.cashAtClub && isPaid(item.paymentStatus)
}

function cancelIsZeroRefund(item: HistoryItem) {
  return cancelRefundBps(item) <= 0
}

function cancelIsPartialRefund(item: HistoryItem) {
  const bps = cancelRefundBps(item)
  return bps > 0 && bps < 10_000
}

function canReschedule(item: HistoryItem) {
  if (item.kind !== 'court' || item.status === 'CANCELLED' || historyStatus(item) !== 'pending') return false
  const booking = item.raw
  if (!booking?.slot) return false
  const hours = booking.slot.court.club.rescheduleWindowHours ?? 24
  return canManageReservation(booking.slot.date, booking.slot.startTime, hours)
}

function canRebook(item: HistoryItem) {
  return item.status === 'CANCELLED' || historyStatus(item) === 'done'
}

function formatDetailDate(iso: string) {
  const j = isoToJalaali(iso)
  const pad = (n: number) => toPersianDigits(String(n).padStart(2, '0'))
  return `${formatYear(j.jy)}/${pad(j.jm)}/${pad(j.jd)} · ${formatWeekday(iso, 'long')}`
}

function dateLine(item: HistoryItem) {
  if (!item.timeLabel) return formatIsoDate(item.date)
  return `${formatIsoDate(item.date)} · ${t('athlete.historyAtTime')} ${item.timeLabel}`
}
</script>

<template>
  <div class="venus-page-stack">
    <CanvaAthleteChrome>
      <NuxtLink :to="localePath('/athlete/notifications')" :aria-label="t('notifications.title')">
        <AppIcon name="notifications" size="sm" />
      </NuxtLink>
    </CanvaAthleteChrome>

    <div class="canva-history-ph">
      <h1 class="canva-history-title">{{ t('athlete.historyTitle') }}</h1>
    <div v-if="!selectedDayIso" class="canva-history-ph-filters">
      <div class="canva-history-filter-row">
        <span class="canva-history-filter-label" id="athlete-history-time-filter-label">{{ t('athlete.historyTimeFilterGroup') }}</span>
        <div
          class="canva-history-chips canva-history-ph-tabs canva-history-filter-chips"
          role="group"
          aria-labelledby="athlete-history-time-filter-label"
        >
          <button
            v-for="chip in timeChips"
            :key="`time-${chip.value}`"
            type="button"
            class="canva-history-chip"
            :class="{ 'canva-history-chip-on': timeFilter === chip.value }"
            :aria-pressed="timeFilter === chip.value"
            @click="timeFilter = chip.value"
          >
            {{ t(chip.labelKey) }}
          </button>
        </div>
      </div>
      <div class="canva-history-filter-row">
        <span class="canva-history-filter-label" id="athlete-history-status-filter-label">{{ t('athlete.historyFilterGroup') }}</span>
        <div
          class="canva-history-chips canva-history-ph-tabs canva-history-ph-status canva-history-filter-chips"
          role="group"
          aria-labelledby="athlete-history-status-filter-label"
        >
          <button
            v-for="chip in statusChips"
            :key="chip.value"
            type="button"
            class="canva-history-chip"
            :class="{ 'canva-history-chip-on': statusFilter === chip.value }"
            :aria-pressed="statusFilter === chip.value"
            @click="statusFilter = chip.value"
          >
            {{ t(chip.labelKey) }}
          </button>
        </div>
      </div>
    </div>
    </div>

    <div class="canva-history-sum" :aria-label="t('athlete.historySummaryAria')">
      <div>
        <span>{{ t('athlete.historySummaryUpcoming') }}</span>
        <b class="canva-history-sum-paid">{{ formatNumber(summary.upcoming) }}</b>
      </div>
      <div>
        <span>{{ t('athlete.historySummaryUnpaid') }}</span>
        <b class="canva-history-sum-unpaid">{{ formatNumber(summary.unpaid) }}</b>
      </div>
      <div>
        <span>{{ t('athlete.historySummaryCancelled') }}</span>
        <b class="canva-history-sum-cancelled">{{ formatNumber(summary.cancelled) }}</b>
      </div>
    </div>

    <div class="canva-history-desktop">
    <section :aria-label="t('athlete.historyCalendarAria')">
      <div class="canva-history-cal">
        <h3 class="canva-history-cal-title">{{ t('athlete.historyCalendarAria') }}</h3>
        <div class="canva-history-cal-nav">
          <button type="button" class="canva-history-cal-nav-btn" :aria-label="t('calendar.prevMonth')" @click="prevMonth">
            <AppIcon name="chevron_right" size="sm" />
          </button>
          <p class="canva-history-cal-month">{{ monthLabel }}</p>
          <button type="button" class="canva-history-cal-nav-btn" :aria-label="t('calendar.nextMonth')" @click="nextMonth">
            <AppIcon name="chevron_left" size="sm" />
          </button>
        </div>
        <div class="canva-history-cal-weekdays">
          <span v-for="wd in PERSIAN_WEEKDAYS" :key="wd">{{ wd }}</span>
        </div>
        <div class="canva-history-cal-grid">
          <template v-for="(cell, index) in calendarCells" :key="index">
            <button
              v-if="cell.day && cell.iso"
              type="button"
              class="canva-history-cal-day"
              :class="{
                'canva-history-cal-day-active': cell.iso === selectedDayIso,
                'canva-history-cal-day-today': cell.iso === today(),
                'canva-history-cal-day-dotted': statusesOn(cell.iso).length > 0,
              }"
              :aria-label="dayAriaLabel(cell.iso)"
              :aria-pressed="cell.iso === selectedDayIso"
              @click="selectDay(cell.iso!)"
            >
              <span>{{ formatNumber(cell.day) }}</span>
              <span v-if="statusesOn(cell.iso).length" class="canva-history-cal-dots" aria-hidden="true">
                <i
                  v-for="status in statusesOn(cell.iso)"
                  :key="status"
                  class="canva-history-dot"
                  :class="DOT_CLASS[status]"
                />
              </span>
            </button>
            <span v-else class="canva-history-cal-day canva-history-cal-day-empty" />
          </template>
        </div>
        <div class="canva-history-legend">
          <span v-for="status in legendStatuses" :key="status">
            <i class="canva-history-dot" :class="DOT_CLASS[status]" />{{ t(STATUS_LABEL_KEY[status]) }}
          </span>
        </div>
      </div>
      <p class="canva-history-hint">{{ t('athlete.historyCalHint') }}</p>
      <div v-if="panelItem" class="canva-history-panel">
        <div class="canva-history-panel-banner">
          <img v-if="panelItem.item.image" :src="panelItem.item.image" alt="">
          <div>
            <h4>{{ panelItem.item.title }}</h4>
            <small v-if="panelItem.item.address">{{ formatFaDigits(panelItem.item.address) }}</small>
          </div>
        </div>
        <p
          class="canva-history-sh-note"
          :class="{
            'canva-history-sh-note-warn': displayStatus(panelItem.item) === 'unpaid',
            'canva-history-sh-note-ok': displayStatus(panelItem.item) === 'paid',
          }"
        >{{ t(statusNoteKey(panelItem.item)) }}</p>
        <div class="canva-history-panel-kv"><span>{{ t('athlete.historyRowDate') }}</span><b>{{ formatIsoDate(panelItem.item.date) }} — <bdi dir="ltr" class="tabular-nums">{{ panelItem.item.timeLabel }}</bdi></b></div>
        <div class="canva-history-panel-kv"><span>{{ t('athlete.historyTotal') }}</span><b class="tabular-nums">{{ formatCurrency(panelItem.item.price) }}</b></div>
        <div class="canva-history-panel-kv"><span>{{ t('athlete.historyRowStatus') }}</span><b>{{ t(STATUS_LABEL_KEY[displayStatus(panelItem.item)]) }}</b></div>
        <div v-if="panelItem.item.phone" class="canva-history-panel-kv"><span>{{ t('athlete.historyClubInfo') }}</span><b><bdi dir="ltr" class="tabular-nums">{{ formatPhone(panelItem.item.phone) }}</bdi></b></div>
      </div>
    </section>

    <section class="canva-history-desktop-main" :aria-label="t('athlete.historyListAria')">
      <div class="canva-history-head">
        <h2 class="canva-history-list-title sr-only">{{ listTitle }}</h2>
        <button v-if="selectedDayIso" type="button" class="canva-history-show-all" @click="selectedDayIso = null">
          {{ t('athlete.historyShowAll') }}
        </button>
        <span v-else-if="filteredItems.length" class="canva-history-count sr-only">
          {{ t('athlete.historyCount', { count: formatNumber(filteredItems.length) }) }}
        </span>
      </div>

      <p
        v-if="paymentFlash"
        class="text-sm"
        :class="paymentFlashTone === 'success' ? 'canva-flash-success' : 'canva-flash-error'"
      >
        {{ paymentFlash }}
      </p>
      <p v-if="actionError && !rescheduleTarget && !detailItem" class="canva-flash-error">{{ actionError }}</p>

      <AppAsyncState :pending="pending" :error="error" :empty="Boolean(data) && !historyItems.length" skeleton-variant="table">
        <CanvaEmptyState
          v-if="!filteredItems.length"
          :title="historyEmptyTitle"
          :body="historyEmptyBody"
          doodle="seat"
        >
          <button
            v-if="(selectedDayIso || statusFilter !== 'all' || timeFilter !== 'all') && hasAnyBookings"
            type="button"
            class="canva-gate-btn-secondary mt-3 px-4 py-2 text-xs font-bold"
            @click="clearListFilters"
          >
            {{ t('athlete.historyShowAll') }}
          </button>
        </CanvaEmptyState>
        <div v-else class="canva-history-card-grid">
          <div
            v-for="item in filteredItems"
            :id="`booking-${item.id}`"
            :key="itemKey(item)"
            role="button"
            tabindex="0"
            class="canva-history-card"
            :class="{ 'canva-history-card-sel': itemKey(item) === panelItem?.key }"
            :aria-label="t('athlete.historyDetailsAria', { title: item.title, date: formatIsoDate(item.date) })"
            @click="openDetail(item)"
            @keydown.enter.self="openDetail(item)"
          >
            <img v-if="item.image" class="canva-history-card-thumb" :src="item.image" alt="" loading="lazy">
            <span class="canva-history-card-mid">
              <span class="canva-history-card-row">
                <span class="canva-history-card-title">{{ item.title }}</span>
                <span class="canva-history-badge" :class="BADGE_CLASS[displayStatus(item)]">
                  {{ t(STATUS_LABEL_KEY[displayStatus(item)]) }}
                </span>
              </span>
              <span class="canva-history-card-meta">
                <template v-if="item.subtitle">{{ item.subtitle }} · </template>{{ dateLine(item) }}
              </span>
              <span class="canva-history-card-meta">
                {{ t('booking.trackingCodeLabel') }}: <bdi dir="ltr" class="font-bold tabular-nums">{{ t('booking.trackingCodePrefix') }}-{{ formatFaDigits(item.trackingCode) }}</bdi>
              </span>
              <span class="canva-history-card-foot">
                <span class="canva-history-card-price">{{ formatCurrency(item.price) }}</span>
                <span class="canva-history-card-more">{{ t('athlete.historyDetails') }} ←</span>
              </span>
            </span>
            <span v-if="item.status !== 'CANCELLED'" class="canva-history-card-acts">
              <button
                v-if="onlineEnabled && canPayOnline(item.paymentStatus)"
                type="button"
                class="canva-gate-btn-primary"
                :disabled="payingId === item.id"
                @click.stop="payBooking(item)"
              >{{ t('booking.payNow') }}</button>
              <span v-else-if="displayStatus(item) === 'paid'" class="canva-history-badge canva-history-badge-paid">
                {{ t(STATUS_LABEL_KEY.paid) }}
              </span>
              <button
                v-if="canReschedule(item)"
                type="button"
                class="canva-gate-btn-secondary"
                @click.stop="openReschedule(item.raw as CourtBooking)"
              >{{ t('booking.reschedule') }}</button>
              <button
                v-if="canCancel(item)"
                type="button"
                class="canva-history-btn-outline"
                @click.stop="openDetail(item); confirmingCancel = true"
              >{{ t('athlete.historyCancel') }}</button>
              <button
                v-if="item.reviewEligible"
                type="button"
                class="canva-gate-btn-secondary"
                @click.stop="openReviewSheet(item)"
              >{{ t('reviews.fromHistoryCta') }}</button>
            </span>
          </div>
        </div>

        <template #empty>
          <div class="canva-result-sheet p-6 text-center">
            <div class="canva-auth-body relative z-[1]">
              <p class="font-bold text-brand-navy">{{ t('booking.emptyState') }}</p>
              <NuxtLink :to="localePath('/clubs')" class="canva-gate-btn-primary mt-4 inline-block">{{ t('booking.emptyStateCta') }}</NuxtLink>
            </div>
          </div>
        </template>
      </AppAsyncState>
    </section>
    </div>

    <AppModal
      :open="Boolean(detailItem)"
      popup-redesign
      sheet
      max-width-class="canva-phone-shell max-w-sm"
      :title="detailItem?.title || ''"
      :subtitle="t('athlete.upcomingCta')"
      @close="closeDetail"
    >
      <div v-if="detailItem" class="canva-auth-body space-y-3 px-5 pb-[max(1.5rem,var(--sz-safe-bottom))] pt-2">
        <div v-if="detailItem.address || detailItem.phone" class="canva-history-sh-club popup-redesign-summary">
          <div class="popup-redesign-summary-tx">
            <b>{{ t('athlete.historyClubInfo') }}</b>
            <small>
              <span v-if="detailItem.address">{{ formatFaDigits(detailItem.address) }}</span>
              <template v-if="detailItem.address && detailItem.phone"> · </template>
              <a v-if="detailItem.phone" :href="`tel:${detailItem.phone}`"><bdi dir="ltr" class="tabular-nums">{{ formatPhone(detailItem.phone) }}</bdi></a>
            </small>
          </div>
        </div>

        <div class="canva-history-sh-rows">
          <div class="canva-history-sh-row">
            <span>{{ t('booking.trackingCodeLabel') }}</span>
            <b dir="ltr" class="tabular-nums">{{ t('booking.trackingCodePrefix') }}-{{ formatFaDigits(detailItem.trackingCode) }}</b>
          </div>
          <div class="canva-history-sh-row">
            <span>{{ t('athlete.historyRowCourt') }}</span>
            <b>{{ detailItem.subtitle }}</b>
          </div>
          <div class="canva-history-sh-row">
            <span>{{ t('athlete.historyRowDate') }}</span>
            <b>{{ formatDetailDate(detailItem.date) }}</b>
          </div>
          <div class="canva-history-sh-row">
            <span>{{ t('athlete.historyRowTime') }}</span>
            <b class="tabular-nums"><bdi dir="ltr">{{ detailItem.endTime ? formatTimeRange(detailItem.startTime, detailItem.endTime) : detailItem.timeLabel }}</bdi></b>
          </div>
          <div v-if="detailItem.equipmentLines.length || detailItem.seasonLabel" class="canva-history-sh-row">
            <span>{{ t('athlete.historyRowExtras') }}</span>
            <b>{{ [...detailItem.equipmentLines, detailItem.seasonLabel].filter(Boolean).join('، ') }}</b>
          </div>
          <div class="canva-history-sh-row">
            <span>{{ t('athlete.historyRowStatus') }}</span>
            <b>
              <span class="canva-history-badge" :class="BADGE_CLASS[displayStatus(detailItem)]">
                {{ t(STATUS_LABEL_KEY[displayStatus(detailItem)]) }}
              </span>
            </b>
          </div>
        </div>

        <div class="canva-history-sh-total">
          <span>{{ t('athlete.historyTotal') }}</span>
          <b class="tabular-nums">{{ formatCurrency(detailItem.price) }}</b>
        </div>

        <p
          class="canva-history-sh-note"
          :class="{
            'canva-history-sh-note-warn': displayStatus(detailItem) === 'unpaid',
            'canva-history-sh-note-ok': displayStatus(detailItem) === 'paid',
          }"
        >
          {{ t(statusNoteKey(detailItem)) }}
          <template v-if="detailItem.status !== 'CANCELLED' && isPayAtClubStatus(detailItem.paymentStatus)">
            {{ t('booking.payAtClubDetail') }}
          </template>
          <template v-if="detailItem.status !== 'CANCELLED' && paidHonestyNote(detailItem.paymentStatus)">
            {{ paidHonestyNote(detailItem.paymentStatus) }}
          </template>
        </p>

        <p
          v-if="detailItem.status !== 'CANCELLED' && historyStatus(detailItem) === 'pending' && canCancel(detailItem) && walletRefundApplies(detailItem) && cancelIsZeroRefund(detailItem)"
          class="canva-history-sh-note canva-history-sh-note-warn"
        >
          {{ t('booking.refundNoneInsideWindow') }}
        </p>
        <p
          v-else-if="detailItem.status !== 'CANCELLED' && historyStatus(detailItem) === 'pending' && canCancel(detailItem) && walletRefundApplies(detailItem) && cancelIsPartialRefund(detailItem)"
          class="canva-history-sh-note canva-history-sh-note-warn"
        >
          {{ t('booking.refundPartialInsideWindow', { pct: formatNumber(Math.round(cancelRefundBps(detailItem) / 100)) }) }}
        </p>

        <p
          v-if="detailItem.cashAtClub"
          class="canva-history-sh-note canva-history-sh-note-warn"
        >
          {{ t('booking.cashSettleWithClub') }}
        </p>

        <p v-if="actionError" class="canva-flash-error text-start text-xs">{{ actionError }}</p>
        <p v-if="chatStartError" class="canva-flash-error text-start text-xs">{{ chatStartError }}</p>

        <p
          v-if="confirmingCancel"
          class="canva-history-sh-note canva-history-sh-note-warn"
        >
          {{ cancelConfirmText(detailItem) }}
        </p>
      </div>
      <template v-if="detailItem" #footer>
        <template v-if="confirmingCancel">
          <button
            type="button"
            class="canva-gate-btn-primary"
            :class="{ 'canva-cta-busy': cancelPending }"
            :aria-busy="cancelPending"
            @click="confirmCancel"
          >{{ cancelPending ? t('common.loading') : t('booking.confirmYes') }}</button>
          <button type="button" class="canva-gate-btn-secondary" :disabled="cancelPending" @click="confirmingCancel = false">
            {{ t('booking.confirmNo') }}
          </button>
        </template>
        <template v-else>
          <button
            v-if="detailItem.status !== 'CANCELLED' && onlineEnabled && canPayOnline(detailItem.paymentStatus)"
            type="button"
            class="canva-gate-btn-primary"
            :class="{ 'canva-cta-busy': payingId === detailItem.id }"
            :aria-busy="payingId === detailItem.id"
            @click="payBooking(detailItem)"
          >{{ payingId === detailItem.id ? t('booking.redirectingToGateway') : `${t('booking.payNow')} · ${formatCurrency(detailItem.price)}` }}</button>
          <div class="popup-redesign-foot-row">
            <button
              v-if="canReschedule(detailItem)"
              type="button"
              class="canva-gate-btn-secondary"
              @click="rescheduleFromDetail(detailItem)"
            >{{ t('booking.reschedule') }}</button>
            <button
              v-if="detailItem.kind !== 'package' || (packagesEnabled && detailItem.status === 'CONFIRMED')"
              type="button"
              class="canva-gate-btn-secondary"
              :disabled="chatStarting"
              @click="openHistoryChat(detailItem)"
            >{{ detailItem.kind === 'package' ? t('chat.classChat') : detailItem.kind === 'coach' ? t('chat.messageCoach') : t('chat.messageClub') }}</button>
          </div>
          <button
            v-if="detailItem.status !== 'CANCELLED' && canCoverWithWallet(wallet?.balance, detailItem.price, detailItem.paymentStatus)"
            type="button"
            class="canva-gate-btn-secondary"
            :disabled="payingId === detailItem.id"
            @click="payBooking(detailItem, true)"
          >{{ t('booking.payWithWallet') }}</button>
          <button
            v-if="detailItem.status !== 'CANCELLED' && canSplitWithWallet(wallet?.balance, detailItem.price, detailItem.paymentStatus)"
            type="button"
            class="canva-gate-btn-secondary"
            :disabled="payingId === detailItem.id"
            @click="payBooking(detailItem, 'partial')"
          >{{ t('booking.payWithWalletAndGateway') }}</button>
          <NuxtLink
            v-if="canRebook(detailItem)"
            :to="rebookTo(detailItem)"
            class="canva-gate-btn-primary text-center"
          >{{ t('athlete.historyRebook') }}</NuxtLink>
          <button
            v-if="detailItem.reviewEligible"
            type="button"
            class="canva-gate-btn-secondary"
            @click="openReviewSheet(detailItem)"
          >{{ t('reviews.fromHistoryCta') }}</button>
          <button
            v-if="canCancel(detailItem)"
            type="button"
            class="popup-redesign-btn-outline"
            @click="actionError = ''; confirmingCancel = true"
          >{{ t('athlete.historyCancel') }}</button>
        </template>
      </template>
    </AppModal>

    <ClubReviewSubmitSheet
      :open="reviewSheetOpen"
      :club-name="reviewTarget?.clubName || ''"
      :booking-id="reviewTarget?.bookingId || null"
      eligibility-code="eligible"
      @close="reviewSheetOpen = false"
      @submitted="onReviewSubmitted"
    />

    <AppModal
      :open="Boolean(rescheduleTarget)"
      popup-redesign
      redesign-tall
      sheet
      max-width-class="canva-phone-shell max-w-sm"
      :title="t('booking.rescheduleTitle')"
      @close="closeReschedule"
    >
      <div class="space-y-3 text-start">
        <span class="popup-redesign-lbl">{{ t('common.date') }}</span>
        <div class="popup-redesign-chips" role="listbox" :aria-label="t('common.date')">
          <button
            v-for="day in rescheduleDayChips"
            :key="day"
            type="button"
            class="popup-redesign-chip"
            :class="rescheduleDate === day ? 'is-on' : ''"
            @click="rescheduleDate = day"
          >
            {{ formatWeekday(day, 'long') }} {{ formatDayNumber(day) }} {{ formatMonth(day, 'short') }}
          </button>
        </div>
        <span class="popup-redesign-lbl">{{ t('booking.rescheduleFreeSlots') }}</span>
        <div class="space-y-2">
          <button
            v-for="slot in visibleReplacementSlots"
            :key="slot.id"
            type="button"
            class="popup-redesign-opt"
            :class="rescheduleSlotId === slot.id ? 'is-on' : ''"
            @click="actionError = ''; rescheduleSlotId = slot.id"
          >
            {{ formatFaDigits(localizedField(slot.court, 'nameFa', 'nameEn')) }} · <bdi dir="ltr" class="tabular-nums">{{ formatTimeRange(slot.startTime, slot.endTime) }}</bdi>
          </button>
          <p v-if="rescheduleEmptyMessage" class="text-sm text-brand-gray-600">
            {{ rescheduleEmptyMessage }}
          </p>
        </div>
      </div>
      <template #footer>
        <p v-if="actionError && rescheduleTarget" class="canva-flash-error text-start text-xs">{{ actionError }}</p>
        <button
          type="button"
          class="canva-gate-btn-primary w-full"
          :disabled="!rescheduleSlotId || reschedulePending"
          @click="rescheduleCourt"
        >
          {{ reschedulePending ? t('common.loading') : t('booking.confirmReschedule') }}
        </button>
        <button type="button" class="canva-gate-btn-secondary w-full" :disabled="reschedulePending" @click="closeReschedule">
          {{ t('common.close') }}
        </button>
      </template>
    </AppModal>

    <CanvaConfirmSheet
      :open="Boolean(noticeBody)"
      :title="t('booking.refundNoticeTitle')"
      :body="noticeBody"
      :confirm-label="t('booking.noticeOk')"
      notice
      @confirm="closeNotice"
      @close="closeNotice"
    />
  </div>
</template>
