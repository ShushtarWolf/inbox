<script setup lang="ts">
import { isOwnerFinanceTxFiltersActive, type FinanceBookingKindFilter, type FinanceLegendFilter, type FinancePackageSeatKindFilter, type FinancePaymentFilter, type FinanceSessionFilter, type FinanceTxSortDir, type FinanceTxSortKey, type OwnerFinanceTxFilterState } from '#shared/financeTransactions.ts'

const session = defineModel<FinanceSessionFilter>('session', { required: true })
const bookingKind = defineModel<FinanceBookingKindFilter>('bookingKind', { required: true })
const packageSeatKind = defineModel<FinancePackageSeatKindFilter>('packageSeatKind', { required: true })
const payment = defineModel<FinancePaymentFilter>('payment', { required: true })
const legend = defineModel<FinanceLegendFilter>('legend', { required: true })
const guest = defineModel<string>('guest', { required: true })
const discountCode = defineModel<string>('discountCode', { required: true })
const reservedFrom = defineModel<string>('reservedFrom', { required: true })
const reservedTo = defineModel<string>('reservedTo', { required: true })
const paidFrom = defineModel<string>('paidFrom', { required: true })
const paidTo = defineModel<string>('paidTo', { required: true })
const sortKey = defineModel<FinanceTxSortKey>('sortKey', { required: true })
const sortDir = defineModel<FinanceTxSortDir>('sortDir', { required: true })

const props = withDefaults(defineProps<{
  showSession?: boolean
  /** always: report cards. narrow: phone list, table headers sort on desktop. */
  sortMode?: 'never' | 'always' | 'narrow'
  /** Page-specific filter defaults (session default differs on finance vs report). */
  defaults: OwnerFinanceTxFilterState
}>(), {
  showSession: true,
  sortMode: 'never',
})

const emit = defineEmits<{
  cleared: []
}>()

const { t } = useI18n()
const { formatNumber } = useFormatters()

/** Phone-width finance tabs: collapsed by default so the tx list stays reachable. */
const mobileFiltersOpen = ref(false)

const sessionFilterOptions = computed(() => ([
  { value: 'all' as const, label: t('owner.financeTable.sessionFilterAll') },
  { value: 'free' as const, label: t('owner.financeTable.sessionFilterFree') },
  { value: 'coach' as const, label: t('owner.financeTable.sessionFilterCoach') },
]))

const bookingKindOptions = computed(() => ([
  { value: 'all' as const, label: t('owner.financeTable.sessionFilterAll') },
  { value: 'normal' as const, label: t('owner.financeTable.bookingKindNormal') },
  { value: 'package' as const, label: t('owner.financeTable.bookingKindPackage') },
  { value: 'coach' as const, label: t('owner.financeTable.bookingKindCoach') },
]))

const packageSeatKindOptions = computed(() => ([
  { value: 'all' as const, label: t('owner.financeTable.sessionFilterAll') },
  { value: 'OPEN' as const, label: t('owner.financeTable.packageSeatKindOpen') },
  { value: 'STUDENT' as const, label: t('owner.financeTable.packageSeatKindStudent') },
]))

const legendOptions = computed(() => ([
  { value: 'all' as const, label: t('owner.financeTable.sessionFilterAll') },
  { value: 'free' as const, label: t('owner.status.FREE') },
  { value: 'reserved' as const, label: t('owner.status.RESERVED') },
  { value: 'season' as const, label: t('owner.legendSeason') },
  { value: 'pending' as const, label: t('owner.status.PENDING') },
  // مسدود is calendar-only — not an accounting filter.
  { value: 'paid' as const, label: t('owner.legendPaid') },
  { value: 'note' as const, label: t('owner.legendNote') },
]))

const paymentOptions = computed(() => ([
  { value: 'all' as const, label: t('owner.financeTable.sessionFilterAll') },
  { value: 'cash' as const, label: t('owner.financeTable.paymentCash') },
  { value: 'ipg' as const, label: t('owner.financeTable.paymentIpg') },
  { value: 'unpaid' as const, label: t('owner.financeTable.paymentUnpaid') },
]))

const sortOptions: FinanceTxSortKey[] = ['reservation', 'reservedAt', 'paidAt', 'guest', 'method', 'amount']

const hasDateFilter = computed(() => Boolean(reservedFrom.value || reservedTo.value || paidFrom.value || paidTo.value))

const filterState = computed<OwnerFinanceTxFilterState>(() => ({
  session: session.value,
  bookingKind: bookingKind.value,
  packageSeatKind: packageSeatKind.value,
  payment: payment.value,
  legend: legend.value,
  guest: guest.value,
  discountCode: discountCode.value,
  reservedFrom: reservedFrom.value,
  reservedTo: reservedTo.value,
  paidFrom: paidFrom.value,
  paidTo: paidTo.value,
  sortKey: sortKey.value,
  sortDir: sortDir.value,
}))

const hasActiveFilters = computed(() => isOwnerFinanceTxFiltersActive(filterState.value, props.defaults))

