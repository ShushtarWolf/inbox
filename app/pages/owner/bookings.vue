<script setup lang="ts">
import { filterBookingsByTime, type BookingTimeFilter } from '#shared/bookingTimeFilter.ts'

definePageMeta({ layout: 'dashboard-owner', middleware: ['auth', 'role'], role: 'CLUB_ADMIN', ssr: false })

const { t, te } = useI18n()
const localePath = useLocalePath()
const {
  formatCurrency,
  formatIsoDate,
  formatNumber,
  formatPhone,
  formatTimeRange,
} = useFormatters()
const { today } = useLocalDate()

const timeChips = [
  { value: 'upcoming' as const, labelKey: 'athlete.historyTimeUpcoming' },
  { value: 'past' as const, labelKey: 'athlete.historyTimePast' },
  { value: 'all' as const, labelKey: 'athlete.historyFilterAll' },
]
const statusChips = [
  { value: 'all' as const, labelKey: 'athlete.historyFilterAll' },
  { value: 'unpaid' as const, labelKey: 'athlete.historyStatusUnpaid' },
  { value: 'paid' as const, labelKey: 'athlete.historyStatusPaid' },
  { value: 'cancelled' as const, labelKey: 'athlete.historyStatusCancelled' },
]

type OwnerBookingItem = {
  id: string
  status: string
  paymentStatus: string | null
  paymentMethod?: string | null
  unpaid: boolean
  guestName: string
  guestMobile: string | null
  courtName: string
  coachName: string | null
  date: string
  startTime: string
  endTime: string
  amount: number
  source?: string | null
  comments?: string | null
  equipmentSummary: string | null
  equipment: Array<{ name: string; quantity: number; lineTotal: number }>
}

const timeFilter = ref<BookingTimeFilter>('upcoming')
const statusFilter = ref<'all' | 'unpaid' | 'paid' | 'cancelled'>('all')
const search = ref('')
const selected = ref<OwnerBookingItem | null>(null)

const query = computed(() => ({
  take: 200,
  status: statusFilter.value,
}))

const { data, pending, error } = await useAuthedFetch<{ items?: OwnerBookingItem[] }>(
  '/api/owner/bookings',
  { query },
)

const items = computed(() => {
  const q = search.value.trim().toLowerCase()
  let rows = data.value?.items || []
  if (q) {
    rows = rows.filter((item) => {
      const hay = `${item.guestName} ${item.guestMobile || ''} ${item.courtName} ${item.coachName || ''}`.toLowerCase()
      return hay.includes(q)
    })
  }
  return filterBookingsByTime(rows, timeFilter.value, today())
})

function bookingStatusLabel(status: string) {
  const key = `booking.status.${status}`
  return te(key) ? t(key) : status
}

function paymentStatusLabel(status: string | null | undefined) {
  if (!status) return '—'
  const key = `booking.paymentStatus.${status}`
  return te(key) ? t(key) : status
}

function openDetail(item: OwnerBookingItem) {
  selected.value = item
}

function closeDetail() {
  selected.value = null
}

function calendarLink(item: OwnerBookingItem) {
  return localePath({ path: '/owner/calendar', query: { date: item.date } })
}
</script>

