<script setup lang="ts">
import type { CoachAvailabilityBulkConflict } from '#shared/coachAvailabilityBulk.ts'
import { addDaysToIsoDate, isSlotStartInPast } from '#shared/localDate.ts'
import {
  IRAN_WEEKDAY_ORDER,
  dayOfWeekFromWeekdayKey,
  isEndAfterStart,
  weekdayKeyFromDayOfWeek,
} from '#shared/recurringSessions.ts'
import { fetchErrorMessage } from '~/composables/useFetchError'

definePageMeta({ layout: 'dashboard-coach', middleware: ['auth', 'role'], role: 'COACH', ssr: false })

type ScheduleSession = {
  id: string
  startTime: string
  endTime: string
  status: string
  paymentStatus: string
  athlete: { name: string; phone: string }
}

type SchedulePayload = {
  date: string
  dayOfWeek: number
  windows: Array<{ id: string; startTime: string; endTime: string }>
  sessions: ScheduleSession[]
  freeSlots: Array<{ startTime: string; endTime: string }>
  weeklyAvailability: Array<{ id: string; dayOfWeek: number; startTime: string; endTime: string }>
}

type HourRow =
  | { kind: 'booked'; startTime: string; endTime: string; session: ScheduleSession }
  | { kind: 'free'; startTime: string; endTime: string; past: boolean }
  | { kind: 'past'; startTime: string; endTime: string }
  | { kind: 'closed'; startTime: string; endTime: string }

const { t } = useI18n()
const localePath = useLocalePath()
const { today } = useLocalDate()
const { formatDate, formatDayNumber, formatWeekday, formatMonth, formatTimeLabel, formatTimeRange, formatPhone, formatNumber } = useFormatters()

const route = useRoute()
const date = ref(
  typeof route.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(route.query.date)
    ? route.query.date
    : today(),
)
const showDatePicker = ref(false)
const selectedSession = ref<ScheduleSession | null>(null)
const showSessionActions = ref(false)
const actionPending = ref(false)
const actionError = ref('')
const rescheduleDate = ref(today())
const rescheduleTime = ref('')

type CalendarView = 'day' | 'week' | 'month'
const calendarView = ref<CalendarView>('day')

function startOfIranWeek(iso: string) {
  const dow = new Date(`${iso}T12:00:00Z`).getUTCDay()
  return addDaysToIsoDate(iso, -((dow + 1) % 7))
}

function monthBounds(iso: string) {
  const parts = iso.split('-').map(Number)
  const year = parts[0] ?? 0
  const month = parts[1] ?? 1
  const start = `${year}-${String(month).padStart(2, '0')}-01`
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const end = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
  return { start, end }
}

const weekStart = computed(() => startOfIranWeek(date.value))
const weekDates = computed(() =>
  Array.from({ length: 7 }, (_, index) => addDaysToIsoDate(weekStart.value, index)))

const summaryRange = computed(() => {
  if (calendarView.value === 'week') {
    return { start: weekStart.value, end: addDaysToIsoDate(weekStart.value, 6) }
  }
  if (calendarView.value === 'month') {
    const bounds = monthBounds(date.value)
    return { start: bounds.start, end: bounds.end }
  }
  return { start: date.value, end: date.value }
})

const summaryQuery = computed(() => summaryRange.value)
const { data: summaryData, refresh: refreshSummary } = await useAuthedFetch<{
  days: Array<{ date: string; sessionCount: number; hasAvailability: boolean }>
}>('/api/coach/schedule-summary', {
  query: summaryQuery,
  watch: [summaryQuery],
})

function summaryFor(iso: string) {
  return summaryData.value?.days.find((day) => day.date === iso)
}

const showBulkAvailability = ref(false)
const bulkStartDate = ref(today())
const bulkFinishDate = ref(today())
const bulkWeekdaySel = ref<Record<string, boolean>>(
  Object.fromEntries(IRAN_WEEKDAY_ORDER.map((day) => [day, false])) as Record<string, boolean>,
)
const bulkStartTime = ref('09:00')
const bulkEndTime = ref('17:00')
const bulkConfirmOverride = ref(false)
const bulkPending = ref(false)
const bulkError = ref('')
const bulkPreview = ref<{
  conflicts: CoachAvailabilityBulkConflict[]
  willCreate: number
  willReplace: number
} | null>(null)

