<script setup lang="ts">
import { jalaliCalendarTodayDisabled } from '#shared/jalaliCalendarToday.ts'
import { PERSIAN_MONTHS, isoToJalaali, jalaaliDaysInMonth, jalaaliToIso, jalaliCalendarView } from '#shared/jalali.ts'
import {
  initialSequentialRangePhase,
  pickRangeDay,
  pickSequentialRangeTap,
  sequentialRangeHintKind,
  type SequentialRangePhase,
} from '#shared/rangePick.ts'

const model = defineModel<string>({ required: true })
const rangeEnd = defineModel<string>('rangeEnd', { default: '' })

const props = withDefaults(defineProps<{
  mode?: 'single' | 'range'
  minDate?: string
  maxDate?: string
  variant?: 'default' | 'owner'
  /** Selected-day fill. Default: charcoal across calendar cards; green remains an explicit option. */
  selectedTone?: 'green' | 'charcoal'
  dayMarks?: Record<string, 'busy' | 'soft'>
  /** HTML prototype square day cells (season reserve range calendar). */
  squareCells?: boolean
  /** Range mode: keep the start fixed; every tap on/after it sets the end (season edit, past start). */
  lockStart?: boolean
  /**
   * Range mode: first tap sets start (clears end), second sets end; only then nearest-endpoint adjustment.
   * Use on season create so a prefilled start/end does not absorb the first tap as range adjustment.
   */
  sequentialRange?: boolean
}>(), {
  mode: 'single',
  minDate: '',
  maxDate: '',
  variant: 'default',
  dayMarks: () => ({}),
  squareCells: false,
  lockStart: false,
  sequentialRange: false,
})

const emit = defineEmits<{
  select: []
  viewChange: [{ year: number, month: number }]
}>()

const { formatNumber, formatYear } = useFormatters()
const { t } = useI18n()
const { today } = useLocalDate()

const PERSIAN_WEEKDAYS = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'] as const

const openedOn = jalaliCalendarView(model.value, today())
const viewYear = ref(openedOn.year)
const viewMonth = ref(openedOn.month)

function syncViewFromModel() {
  const j = jalaliCalendarView(model.value, today())
  viewYear.value = j.year
  viewMonth.value = j.month
}

watch(model, syncViewFromModel, { immediate: true })

watch([viewYear, viewMonth], ([year, month]) => {
  emit('viewChange', { year, month })
}, { flush: 'post' })

const monthLabel = computed(() => `${PERSIAN_MONTHS[viewMonth.value - 1]} ${formatYear(viewYear.value)}`)

const calendarCells = computed(() => {
  const daysInMonth = jalaaliDaysInMonth(viewYear.value, viewMonth.value)
  const isoParts = jalaaliToIso(viewYear.value, viewMonth.value, 1).split('-').map(Number)
  const gy = isoParts[0] ?? 0
  const gm = isoParts[1] ?? 1
  const gd = isoParts[2] ?? 1
  const weekday = new Date(gy, gm - 1, gd).getDay()
  const leadingBlanks = (weekday + 1) % 7

  const cells: Array<{ day: number | null; iso: string | null }> = []
  for (let i = 0; i < leadingBlanks; i++) cells.push({ day: null, iso: null })
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push({ day, iso: jalaaliToIso(viewYear.value, viewMonth.value, day) })
  }
  return cells
})

function prevMonth() {
  if (viewMonth.value === 1) {
    viewMonth.value = 12
    viewYear.value -= 1
    return
  }
  viewMonth.value -= 1
}

function nextMonth() {
  if (viewMonth.value === 12) {
    viewMonth.value = 1
    viewYear.value += 1
    return
  }
  viewMonth.value += 1
}

const todayIso = computed(() => today())

const sequentialPhase = ref<SequentialRangePhase>('pick-start')

watch([model, rangeEnd], () => {
  if (!props.sequentialRange || props.mode !== 'range') return
  if (rangeEnd.value) {
    sequentialPhase.value = initialSequentialRangePhase({ start: model.value, end: rangeEnd.value })
    return
  }
  // End cleared externally (wizard reset): back to first tap; otherwise keep phase from selectDay.
  if (!model.value) sequentialPhase.value = 'pick-start'
}, { immediate: true })