const activeFilterCount = computed(() => {
  let n = 0
  const d = props.defaults
  const c = filterState.value
  if (props.showSession && c.session !== d.session) n++
  if (c.legend !== (d.legend ?? 'all')) n++
  if (c.bookingKind !== (d.bookingKind ?? 'all')) n++
  if (c.packageSeatKind !== (d.packageSeatKind ?? 'all')) n++
  if (c.payment !== (d.payment ?? 'all')) n++
  if ((c.guest ?? '').trim() !== (d.guest ?? '').trim()) n++
  if ((c.discountCode ?? '').trim() !== (d.discountCode ?? '').trim()) n++
  if ((c.reservedFrom ?? '') !== (d.reservedFrom ?? '') || (c.reservedTo ?? '') !== (d.reservedTo ?? '')) n++
  if ((c.paidFrom ?? '') !== (d.paidFrom ?? '') || (c.paidTo ?? '') !== (d.paidTo ?? '')) n++
  if (c.sortKey !== (d.sortKey ?? 'reservedAt') || c.sortDir !== (d.sortDir ?? 'desc')) n++
  return n
})

const mobileFiltersToggleLabel = computed(() => {
  const n = activeFilterCount.value
  if (n === 0) return t('owner.financeTable.filtersToggle')
  return t('owner.financeTable.filtersToggleActive', { n: formatNumber(n) })
})

function clearDates() {
  reservedFrom.value = ''
  reservedTo.value = ''
  paidFrom.value = ''
  paidTo.value = ''
}

function clearAllFilters() {
  const d = props.defaults
  session.value = d.session
  bookingKind.value = d.bookingKind ?? 'all'
  packageSeatKind.value = d.packageSeatKind ?? 'all'
  payment.value = d.payment ?? 'all'
  legend.value = d.legend ?? 'all'
  guest.value = d.guest ?? ''
  discountCode.value = d.discountCode ?? ''
  reservedFrom.value = d.reservedFrom ?? ''
  reservedTo.value = d.reservedTo ?? ''
  paidFrom.value = d.paidFrom ?? ''
  paidTo.value = d.paidTo ?? ''
  sortKey.value = d.sortKey ?? 'reservedAt'
  sortDir.value = d.sortDir ?? 'desc'
  emit('cleared')
}

const visibleKindOptions = computed(() => (
  props.showSession ? bookingKindOptions.value : bookingKindOptions.value.filter((opt) => opt.value !== 'coach')
))

function sortLabel(key: FinanceTxSortKey) {
  if (key === 'reservation') return t('owner.financeTable.reservation')
  if (key === 'reservedAt') return t('owner.financeTable.reservedAt')
  if (key === 'paidAt') return t('owner.financeTable.paidAt')
  if (key === 'guest') return t('owner.financeTable.guest')
  if (key === 'method') return t('owner.financeTable.method')
  return t('owner.financeTable.income')
}
</script>

