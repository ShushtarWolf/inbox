<script setup lang="ts">
/** Athlete-style reservation history for coach and club-owner desks. */
import { filterBookingsByTime } from '#shared/bookingTimeFilter.ts'
import { sortBookingHistoryItems } from '#shared/bookingHistorySort.ts'
import { PERSIAN_MONTHS, isoToJalaali, jalaaliDaysInMonth, jalaaliToIso } from '#shared/jalali.ts'
import {
  athleteBookingPaymentStatus,
  athleteEffectiveBookingStatus,
  athleteHistoryDisplayStatus,
  type AthleteHistoryDisplayStatus,
} from '#shared/athleteHistoryStatus.ts'
import {
  bookingCancelSourceHistoryBadgeKey,
  bookingCancelSourceLabelKey,
  deriveBookingCancelSource,
  type BookingCancelSourceKind,
} from '#shared/bookingCancelSource.ts'
import { bookingTrackingCode } from '#shared/bookingTrackingCode.ts'
import {
  historyPayMethodBadgeClass,
  historyPayMethodLabelKey,
  resolveBookingHistoryPayMethod,
} from '#shared/bookingHistoryPaymentMethod.ts'

export type RoleBookingHistoryItem = {
  id: string
  status: string
  cancelledAt?: string | Date | null
  cancellationReason?: string | null
  cancelSourceKind?: BookingCancelSourceKind
  cancelSourceLabelKey?: string
  paymentStatus?: string | null
  payment?: { status?: string | null; method?: string | null; metadataJson?: string | null } | null
  paymentMethod?: string | null
  bookingPaymentMethod?: string | null
  date: string
  startTime: string
  endTime?: string | null
  title: string
  subtitle: string
  phone?: string | null
  price: number
  equipmentLines?: string[]
  note?: string | null
  image?: string | null
}

const props = withDefaults(defineProps<{
  items: RoleBookingHistoryItem[]
  pending?: boolean
  error?: boolean | string | Error | null
  title: string
  openDeskLabel: string
  openDeskTo: (item: RoleBookingHistoryItem) => string | { path: string; query?: Record<string, string> }
}>(), {
  pending: false,
  error: null,
})

const { t } = useI18n()
const { formatCurrency, formatTimeRange, formatNumber, formatYear, formatIsoDate, formatFaDigits, formatWeekday, formatPhone, formatDateTime } = useFormatters()
const { today } = useLocalDate()

type DisplayStatus = AthleteHistoryDisplayStatus
type StatusFilter = 'all' | 'unpaid' | 'paid' | 'cancelled'
type TimeFilter = 'upcoming' | 'past' | 'all'

const statusFilter = ref<StatusFilter>('all')
const timeFilter = ref<TimeFilter>('upcoming')
const monthAnchor = ref(today())
const selectedDayIso = ref<string | null>(null)
const detailId = ref<string | null>(null)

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

function monthKeyJalali(iso: string) {
  const j = isoToJalaali(iso)
  return `${j.jy}-${String(j.jm).padStart(2, '0')}`
}

const historyItems = computed(() => props.items.map((item) => ({
  ...item,
  status: athleteEffectiveBookingStatus(item),
  paymentStatus: athleteBookingPaymentStatus(item),
  trackingCode: bookingTrackingCode(item.id),
  timeLabel: formatTimeRange(item.startTime, item.endTime),
  sessionTieBreaker: item.subtitle || item.title,
})))

const visibleHistory = computed(() => {
  const key = `${viewYear.value}-${String(viewMonth.value).padStart(2, '0')}`
  return historyItems.value.filter((item) => monthKeyJalali(item.date) === key)
})

function displayStatus(item: { status: string; paymentStatus?: string | null; date: string }): DisplayStatus {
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
watch(detailId, (k) => { if (k) panelKey.value = k })
const panelItem = computed(() => {
  const item = filteredItems.value.find((row) => row.id === panelKey.value) || filteredItems.value[0]
  return item || null
})

const detailItem = computed(() => historyItems.value.find((item) => item.id === detailId.value) || null)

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
  timeFilter.value = 'all'
}

function dateLine(item: { date: string; timeLabel: string }) {
  if (!item.timeLabel) return formatIsoDate(item.date)
  return `${formatIsoDate(item.date)} · ${t('athlete.historyAtTime')}`
}

function payMethodOf(item: RoleBookingHistoryItem) {
  return resolveBookingHistoryPayMethod(item)
}

function payMethodLabel(item: RoleBookingHistoryItem) {
  const method = payMethodOf(item)
  return method ? t(historyPayMethodLabelKey(method)) : ''
}

function payMethodBadge(item: RoleBookingHistoryItem) {
  const method = payMethodOf(item)
  return method ? historyPayMethodBadgeClass(method) : ''
}

function cancelSourceKindOf(item: RoleBookingHistoryItem): BookingCancelSourceKind | null {
  if (athleteEffectiveBookingStatus(item) !== 'CANCELLED') return null
  if (item.cancelSourceKind) return item.cancelSourceKind
  return deriveBookingCancelSource({
    status: item.status,
    cancelledAt: item.cancelledAt,
    cancellationReason: item.cancellationReason,
    payment: item.payment,
    paymentStatus: item.paymentStatus,
  })
}