const sequentialRangeHint = computed(() => {
  if (props.mode !== 'range' || !props.sequentialRange || props.lockStart) return ''
  const kind = sequentialRangeHintKind(sequentialPhase.value)
  if (kind === 'start') return t('calendar.sequentialPickStart')
  if (kind === 'end') return t('calendar.sequentialPickEnd')
  return ''
})

/** Only ISO YYYY-MM-DD counts — a bare `:min-date="today"` passes the function and would disable every day. */
function resolveIsoDateProp(raw: unknown): string {
  if (typeof raw === 'function') {
    try {
      const result = (raw as () => string)()
      return typeof result === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(result) ? result : ''
    }
    catch {
      return ''
    }
  }
  return typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : ''
}

const effectiveMinDate = computed(() => resolveIsoDateProp(props.minDate as unknown))
const effectiveMaxDate = computed(() => resolveIsoDateProp(props.maxDate))

const todayFooterDisabled = computed(() => jalaliCalendarTodayDisabled({
  todayIso: todayIso.value,
  minDate: effectiveMinDate.value,
  maxDate: effectiveMaxDate.value,
}))

function goToToday() {
  if (todayFooterDisabled.value) return
  const j = isoToJalaali(todayIso.value)
  viewYear.value = j.jy
  viewMonth.value = j.jm
  if (props.mode === 'range') {
    model.value = todayIso.value
    rangeEnd.value = todayIso.value
    emit('select')
    return
  }
  model.value = todayIso.value
  emit('select')
}

function isTodayCell(cell: { iso: string | null }) {
  return Boolean(cell.iso && cell.iso === todayIso.value)
}

function isInRange(iso: string) {
  if (props.mode !== 'range' || !model.value || !rangeEnd.value) return false
  const start = model.value <= rangeEnd.value ? model.value : rangeEnd.value
  const end = model.value <= rangeEnd.value ? rangeEnd.value : model.value
  return iso >= start && iso <= end
}

function isRangeStart(cell: { iso: string | null }) {
  if (!cell.iso || props.mode !== 'range') return false
  return cell.iso === model.value
}

function isRangeEnd(cell: { iso: string | null }) {
  if (!cell.iso || props.mode !== 'range') return false
  return cell.iso === rangeEnd.value
}

function selectDay(iso: string) {
  if (effectiveMinDate.value && iso < effectiveMinDate.value) return
  if (props.mode === 'range') {
    if (props.sequentialRange && !props.lockStart) {
      const result = pickSequentialRangeTap(
        { start: model.value, end: rangeEnd.value },
        iso,
        sequentialPhase.value,
        { minDate: effectiveMinDate.value },
      )
      model.value = result.state.start
      rangeEnd.value = result.state.end
      sequentialPhase.value = result.phase
      emit('select')
      return
    }
    const hadStart = Boolean(model.value)
    const next = pickRangeDay({ start: model.value, end: rangeEnd.value }, iso, {
      lockStart: props.lockStart,
    })
    model.value = next.start
    rangeEnd.value = next.end
    // First tap of a fresh range only sets the start.
    if (hadStart || props.lockStart) emit('select')
    return
  }
  model.value = iso
  emit('select')
}

function isSelected(cell: { iso: string | null }) {
  if (!cell.iso) return false
  if (props.mode === 'range') {
    return isRangeStart(cell) || isRangeEnd(cell)
  }
  return cell.iso === model.value
}

function isDisabled(cell: { iso: string | null }) {
  if (!cell.iso) return false
  if (effectiveMinDate.value && cell.iso < effectiveMinDate.value) return true
  if (effectiveMaxDate.value && cell.iso > effectiveMaxDate.value) return true
  return Boolean(props.mode === 'range' && props.lockStart && model.value && cell.iso < model.value)
}

function cellClass(cell: { iso: string | null }) {
  if (!cell.iso) return ''
  const classes: string[] = []
  if (isDisabled(cell)) {
    classes.push('jalali-calendar-day-disabled')
    // Locked season start (past): still show the kept part of the range.
    if (props.mode === 'range' && props.lockStart && isInRange(cell.iso)) {
      classes.push(isRangeStart(cell) ? 'jalali-calendar-day-selected' : 'jalali-calendar-day-in-range')
    }
  }
  else if (props.mode === 'range' && isInRange(cell.iso)) {
    if (isRangeStart(cell) || isRangeEnd(cell)) classes.push('jalali-calendar-day-selected')
    else classes.push('jalali-calendar-day-in-range')
  }
  else if (props.mode === 'range' && isRangeStart(cell) && !rangeEnd.value) {
    // Range pick in progress: still mark the start day when end is empty.
    classes.push('jalali-calendar-day-selected')
  }
  else if (isSelected(cell)) {
    classes.push('jalali-calendar-day-selected')
  }
  if (isTodayCell(cell)) classes.push('jalali-calendar-day-today')
  return classes.join(' ')
}