<template>
  <div class="venus-page-stack">
    <div class="canva-cal-sheet -mx-4 min-[431px]:mx-0">
      <h1 class="mb-3 text-start text-base font-bold text-brand-navy min-[431px]:text-xl">
        {{ t('owner.bookings') }}
      </h1>

      <div class="canva-history-chips mb-2 flex flex-wrap gap-2" role="group" :aria-label="t('athlete.historyTimeFilterGroup')">
        <button
          v-for="chip in timeChips"
          :key="chip.value"
          type="button"
          class="canva-history-chip"
          :class="{ 'canva-history-chip-on': timeFilter === chip.value }"
          :aria-pressed="timeFilter === chip.value"
          @click="timeFilter = chip.value"
        >
          {{ t(chip.labelKey) }}
        </button>
      </div>
      <div class="canva-history-chips mb-3 flex flex-wrap gap-2" role="group" :aria-label="t('athlete.historyFilterGroup')">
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

      <label class="mb-3 block">
        <span class="sr-only">{{ t('owner.bookingsSearch') }}</span>
        <input
          v-model="search"
          type="search"
          class="neo-input w-full"
          :placeholder="t('owner.bookingsSearch')"
        >
      </label>

      <AppAsyncState
        :pending="pending"
        :error="error"
        :empty="!items.length"
        skeleton-variant="table"
      >
        <div class="flex flex-col gap-2">
          <button
            v-for="item in items"
            :key="item.id"
            type="button"
            class="canva-finance-tx-card w-full text-start"
            @click="openDetail(item)"
          >
            <div class="min-w-0 flex-1">
              <div class="flex items-start justify-between gap-2">
                <p class="text-sm font-bold text-brand-navy">{{ item.guestName || '—' }}</p>
                <span class="shrink-0 text-[11px] font-bold text-brand-gray-600">
                  {{ bookingStatusLabel(item.status) }}
                </span>
              </div>
              <p class="mt-0.5 text-xs text-brand-gray-600">
                {{ item.courtName }}
                <template v-if="item.coachName"> · {{ item.coachName }}</template>
              </p>
              <p class="mt-0.5 text-[11px] text-brand-gray-500">
                <bdi dir="ltr" class="tabular-nums">{{ formatIsoDate(item.date) }}</bdi>
                ·
                <bdi dir="ltr" class="tabular-nums">{{ formatTimeRange(item.startTime, item.endTime) }}</bdi>
              </p>
              <p v-if="item.equipmentSummary" class="mt-0.5 text-[11px] font-bold text-brand-navy">
                {{ item.equipmentSummary }}
              </p>
              <p class="mt-1 text-xs font-bold tabular-nums text-brand-primary">
                {{ formatCurrency(item.amount) }}
                <span class="ms-2 font-medium text-brand-gray-600">{{ paymentStatusLabel(item.paymentStatus) }}</span>
              </p>
            </div>
          </button>
        </div>
      </AppAsyncState>
    </div>

    <AppModal
      :open="Boolean(selected)"
      patterned
      close-icon
      sheet
      :title="t('owner.bookingDetailTitle')"
      max-width-class="canva-phone-shell max-w-sm"
      @close="closeDetail"
    >
      <div v-if="selected" class="space-y-1 px-1 pb-4 text-sm">
        <div class="canva-detail-row">
          <span class="text-brand-gray-500">{{ t('owner.guestLabel') }}</span>
          <span class="max-w-[60%] text-start font-bold text-brand-navy">{{ selected.guestName || '—' }}</span>
        </div>
        <div class="canva-detail-row">
          <span class="text-brand-gray-500">{{ t('owner.guestMobile') }}</span>
          <bdi dir="ltr" class="font-bold tabular-nums text-brand-navy">
            {{ selected.guestMobile ? formatPhone(selected.guestMobile) : '—' }}
          </bdi>
        </div>
        <div class="canva-detail-row">
          <span class="text-brand-gray-500">{{ t('owner.financeTable.reservation') }}</span>
          <span class="max-w-[60%] text-start font-bold text-brand-navy">
            {{ selected.courtName }}
            <template v-if="selected.coachName"> · {{ selected.coachName }}</template>
          </span>
        </div>
        <div class="canva-detail-row">
          <span class="text-brand-gray-500">{{ t('owner.bookingsWhen') }}</span>
          <span class="font-bold text-brand-navy">
            <bdi dir="ltr" class="tabular-nums">{{ formatIsoDate(selected.date) }}</bdi>
            ·
            <bdi dir="ltr" class="tabular-nums">{{ formatTimeRange(selected.startTime, selected.endTime) }}</bdi>
          </span>
        </div>
        <div class="canva-detail-row">
          <span class="text-brand-gray-500">{{ t('owner.paymentStatusLabel') }}</span>
          <span class="font-bold text-brand-navy">{{ paymentStatusLabel(selected.paymentStatus) }}</span>
        </div>
        <div class="canva-detail-row" :class="{ 'border-b-0': !selected.equipment.length && !selected.comments }">
          <span class="text-brand-gray-500">{{ t('owner.financeTable.income') }}</span>
          <span class="font-bold tabular-nums text-brand-primary">{{ formatCurrency(selected.amount) }}</span>
        </div>
        <div
          v-if="selected.equipment.length"
          class="canva-detail-row"
          :class="{ 'border-b-0': !selected.comments }"
        >
          <span class="text-brand-gray-500">{{ t('owner.equipmentDetailLabel') }}</span>
          <span class="max-w-[60%] whitespace-pre-line text-start font-bold text-brand-navy">
            {{ selected.equipment.map((row) => {
              const line = t('athlete.historyEquipmentQty', { qty: formatNumber(row.quantity), name: row.name })
              return row.lineTotal > 0 ? `${line} · ${formatCurrency(row.lineTotal)}` : line
            }).join('، ') }}
          </span>
        </div>
        <div v-if="selected.comments" class="canva-detail-row border-b-0">
          <span class="text-brand-gray-500">{{ t('owner.noteLabel') }}</span>
          <span class="max-w-[60%] whitespace-pre-line text-start font-bold text-brand-navy">{{ selected.comments }}</span>
        </div>

        <NuxtLink
          :to="calendarLink(selected)"
          class="canva-gate-btn-primary mt-4 block w-full text-center"
          @click="closeDetail"
        >
          {{ t('owner.bookingsOpenCalendar') }}
        </NuxtLink>
      </div>
    </AppModal>
  </div>
</template>