function selectedBulkWeekdays() {
  return IRAN_WEEKDAY_ORDER
    .filter((day) => bulkWeekdaySel.value[day])
    .map((day) => dayOfWeekFromWeekdayKey(day))
}

function bulkBody(confirmOverride: boolean) {
  return {
    startDate: bulkStartDate.value,
    finishDate: bulkFinishDate.value,
    weekdays: selectedBulkWeekdays(),
    startTime: bulkStartTime.value,
    endTime: bulkEndTime.value,
    confirmOverride,
  }
}

const bulkHoursValid = computed(() => isEndAfterStart(bulkStartTime.value, bulkEndTime.value))
const bulkWeekdaysValid = computed(() => selectedBulkWeekdays().length > 0)
const bulkHasConflicts = computed(() => Boolean(bulkPreview.value?.conflicts.length))

function conflictLabel(conflict: CoachAvailabilityBulkConflict) {
  if (conflict.kind === 'availability_overlap') {
    return t('coach.scheduleBulkConflictAvailability', {
      day: weekdayLabel(conflict.dayOfWeek),
      range: formatTimeRange(conflict.startTime, conflict.endTime),
    })
  }
  if (conflict.kind === 'session_uncovered') {
    return t('coach.scheduleBulkConflictSession', {
      date: formatDate(`${conflict.date}T12:00:00`),
      range: formatTimeRange(conflict.startTime, conflict.endTime),
    })
  }
  return t('coach.scheduleBulkConflictCourt', {
    date: formatDate(`${conflict.date}T12:00:00`),
    range: formatTimeRange(conflict.startTime, conflict.endTime),
  })
}

function openBulkAvailability() {
  bulkStartDate.value = date.value
  bulkFinishDate.value = addDaysToIsoDate(date.value, 27)
  bulkPreview.value = null
  bulkConfirmOverride.value = false
  bulkError.value = ''
  showBulkAvailability.value = true
}

function closeBulkAvailability() {
  if (bulkPending.value) return
  showBulkAvailability.value = false
  bulkPreview.value = null
  bulkError.value = ''
}

async function runBulkPreview() {
  if (bulkPending.value || !bulkHoursValid.value || !bulkWeekdaysValid.value) return
  bulkPending.value = true
  bulkError.value = ''
  try {
    bulkPreview.value = await $fetch('/api/coach/availability/bulk-preview', {
      method: 'POST',
      body: bulkBody(bulkConfirmOverride.value),
    })
  } catch (err: unknown) {
    bulkError.value = fetchErrorMessage(err, t('coach.actionFailed'), t)
  } finally {
    bulkPending.value = false
  }
}

async function submitBulkAvailability() {
  if (bulkPending.value || !bulkHoursValid.value || !bulkWeekdaysValid.value) return
  if (bulkHasConflicts.value && !bulkConfirmOverride.value) {
    bulkError.value = t('coach.scheduleBulkNeedOverride')
    return
  }
  bulkPending.value = true
  bulkError.value = ''
  try {
    await $fetch('/api/coach/availability/bulk', {
      method: 'POST',
      body: bulkBody(bulkConfirmOverride.value),
    })
    await Promise.all([refresh(), refreshSummary()])
    closeBulkAvailability()
  } catch (err: unknown) {
    const message = fetchErrorMessage(err, t('coach.actionFailed'), t)
    bulkError.value = message
    if (message.includes('conflict') || message.includes('تداخل')) {
      await runBulkPreview()
    }
  } finally {
    bulkPending.value = false
  }
}

const query = computed(() => ({ date: date.value }))
const { data, pending, error, refresh } = await useAuthedFetch<SchedulePayload>('/api/coach/schedule', {
  query,
  watch: [query],
})

const dateNavLabel = computed(() => {
  const d = date.value
  return `${formatWeekday(d)} | ${formatDayNumber(d)} ${formatMonth(d)}`
})