const rangeOutsideView = computed(() => {
  if (props.mode !== 'range' || !model.value || !rangeEnd.value) return false
  const start = model.value <= rangeEnd.value ? model.value : rangeEnd.value
  const end = model.value <= rangeEnd.value ? rangeEnd.value : model.value
  const monthStart = jalaaliToIso(viewYear.value, viewMonth.value, 1)
  const monthEnd = jalaaliToIso(viewYear.value, viewMonth.value, jalaaliDaysInMonth(viewYear.value, viewMonth.value))
  return end < monthStart || start > monthEnd
})

function jumpToRangeStart() {
  if (!model.value) return
  const j = isoToJalaali(model.value)
  viewYear.value = j.jy
  viewMonth.value = j.jm
}
</script>

<template>
  <div
    class="jalali-calendar"
    :class="[
      variant === 'owner' ? 'jalali-calendar-owner' : 'jalali-calendar-default',
      (selectedTone ?? 'charcoal') === 'charcoal' ? 'jalali-calendar-sel-charcoal' : '',
      squareCells ? 'jalali-calendar-square-cells' : '',
    ]"
  >
    <!-- RTL UX: month on start; prev=→ / next=← (matches owner day nav + Canva frames). -->
    <div class="mb-3 flex items-center justify-between gap-2">
      <p class="jalali-calendar-month min-w-0 flex-1 truncate text-start text-sm font-bold">{{ monthLabel }}</p>
      <div class="flex shrink-0 gap-0.5">
        <button type="button" class="jalali-calendar-nav" :aria-label="t('calendar.prevMonth')" @click="prevMonth">
          <AppIcon name="chevron_right" size="sm" />
        </button>
        <button type="button" class="jalali-calendar-nav" :aria-label="t('calendar.nextMonth')" @click="nextMonth">
          <AppIcon name="chevron_left" size="sm" />
        </button>
      </div>
    </div>

    <p
      v-if="sequentialRangeHint"
      class="jalali-calendar-sequential-hint mb-2 text-start text-xs font-bold text-[#8f8f8b]"
      aria-live="polite"
    >
      {{ sequentialRangeHint }}
    </p>

    <div class="jalali-calendar-weekdays grid grid-cols-7 gap-1 text-center text-xs font-bold">
      <span v-for="weekday in PERSIAN_WEEKDAYS" :key="weekday">{{ weekday }}</span>
    </div>

    <button
      v-if="rangeOutsideView"
      type="button"
      class="jalali-calendar-range-jump mt-2 w-full"
      @click="jumpToRangeStart"
    >
      {{ t('calendar.showSelectedRange') }}
    </button>

    <div class="mt-1 grid grid-cols-7 gap-1">
      <span v-for="(cell, index) in calendarCells" :key="index">
        <button
          v-if="cell.day && cell.iso"
          type="button"
          class="jalali-calendar-day"
          :class="cellClass(cell)"
          :disabled="isDisabled(cell)"
          :aria-current="isTodayCell(cell) ? 'date' : undefined"
          @click="selectDay(cell.iso!)"
        >
          <span>{{ formatNumber(cell.day) }}</span>
          <i
            v-if="cell.iso && dayMarks[cell.iso]"
            class="jalali-day-dot"
            :class="dayMarks[cell.iso] === 'busy' ? 'jalali-day-dot-busy' : 'jalali-day-dot-soft'"
            aria-hidden="true"
          />
        </button>
      </span>
    </div>

    <button
      type="button"
      class="jalali-calendar-today-footer mt-3 w-full"
      :disabled="todayFooterDisabled"
      :aria-disabled="todayFooterDisabled ? 'true' : undefined"
      @click="goToToday"
    >
      {{ t('calendar.today') }}
    </button>
  </div>