function cancelSourceLabel(item: RoleBookingHistoryItem) {
  const kind = cancelSourceKindOf(item)
  if (!kind) return ''
  const key = item.cancelSourceLabelKey || bookingCancelSourceLabelKey(kind)
  return t(key)
}

function statusLabelFor(item: { status: string; paymentStatus?: string | null; date: string } & RoleBookingHistoryItem) {
  const status = displayStatus(item)
  if (status === 'cancelled') {
    const kind = cancelSourceKindOf(item)
    const badgeKey = kind ? bookingCancelSourceHistoryBadgeKey(kind) : null
    if (badgeKey) return t(badgeKey)
  }
  return t(STATUS_LABEL_KEY[status])
}

function openDetail(item: { id: string }) {
  detailId.value = item.id
}

function closeDetail() {
  detailId.value = null
}

watch(
  historyItems,
  (rows) => {
    const upcoming = rows
      .filter((row) => row.status !== 'CANCELLED' && row.date >= today())
      .sort((a, b) => `${a.date}T${a.startTime}`.localeCompare(`${b.date}T${b.startTime}`))
    if (upcoming[0]) monthAnchor.value = upcoming[0].date
    else if (rows[0]) monthAnchor.value = rows[0].date
  },
  { immediate: true },
)
</script>