const isToday = computed(() => date.value === today())

const hourRows = computed<HourRow[]>(() => {
  const payload = data.value
  if (!payload) return []

  const bookedByStart = new Map(payload.sessions.map((session) => [session.startTime.slice(0, 5), session]))
  const freeStarts = new Set(payload.freeSlots.map((slot) => slot.startTime.slice(0, 5)))

  const hours = new Set<string>()
  for (const window of payload.windows) {
    const startHour = Number(window.startTime.split(':')[0] || 0)
    const endHour = Number(window.endTime.split(':')[0] || 0)
    for (let hour = startHour; hour < endHour; hour++) {
      hours.add(`${String(hour).padStart(2, '0')}:00`)
    }
  }
  for (const session of payload.sessions) {
    hours.add(session.startTime.slice(0, 5))
  }
  for (const slot of payload.freeSlots) {
    hours.add(slot.startTime.slice(0, 5))
  }

  return [...hours].sort().map((startTime) => {
    const endTime = `${String((Number(startTime.slice(0, 2)) + 1) % 24).padStart(2, '0')}:00`
    const session = bookedByStart.get(startTime)
    if (session) {
      return { kind: 'booked' as const, startTime, endTime: session.endTime.slice(0, 5), session }
    }
    if (freeStarts.has(startTime)) {
      return {
        kind: 'free' as const,
        startTime,
        endTime,
        past: isSlotStartInPast(payload.date, startTime),
      }
    }
    if (isSlotStartInPast(payload.date, startTime)) {
      return { kind: 'past' as const, startTime, endTime }
    }
    return { kind: 'closed' as const, startTime, endTime }
  })
})

function weekdayLabel(dayOfWeek: number) {
  return t(`owner.weekdays.${weekdayKeyFromDayOfWeek(dayOfWeek)}`)
}

function shiftDate(delta: number) {
  const step = calendarView.value === 'week' ? delta * 7 : delta
  date.value = addDaysToIsoDate(date.value, step)
}

function selectCalendarDate(iso: string) {
  date.value = iso
  if (calendarView.value === 'month') {
    calendarView.value = 'day'
  }
}

function setCalendarView(view: CalendarView) {
  calendarView.value = view
}

function goToday() {
  date.value = today()
  showDatePicker.value = false
}

function closeDatePicker() {
  showDatePicker.value = false
}

function openSessionActions(session: ScheduleSession) {
  selectedSession.value = session
  rescheduleDate.value = date.value
  rescheduleTime.value = session.startTime.slice(0, 5)
  actionError.value = ''
  showSessionActions.value = true
}

function closeSessionActions() {
  if (actionPending.value) return
  showSessionActions.value = false
  selectedSession.value = null
  actionError.value = ''
}

async function cancelSelectedSession() {
  if (!selectedSession.value || actionPending.value) return
  actionPending.value = true
  actionError.value = ''
  try {
    await $fetch(`/api/coach-sessions/${selectedSession.value.id}/cancel`, { method: 'PATCH' })
    await refresh()
    closeSessionActions()
  } catch (err: unknown) {
    actionError.value = fetchErrorMessage(err, t('coach.actionFailed'), t)
  } finally {
    actionPending.value = false
  }
}

async function rescheduleSelectedSession() {
  if (!selectedSession.value || actionPending.value || !rescheduleDate.value || !rescheduleTime.value) return
  actionPending.value = true
  actionError.value = ''
  try {
    await $fetch(`/api/coach-sessions/${selectedSession.value.id}/reschedule`, {
      method: 'PATCH',
      body: { date: rescheduleDate.value, startTime: rescheduleTime.value },
    })
    await refresh()
    closeSessionActions()
  } catch (err: unknown) {
    actionError.value = fetchErrorMessage(err, t('coach.actionFailed'), t)
  } finally {
    actionPending.value = false
  }
}

function cellClass(row: HourRow) {
  if (row.kind === 'booked') return 'slot-reserved-cash'
  if (row.kind === 'free') {
    return row.past ? 'slot-past' : 'slot-free coach-cal-free-bookable'
  }
  if (row.kind === 'past') return 'slot-past'
  return 'slot-closed'
}