<template>
  <div class="owner-finance-tx-filters space-y-2">
    <button
      type="button"
      class="canva-session-filter-btn flex w-full items-center justify-between gap-2 text-start max-[430px]:flex min-[431px]:hidden"
      :aria-expanded="mobileFiltersOpen"
      aria-controls="owner-finance-tx-filters-panel"
      @click="mobileFiltersOpen = !mobileFiltersOpen"
    >
      <span class="font-bold">{{ mobileFiltersToggleLabel }}</span>
      <AppIcon
        name="expand_more"
        size="sm"
        class="shrink-0 transition-transform duration-200"
        :class="mobileFiltersOpen ? 'rotate-180' : ''"
        aria-hidden="true"
      />
    </button>

    <div
      id="owner-finance-tx-filters-panel"
      class="space-y-2"
      :class="mobileFiltersOpen ? '' : 'max-[430px]:hidden'"
    >
    <AppFilterClearButton :show="hasActiveFilters" @click="clearAllFilters" />

    <div
      v-if="showSession"
      class="canva-session-filter-row"
      role="group"
      :aria-label="t('owner.sessionTypeFilterHint')"
    >
      <button
        v-for="opt in sessionFilterOptions"
        :key="opt.value"
        type="button"
        class="canva-session-filter-btn"
        :class="session === opt.value ? 'canva-session-filter-btn-on' : ''"
        @click="session = opt.value"
      >
        {{ opt.label }}
      </button>
    </div>

    <div class="text-start">
      <span class="mb-1 block text-xs font-bold text-brand-navy">{{ t('owner.financeTable.legendFilter') }}</span>
      <div class="canva-session-filter-row" role="group" :aria-label="t('owner.financeTable.legendFilter')">
        <button
          v-for="opt in legendOptions"
          :key="opt.value"
          type="button"
          class="canva-session-filter-btn"
          :class="legend === opt.value ? 'canva-session-filter-btn-on' : ''"
          @click="legend = opt.value"
        >
          {{ opt.label }}
        </button>
      </div>
    </div>

    <div class="text-start">
      <span class="mb-1 block text-xs font-bold text-brand-navy">{{ t('owner.financeTable.bookingKind') }}</span>
      <div class="canva-session-filter-row" role="group" :aria-label="t('owner.financeTable.bookingKind')">
        <button
          v-for="opt in visibleKindOptions"
          :key="opt.value"
          type="button"
          class="canva-session-filter-btn"
          :class="bookingKind === opt.value ? 'canva-session-filter-btn-on' : ''"
          @click="bookingKind = opt.value"
        >
          {{ opt.label }}
        </button>
      </div>
    </div>

    <div class="text-start">
      <span class="mb-1 block text-xs font-bold text-brand-navy">{{ t('owner.financeTable.packageSeatKind') }}</span>
      <div class="canva-session-filter-row" role="group" :aria-label="t('owner.financeTable.packageSeatKind')">
        <button
          v-for="opt in packageSeatKindOptions"
          :key="opt.value"
          type="button"
          class="canva-session-filter-btn"
          :class="packageSeatKind === opt.value ? 'canva-session-filter-btn-on' : ''"
          @click="packageSeatKind = opt.value"
        >
          {{ opt.label }}
        </button>
      </div>
    </div>

    <div class="text-start">
      <span class="mb-1 block text-xs font-bold text-brand-navy">{{ t('owner.financeTable.paymentFilter') }}</span>
      <div class="canva-session-filter-row" role="group" :aria-label="t('owner.financeTable.paymentFilter')">
        <button
          v-for="opt in paymentOptions"
          :key="opt.value"
          type="button"
          class="canva-session-filter-btn"
          :class="payment === opt.value ? 'canva-session-filter-btn-on' : ''"
          @click="payment = opt.value"
        >
          {{ opt.label }}
        </button>
      </div>
    </div>

    <label class="block text-start">
      <span class="mb-1 block text-xs font-bold text-brand-navy">{{ t('owner.financeTable.guestSearch') }}</span>
      <input
        v-model="guest"
        type="search"
        class="canva-finance-date w-full"
        :placeholder="t('owner.financeTable.guestSearch')"
        :aria-label="t('owner.financeTable.guestSearch')"
      >
    </label>

    <label class="block text-start">
      <span class="mb-1 block text-xs font-bold text-brand-navy">{{ t('owner.financeTable.discountSearch') }}</span>
      <input
        v-model="discountCode"
        type="search"
        dir="ltr"
        class="canva-finance-date w-full"
        :placeholder="t('owner.financeTable.discountSearch')"
        :aria-label="t('owner.financeTable.discountSearch')"
      >
    </label>

    <div class="grid grid-cols-1 gap-2 min-[431px]:grid-cols-2">
      <div class="text-start">
        <span class="mb-1 block text-xs font-bold text-brand-navy">{{ t('owner.financeTable.reservedAt') }}</span>
        <span class="flex gap-2">
          <AppIsoDateFilterInput
            v-model="reservedFrom"
            input-class="canva-finance-date tabular-nums"
            :aria-label="`${t('owner.financeTable.reservedAt')} ${t('owner.financeTable.dateFrom')}`"
          />
          <AppIsoDateFilterInput
            v-model="reservedTo"
            class="min-w-0 flex-1"
            input-class="canva-finance-date tabular-nums"
            :aria-label="`${t('owner.financeTable.reservedAt')} ${t('owner.financeTable.dateTo')}`"
          />
        </span>
      </div>
      <div class="text-start">
        <span class="mb-1 block text-xs font-bold text-brand-navy">{{ t('owner.financeTable.paidAt') }}</span>
        <span class="flex gap-2">
          <AppIsoDateFilterInput
            v-model="paidFrom"
            class="min-w-0 flex-1"
            input-class="canva-finance-date tabular-nums"
            :aria-label="`${t('owner.financeTable.paidAt')} ${t('owner.financeTable.dateFrom')}`"
          />
          <AppIsoDateFilterInput
            v-model="paidTo"
            class="min-w-0 flex-1"
            input-class="canva-finance-date tabular-nums"
            :aria-label="`${t('owner.financeTable.paidAt')} ${t('owner.financeTable.dateTo')}`"
          />
        </span>
      </div>
    </div>

    <button
      v-if="hasDateFilter"
      type="button"
      class="canva-session-filter-btn"
      @click="clearDates"
    >
      {{ t('owner.financeTable.clearDates') }}
    </button>

    <label
      v-if="sortMode !== 'never'"
      class="flex items-center gap-2 text-start text-xs font-bold text-brand-navy"
      :class="sortMode === 'narrow' ? 'min-[431px]:hidden' : ''"
    >
      <span>{{ t('owner.financeTable.sortBy') }}</span>
      <select v-model="sortKey" class="canva-finance-date" dir="rtl">
        <option v-for="key in sortOptions" :key="key" :value="key">{{ sortLabel(key) }}</option>
      </select>
      <button
        type="button"
        class="canva-session-filter-btn"
        @click="sortDir = sortDir === 'asc' ? 'desc' : 'asc'"
      >
        {{ sortDir === 'asc' ? '↑' : '↓' }}
      </button>
    </label>
    </div>
  </div>
</template>