</template>

<style scoped>
.jalali-calendar {
  /* Fill sheet/field width — avoid 100vw (ignores padding) and cramped 18rem cap */
  width: 100%;
  max-width: none;
  margin-inline: auto;
  box-sizing: border-box;
}
.jalali-calendar-default {
  border-radius: var(--sz-canva-radius, 0);
  border: 1px solid var(--sz-border);
  background: #fff;
  padding: 0.75rem 0.65rem 0.85rem;
  box-shadow: var(--sz-shadow-sm, none);
}
.jalali-calendar-owner {
  background: #fff;
  padding: 0.25rem 0.15rem 0.5rem;
}
.jalali-calendar-owner .jalali-calendar-month {
  color: var(--sz-accent);
}
.jalali-calendar-owner .jalali-calendar-weekdays {
  color: var(--sz-accent);
}
.jalali-calendar-owner .jalali-calendar-nav {
  border: 0;
  background: transparent;
  color: var(--sz-accent);
  border-radius: 2px;
}
.jalali-calendar-nav {
  display: inline-flex;
  height: 2.5rem;
  width: 2.5rem;
  align-items: center;
  justify-content: center;
  border-radius: 2px;
  border: 1px solid var(--sz-border);
  background: var(--sz-bg);
  color: var(--sz-accent);
  font-size: 1.1rem;
  font-weight: 700;
  line-height: 1;
}
.jalali-calendar-today-footer {
  min-height: 2.75rem;
  border-radius: 2px;
  border: 1px solid var(--sz-accent);
  background: var(--sz-bg);
  padding: 0.55rem 0.75rem;
  font-size: 0.88rem;
  font-weight: 800;
  color: var(--sz-accent);
  -webkit-appearance: none;
  appearance: none;
}
@media (hover: hover) {
  .jalali-calendar-today-footer:hover:not(:disabled) {
    background: var(--sz-bg-elevated);
  }
}
.jalali-calendar-today-footer:disabled {
  cursor: default;
  opacity: 0.45;
  border-color: var(--sz-border);
  color: var(--sz-navy);
}
.jalali-calendar-range-jump {
  border-radius: 2px;
  border: 1px solid #16a34a;
  background: #dcfce7;
  padding: 0.4rem 0.75rem;
  font-size: 0.75rem;
  font-weight: 700;
  color: #14532d;
}
.jalali-calendar-range-jump:hover {
  background: #bbf7d0;
}
.jalali-calendar-day {
  display: flex;
  height: 2.5rem;
  width: 100%;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.1rem;
  border-radius: 2px;
  font-size: 0.82rem;
  font-weight: 600;
  color: var(--sz-navy);
  /* Safari/iOS: allow custom background on <button> (preflight uses appearance: button). */
  -webkit-appearance: none;
  appearance: none;
  background-color: transparent;
  border: 0;
}
.jalali-calendar-owner .jalali-calendar-day {
  border-radius: 2px;
}
/* Touch sticky :hover must not wash selected days to white-on-white. */
@media (hover: hover) {
  .jalali-calendar-day:hover:not(:disabled):not(.jalali-calendar-day-selected):not(.jalali-calendar-day-in-range) {
    background-color: var(--sz-bg-elevated);
  }
}
/* Today (not selected): accent ring — distinct from green selection fill */
.jalali-calendar-day.jalali-calendar-day-today:not(.jalali-calendar-day-selected):not(.jalali-calendar-day-in-range) {
  box-shadow: inset 0 0 0 2px var(--sz-accent);
  font-weight: 800;
}
/* Selected = SoT .cxcg .sel: green fill, white number, dark-green border. */
.jalali-calendar-day.jalali-calendar-day-selected {
  background-color: #16a34a !important;
  color: #fff !important;
  font-weight: 700;
  box-shadow: inset 0 0 0 1px #14532d;
}
.jalali-calendar-day.jalali-calendar-day-selected > span {
  color: #fff !important;
}
.jalali-calendar-day.jalali-calendar-day-selected:hover,
.jalali-calendar-day.jalali-calendar-day-selected:focus-visible {
  background-color: #15803d !important;
  color: #fff !important;
}
.jalali-calendar-day.jalali-calendar-day-in-range {
  background-color: #dcfce7 !important;
  color: #14532d !important;
  box-shadow: inset 0 0 0 1px #86efac;
}
.jalali-calendar-day.jalali-calendar-day-in-range > span {
  color: #14532d !important;
}
.jalali-calendar-day-disabled {
  cursor: not-allowed;
  color: var(--sz-border);
  opacity: 0.45;
}
@media (hover: hover) {
  .jalali-calendar-day-disabled:hover {
    background-color: transparent;
  }
}
.jalali-day-dot {
  display: block;
  height: 4px;
  width: 4px;
  border-radius: 1px;
}
.jalali-day-dot-busy {
  background: #16a34a;
}
.jalali-day-dot-soft {
  background: #c9c4bb;
}