function barClass(row: HourRow) {
  if (row.kind === 'booked') return 'canva-cal-grid-cell-bar-reserved-cash'
  if (row.kind === 'free') {
    return row.past ? 'canva-cal-grid-cell-bar-blocked' : 'canva-cal-grid-cell-bar-free coach-cal-bar-free'
  }
  if (row.kind === 'past') return 'canva-cal-grid-cell-bar-blocked'
  return 'canva-cal-grid-cell-bar-blocked'
}

function bookLinkFor(startTime: string) {
  return localePath({ path: '/coach/book', query: { date: date.value, time: startTime } })
}
</script>

<template>
  <div class="venus-page-stack">
    <CanvaCoachPhotoHero />
    <div class="canva-cal-sheet -mx-4 min-[431px]:mx-0">
      <div class="flex items-center justify-between gap-3">
        <h1 class="mb-0 text-start text-base font-bold text-brand-navy min-[431px]:text-xl min-[431px]:leading-snug">
          {{ $t('coach.schedule') }}
        </h1>
        <div class="flex shrink-0 flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            class="canva-cal-date-select"
            @click="openBulkAvailability"
          >
            {{ $t('coach.scheduleBulkAvailability') }}
          </button>
          <button
            v-if="!isToday"
            type="button"
            class="canva-cal-date-select"
            @click="goToday"
          >
            {{ $t('calendar.today') }}
          </button>
        </div>
      </div>

      <p class="text-start text-xs text-brand-gray-600">
        {{ $t('coach.scheduleNoCourtLock') }}
      </p>

      <div class="flex flex-wrap gap-2">
        <button
          v-for="view in (['day', 'week', 'month'] as const)"
          :key="view"
          type="button"
          class="canva-cal-date-select"
          :class="calendarView === view ? 'ring-2 ring-brand-primary' : ''"
          @click="setCalendarView(view)"
        >
          {{ $t(`coach.scheduleView_${view}`) }}
        </button>
      </div>

      <AppAsyncState :pending="pending" :error="error" skeleton-variant="calendar">
        <div class="canva-legend-row">
          <div class="canva-legend-item">
            <span class="canva-legend-swatch" style="background: #C41E1E" />
            {{ $t('coach.scheduleLegendBooked') }}
          </div>
          <div class="canva-legend-item">
            <span class="canva-legend-swatch" style="background: #3B82F6" />
            {{ $t('coach.scheduleLegendFree') }}
          </div>
          <div class="canva-legend-item">
            <span class="canva-legend-swatch bg-brand-gray-400" />
            {{ $t('coach.scheduleLegendPast') }}
          </div>
        </div>

        <div
          v-if="calendarView === 'week'"
          class="mb-3 grid grid-cols-7 gap-1"
        >
          <button
            v-for="dayIso in weekDates"
            :key="dayIso"
            type="button"
            class="canva-panel flex flex-col items-center gap-0.5 p-2 text-center text-xs"
            :class="dayIso === date ? 'ring-2 ring-brand-primary' : ''"
            @click="selectCalendarDate(dayIso)"
          >
            <span class="font-bold text-brand-navy">{{ formatWeekday(dayIso) }}</span>
            <span class="tabular-nums text-brand-gray-600">{{ formatDayNumber(dayIso) }}</span>
            <span
              v-if="summaryFor(dayIso)?.sessionCount"
              class="mt-0.5 rounded bg-brand-primary px-1 text-[10px] font-bold text-white tabular-nums"
            >
              {{ summaryFor(dayIso)?.sessionCount }}
            </span>
          </button>
        </div>

        <div
          v-else-if="calendarView === 'month'"
          class="canva-panel mb-3 p-3"
        >
          <AppJalaliCalendar
            v-model="date"
            variant="owner"
            @select="selectCalendarDate(date)"
          />
          <ul v-if="summaryData?.days?.length" class="mt-3 space-y-1 text-xs text-brand-gray-600">
            <li v-for="row in summaryData.days.filter((d) => d.sessionCount > 0)" :key="row.date">
              {{ formatDate(`${row.date}T12:00:00`) }} —
              <span class="tabular-nums">{{ formatNumber(row.sessionCount) }}</span>
              {{ $t('coach.scheduleSessionsShort') }}
            </li>
          </ul>
        </div>

        <!-- Single-column day timeline (NOT owner multi-court grid). -->
        <div v-show="calendarView !== 'month'" class="canva-cal-grid-shell">
          <div class="canva-cal-date-nav">
            <div class="canva-cal-date-nav-center">
              <button
                type="button"
                class="canva-cal-date-nav-btn"
                :aria-label="$t('calendar.prevMonth')"
                @click="shiftDate(-1)"
              >
                <AppIcon name="chevron_right" size="sm" />
              </button>
              <button
                type="button"
                class="canva-cal-date-nav-label"
                :aria-label="$t('owner.pickDate')"
                @click="showDatePicker = true"
              >
                {{ dateNavLabel }}
              </button>
              <button
                type="button"
                class="canva-cal-date-nav-btn"
                :aria-label="$t('calendar.nextMonth')"
                @click="shiftDate(1)"
              >
                <AppIcon name="chevron_left" size="sm" />
              </button>
            </div>
          </div>

          <div class="canva-cal-body">
            <div v-if="hourRows.length" class="canva-cal-grid-scroll">
              <div
                class="canva-cal-grid"
                style="grid-template-columns: var(--canva-cal-gutter, 2.75rem) minmax(0, 1fr)"
              >
                <template v-for="row in hourRows" :key="row.startTime">
                  <div class="canva-cal-grid-time">
                    <bdi dir="ltr" class="tabular-nums">{{ formatTimeLabel(row.startTime) }}</bdi>
                  </div>
                  <NuxtLink
                    v-if="row.kind === 'free' && !row.past"
                    :to="bookLinkFor(row.startTime)"
                    class="canva-cal-grid-cell"
                    :class="cellClass(row)"
                  >
                    <span class="canva-cal-grid-cell-bar" :class="barClass(row)" />
                    <div class="canva-cal-grid-cell-body">
                      <p class="canva-cal-grid-cell-label">{{ $t('coach.scheduleFreeSlot') }}</p>
                      <p class="canva-cal-grid-cell-sub">{{ $t('coach.scheduleBookCta') }}</p>
                    </div>
                  </NuxtLink>
                  <!-- eslint-disable-next-line vuejs-accessibility/no-static-element-interactions -->
                  <div
                    v-else
                    class="canva-cal-grid-cell"
                    :class="cellClass(row)"
                    :role="row.kind === 'booked' ? 'button' : undefined"
                    :tabindex="row.kind === 'booked' ? 0 : undefined"
                    @click="row.kind === 'booked' && openSessionActions(row.session)"
                    @keydown.enter="row.kind === 'booked' && openSessionActions(row.session)"
                  >
                    <span class="canva-cal-grid-cell-bar" :class="barClass(row)" />
                    <div class="canva-cal-grid-cell-body">
                      <template v-if="row.kind === 'booked'">
                        <p class="canva-cal-grid-cell-label">{{ row.session.athlete.name }}</p>
                        <p class="canva-cal-grid-cell-sub">
                          <bdi dir="ltr" class="tabular-nums">{{ formatTimeRange(row.session.startTime, row.session.endTime) }}</bdi>
                          · <bdi dir="ltr" class="tabular-nums">{{ formatPhone(row.session.athlete.phone) }}</bdi>
                        </p>
                      </template>
                      <template v-else-if="row.kind === 'free'">
                        <p class="canva-cal-grid-cell-label">{{ $t('coach.schedulePastSlot') }}</p>
                      </template>
                      <template v-else-if="row.kind === 'past'">
                        <p class="canva-cal-grid-cell-label">{{ $t('coach.schedulePastSlot') }}</p>
                      </template>
                      <template v-else>
                        <p class="canva-cal-grid-cell-label">{{ $t('coach.scheduleClosedSlot') }}</p>
                      </template>
                    </div>
                  </div>
                </template>
              </div>
            </div>

            <div
              v-else
              class="border border-dashed border-brand-gray-200 bg-brand-cream px-3 py-8 text-center text-sm text-brand-gray-500"
              style="border-radius: var(--sz-canva-radius);"
            >
              <p>{{ $t('coach.scheduleEmptyDay') }}</p>
              <NuxtLink
                :to="localePath('/coach/profile')"
                class="mt-3 inline-block text-sm font-bold text-brand-primary no-underline"
              >
                {{ $t('coach.scheduleEditAvailability') }}
              </NuxtLink>
            </div>
          </div>
        </div>

        <section class="canva-panel space-y-2 p-4">
          <div class="flex items-center justify-between gap-2">
            <h2 class="text-start text-sm font-bold text-brand-navy">{{ $t('coaches.availability') }}</h2>
            <NuxtLink :to="localePath('/coach/profile')" class="text-xs font-bold text-brand-primary no-underline">
              {{ $t('common.edit') }}
            </NuxtLink>
          </div>
          <div
            v-if="data?.weeklyAvailability?.length"
            class="overflow-hidden border border-brand-gray-100"
            style="border-radius: var(--sz-canva-radius);"
          >
            <table class="w-full text-sm">
              <thead>
                <tr class="border-b border-brand-gray-100 bg-brand-gray-50 text-xs text-brand-gray-600">
                  <th class="px-3 py-2 text-start font-bold">{{ $t('coach.availabilityDay') }}</th>
                  <th class="px-3 py-2 text-start font-bold">{{ $t('coach.availabilityHours') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="item in data.weeklyAvailability"
                  :key="item.id"
                  class="border-b border-brand-gray-100 last:border-b-0"
                >
                  <td class="px-3 py-2 font-medium text-brand-navy">{{ weekdayLabel(item.dayOfWeek) }}</td>
                  <td class="px-3 py-2 tabular-nums">
                    <bdi dir="ltr">{{ formatTimeRange(item.startTime, item.endTime) }}</bdi>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-else class="text-start text-xs text-brand-gray-600">{{ $t('coach.noAvailability') }}</p>
        </section>
      </AppAsyncState>
    </div>

    <AppModal
      :open="showDatePicker"
      patterned
      close-icon
      max-width-class="canva-phone-shell canva-owner-date-modal max-w-sm"
      @close="closeDatePicker"
    >
      <div class="canva-owner-date-body">
        <AppJalaliCalendar
          v-model="date"
          variant="owner"
          @select="closeDatePicker"
        />
      </div>
    </AppModal>

    <AppModal
      :open="showBulkAvailability"
      patterned
      close-icon
      :title="t('coach.scheduleBulkTitle')"
      max-width-class="canva-phone-shell max-w-sm"
      @close="closeBulkAvailability"
    >
      <div class="space-y-3 text-start">
        <p class="text-sm text-brand-gray-600">{{ t('coach.scheduleBulkHint') }}</p>
        <AppFormField :label="t('owner.packagesPage.dateRange')">
          <div class="mt-1 grid grid-cols-2 gap-2">
            <AppIsoDateFilterInput v-model="bulkStartDate" input-class="neo-input" />
            <AppIsoDateFilterInput v-model="bulkFinishDate" input-class="neo-input" />
          </div>
        </AppFormField>
        <div>
          <p class="text-sm font-bold text-brand-navy">{{ t('coach.scheduleBulkWeekdays') }}</p>
          <div class="mt-2 flex flex-wrap gap-2">
            <button
              v-for="day in IRAN_WEEKDAY_ORDER"
              :key="day"
              type="button"
              class="canva-weekday-chip"
              :class="bulkWeekdaySel[day] ? 'canva-court-chip-active' : 'canva-court-chip-idle'"
              @click="bulkWeekdaySel[day] = !bulkWeekdaySel[day]"
            >
              {{ t(`owner.weekdays.${day}`) }}
            </button>
          </div>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <AppFormField :label="t('coach.scheduleBulkTimeFrom')">
            <input v-model="bulkStartTime" type="time" dir="ltr" class="neo-input w-full" />
          </AppFormField>
          <AppFormField :label="t('coach.scheduleBulkTimeTo')">
            <input v-model="bulkEndTime" type="time" dir="ltr" class="neo-input w-full" />
          </AppFormField>
        </div>
        <button
          type="button"
          class="canva-gate-btn-secondary w-full"
          :disabled="bulkPending || !bulkHoursValid || !bulkWeekdaysValid"
          @click="runBulkPreview"
        >
          {{ bulkPending ? t('common.loading') : t('coach.scheduleBulkPreview') }}
        </button>
        <div
          v-if="bulkPreview?.conflicts.length"
          class="venus-alert-warning space-y-2 p-3 text-sm"
        >
          <p class="font-bold">{{ t('coach.scheduleBulkConflictTitle') }}</p>
          <ul class="list-disc ps-4">
            <li v-for="(conflict, index) in bulkPreview.conflicts" :key="index">
              {{ conflictLabel(conflict) }}
            </li>
          </ul>
          <label class="flex items-start gap-2 text-sm">
            <input v-model="bulkConfirmOverride" type="checkbox" class="mt-1" />
            <span>{{ t('coach.scheduleBulkConfirmOverride') }}</span>
          </label>
        </div>
        <p v-if="bulkPreview && !bulkPreview.conflicts.length" class="text-sm text-brand-gray-600">
          {{ t('coach.scheduleBulkPreviewOk', { count: formatNumber(bulkPreview.willCreate) }) }}
        </p>
        <p v-if="bulkError" class="venus-alert-error p-3 text-sm">{{ bulkError }}</p>
        <button
          type="button"
          class="canva-gate-btn-primary w-full"
          :disabled="bulkPending || !bulkHoursValid || !bulkWeekdaysValid || (bulkHasConflicts && !bulkConfirmOverride)"
          @click="submitBulkAvailability"
        >
          {{ bulkPending ? t('common.loading') : t('coach.scheduleBulkApply') }}
        </button>
      </div>
    </AppModal>

    <AppModal
      :open="showSessionActions"
      patterned
      close-icon
      :title="t('coach.sessionActions')"
      max-width-class="canva-phone-shell max-w-sm"
      @close="closeSessionActions"
    >
      <div v-if="selectedSession" class="space-y-3 text-start">
        <div class="canva-panel space-y-1 p-3">
          <p class="font-bold text-brand-navy">{{ selectedSession.athlete.name }}</p>
          <p class="text-sm text-brand-gray-600">
            {{ formatDate(`${date}T12:00:00`) }} · <bdi dir="ltr">{{ formatTimeRange(selectedSession.startTime, selectedSession.endTime) }}</bdi>
          </p>
        </div>
        <label class="block text-sm font-bold text-brand-navy">
          {{ t('coach.rescheduleDate') }}
          <AppIsoDateFilterInput
            v-model="rescheduleDate"
            :grow="false"
            wrapper-class="mt-1"
            input-class="neo-input"
            :aria-label="t('coach.rescheduleDate')"
          />
        </label>
        <label class="block text-sm font-bold text-brand-navy">
          {{ t('coach.rescheduleTime') }}
          <input v-model="rescheduleTime" type="time" dir="ltr" class="neo-input mt-1 w-full" />
        </label>
        <p v-if="actionError" class="venus-alert-error p-3 text-sm">{{ actionError }}</p>
        <button
          type="button"
          class="canva-gate-btn-primary w-full"
          :disabled="actionPending || !rescheduleDate || !rescheduleTime"
          :aria-busy="actionPending"
          @click="rescheduleSelectedSession"
        >
          {{ actionPending ? t('common.loading') : t('coach.reschedule') }}
        </button>
        <button
          type="button"
          class="canva-gate-btn-secondary w-full text-red-700"
          :disabled="actionPending"
          @click="cancelSelectedSession"
        >
          {{ t('coach.cancelSession') }}
        </button>
      </div>
    </AppModal>
  </div>
</template>