<template>
  <div>
    <div class="canva-history-ph">
      <h1 class="canva-history-title">{{ title }}</h1>
      <div v-if="!selectedDayIso" class="canva-history-ph-filters">
        <div class="canva-history-filter-row">
          <span class="canva-history-filter-label" id="history-time-filter-label">{{ t('athlete.historyTimeFilterGroup') }}</span>
          <div
            class="canva-history-chips canva-history-ph-tabs canva-history-filter-chips"
            role="group"
            aria-labelledby="history-time-filter-label"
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
          <span class="canva-history-filter-label" id="history-status-filter-label">{{ t('athlete.historyFilterGroup') }}</span>
          <div
            class="canva-history-chips canva-history-ph-tabs canva-history-ph-status canva-history-filter-chips"
            role="group"
            aria-labelledby="history-status-filter-label"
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
            <img v-if="panelItem.image" :src="panelItem.image" alt="">
            <div>
              <h4>{{ panelItem.title }}</h4>
              <small v-if="panelItem.subtitle">{{ panelItem.subtitle }}</small>
            </div>
          </div>
          <p
            class="canva-history-sh-note"
            :class="{
              'canva-history-sh-note-warn': displayStatus(panelItem) === 'unpaid',
              'canva-history-sh-note-ok': displayStatus(panelItem) === 'paid',
            }"
          >{{ t(STATUS_NOTE_KEY[displayStatus(panelItem)]) }}</p>
          <div class="canva-history-panel-kv"><span>{{ t('athlete.historyRowDate') }}</span><b>{{ formatIsoDate(panelItem.date) }} — <bdi dir="ltr" class="tabular-nums">{{ panelItem.timeLabel }}</bdi></b></div>
          <div class="canva-history-panel-kv"><span>{{ t('athlete.historyTotal') }}</span><b class="tabular-nums">{{ formatCurrency(panelItem.price) }}</b></div>
          <div class="canva-history-panel-kv"><span>{{ t('athlete.historyRowStatus') }}</span><b>{{ statusLabelFor(panelItem) }}</b></div>
          <div v-if="cancelSourceLabel(panelItem)" class="canva-history-panel-kv">
            <span>{{ t('booking.cancelSource.rowLabel') }}</span>
            <b>{{ cancelSourceLabel(panelItem) }}</b>
          </div>
          <div v-if="panelItem.cancelledAt" class="canva-history-panel-kv">
            <span>{{ t('booking.cancelSource.cancelledAt') }}</span>
            <b class="tabular-nums">{{ formatDateTime(panelItem.cancelledAt) }}</b>
          </div>
          <div v-if="payMethodOf(panelItem)" class="canva-history-panel-kv"><span>{{ t('athlete.historyRowPaymentMethod') }}</span><b><span class="canva-finance-method-badge" :class="payMethodBadge(panelItem)">{{ payMethodLabel(panelItem) }}</span></b></div>
          <div v-if="panelItem.phone" class="canva-history-panel-kv"><span>{{ t('owner.guestMobile') }}</span><b><bdi dir="ltr" class="tabular-nums">{{ formatPhone(panelItem.phone) }}</bdi></b></div>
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

        <AppAsyncState :pending="pending" :error="error" :empty="!pending && !historyItems.length" skeleton-variant="table">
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
              :key="item.id"
              role="button"
              tabindex="0"
              class="canva-history-card"
              :class="{ 'canva-history-card-sel': item.id === panelItem?.id }"
              :aria-label="t('athlete.historyDetailsAria', { title: item.title, date: formatIsoDate(item.date) })"
              @click="openDetail(item)"
              @keydown.enter.self="openDetail(item)"
            >
              <img v-if="item.image" class="canva-history-card-thumb" :src="item.image" alt="" loading="lazy">
              <span class="canva-history-card-mid">
                <span class="canva-history-card-row">
                  <span class="canva-history-card-title">{{ item.title }}</span>
                  <span class="canva-history-badge" :class="BADGE_CLASS[displayStatus(item)]">
                    {{ statusLabelFor(item) }}
                  </span>
                </span>
                <span class="canva-history-card-meta">
                  <template v-if="item.subtitle">{{ item.subtitle }} · </template>{{ dateLine(item) }}
                  <bdi v-if="item.timeLabel" dir="ltr" class="tabular-nums">{{ item.timeLabel }}</bdi>
                </span>
                <span class="canva-history-card-meta">
                  {{ t('booking.trackingCodeLabel') }}: <bdi dir="ltr" class="font-bold tabular-nums">{{ t('booking.trackingCodePrefix') }}-{{ formatFaDigits(item.trackingCode) }}</bdi>
                </span>
                <span v-if="payMethodOf(item)" class="canva-history-card-meta">
                  <span class="canva-finance-method-badge" :class="payMethodBadge(item)">{{ payMethodLabel(item) }}</span>
                </span>
                <span v-if="cancelSourceLabel(item)" class="canva-history-card-meta canva-history-card-cancel-source">
                  {{ cancelSourceLabel(item) }}
                </span>
                <span class="canva-history-card-foot">
                  <span class="canva-history-card-price">{{ formatCurrency(item.price) }}</span>
                  <span class="canva-history-card-more">{{ t('athlete.historyDetails') }} ←</span>
                </span>
              </span>
            </div>
          </div>

          <template #empty>
            <div class="canva-result-sheet p-6 text-center">
              <div class="canva-auth-body relative z-[1]">
                <p class="font-bold text-brand-navy">{{ t('athlete.historyEmptyMonth') }}</p>
              </div>
            </div>
          </template>
        </AppAsyncState>
      </section>
    </div>

    <AppModal
      :open="Boolean(detailItem)"
      patterned
      sheet
      close-icon
      max-width-class="canva-phone-shell max-w-sm"
      :title="detailItem?.title || ''"
      @close="closeDetail"
    >
      <div v-if="detailItem" class="canva-auth-body space-y-3 px-5 pb-[max(1.5rem,var(--sz-safe-bottom))] pt-2">
        <div v-if="detailItem.phone" class="canva-history-sh-club">
          <b>{{ t('owner.guestLabel') }}</b>
          <p>
            <a :href="`tel:${detailItem.phone}`"><bdi dir="ltr" class="tabular-nums">{{ formatPhone(detailItem.phone) }}</bdi></a>
          </p>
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
            <b>{{ formatIsoDate(detailItem.date) }} · {{ formatWeekday(detailItem.date, 'long') }}</b>
          </div>
          <div class="canva-history-sh-row">
            <span>{{ t('athlete.historyRowTime') }}</span>
            <b class="tabular-nums"><bdi dir="ltr">{{ detailItem.timeLabel }}</bdi></b>
          </div>
          <div v-if="detailItem.equipmentLines?.length" class="canva-history-sh-row">
            <span>{{ t('athlete.historyRowExtras') }}</span>
            <b>{{ detailItem.equipmentLines.join('، ') }}</b>
          </div>
          <div v-if="detailItem.note" class="canva-history-sh-row">
            <span>{{ t('owner.noteLabel') }}</span>
            <b>{{ detailItem.note }}</b>
          </div>
          <div class="canva-history-sh-row">
            <span>{{ t('athlete.historyRowStatus') }}</span>
            <b>
              <span class="canva-history-badge" :class="BADGE_CLASS[displayStatus(detailItem)]">
                {{ statusLabelFor(detailItem) }}
              </span>
            </b>
          </div>
          <div v-if="cancelSourceLabel(detailItem)" class="canva-history-sh-row">
            <span>{{ t('booking.cancelSource.rowLabel') }}</span>
            <b>{{ cancelSourceLabel(detailItem) }}</b>
          </div>
          <div v-if="detailItem.cancelledAt" class="canva-history-sh-row">
            <span>{{ t('booking.cancelSource.cancelledAt') }}</span>
            <b class="tabular-nums">{{ formatDateTime(detailItem.cancelledAt) }}</b>
          </div>
          <div v-if="payMethodOf(detailItem)" class="canva-history-sh-row">
            <span>{{ t('athlete.historyRowPaymentMethod') }}</span>
            <b>
              <span class="canva-finance-method-badge" :class="payMethodBadge(detailItem)">{{ payMethodLabel(detailItem) }}</span>
            </b>
          </div>
        </div>

        <div class="canva-history-sh-total">
          <span>{{ t('athlete.historyTotal') }}</span>
          <b class="tabular-nums">{{ formatCurrency(detailItem.price) }}</b>
        </div>

        <div class="canva-history-sh-actions">
          <NuxtLink
            :to="openDeskTo(detailItem)"
            class="canva-gate-btn-primary"
            @click="closeDetail"
          >
            {{ openDeskLabel }}
          </NuxtLink>
        </div>
      </div>
    </AppModal>
  </div>
</template>