/* ── HTML SoT fidelity (.cal-card / .cal-nav / .cal-head / .cal-cell) — visual only ── */
.jalali-calendar-default {
  border-radius: 16px;
  border: 1px solid rgba(44, 44, 42, 0.08);
  box-shadow: none;
  padding: 18px;
}
.jalali-calendar-month { font-size: 13px; font-weight: 700; color: #2c2c2a; }
.jalali-calendar-owner .jalali-calendar-month { color: #2c2c2a; }
.jalali-calendar-nav,
.jalali-calendar-owner .jalali-calendar-nav {
  height: 2rem; width: 2rem; border: 0; background: transparent;
  color: #8f8f8b; border-radius: 6px; font-size: 16px;
}
.jalali-calendar-nav:hover { background: rgba(44, 44, 42, 0.05); }
.jalali-calendar-weekdays,
.jalali-calendar-owner .jalali-calendar-weekdays {
  font-size: 11px; font-weight: 400; color: #8f8f8b; margin-bottom: 6px;
}
.jalali-calendar-day,
.jalali-calendar-owner .jalali-calendar-day {
  height: auto; aspect-ratio: 1; border: 1px solid transparent; border-radius: 9px; font-size: 12.5px;
  font-weight: 500; color: #2c2c2a; gap: 3px; transition: background-color .15s, border-color .15s;
}
.jalali-calendar-day:hover:not(:disabled) { background-color: rgba(196, 30, 30, 0.07); border-color: rgba(196, 30, 30, 0.18); }
.jalali-calendar-day.jalali-calendar-day-disabled { color: #c9c6c2; }
.jalali-calendar-day.jalali-calendar-day-today { border-color: #2c2c2a; box-shadow: none; font-weight: 700; }
.jalali-calendar-day.jalali-calendar-day-selected,
.jalali-calendar-day.jalali-calendar-day-selected:hover { background-color: #16a34a; color: #fff; }
.jalali-calendar-day.jalali-calendar-day-in-range { background-color: rgba(44, 44, 42, 0.08); }
/* variant="owner" = SoT .cal-card schedule calendars: .cal-cell.sel { background: var(--charcoal); color: #fff } */
.jalali-calendar-sel-charcoal .jalali-calendar-day.jalali-calendar-day-selected,
.jalali-calendar-sel-charcoal .jalali-calendar-day.jalali-calendar-day-selected:hover,
.jalali-calendar-sel-charcoal .jalali-calendar-day.jalali-calendar-day-selected:focus-visible {
  background-color: #2c2c2a !important;
  color: #fff !important;
  border-color: #2c2c2a;
  box-shadow: none;
}
.jalali-calendar-sel-charcoal .jalali-calendar-day.jalali-calendar-day-selected > span { color: #fff !important; }
/* SoT .cal-cell.sel .cd { background: #fff } */
.jalali-calendar-sel-charcoal .jalali-calendar-day-selected .jalali-day-dot { background: #fff !important; }
.jalali-calendar-today-footer {
  border-radius: 10px; border: 1px solid rgba(44, 44, 42, 0.12); background: #fff;
  color: #2c2c2a; font-size: 12px; font-weight: 700; min-height: 2.5rem;
}
.jalali-calendar-range-jump { border-radius: 10px; }
.jalali-calendar-square-cells .jalali-calendar-day,
.jalali-calendar-square-cells.jalali-calendar-owner .jalali-calendar-day,
.jalali-calendar-square-cells .jalali-calendar-nav,
.jalali-calendar-square-cells .jalali-calendar-today-footer,
.jalali-calendar-square-cells .jalali-calendar-range-jump {
  border-radius: 0 !important;
}
</style>
