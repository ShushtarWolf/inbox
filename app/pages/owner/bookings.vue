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
  formatTimeLabel,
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

function payBadgeClass(item: OwnerBookingItem) {
  if (item.status === 'CANCELLED') return 'is-cancelled'
  if (item.unpaid) return 'is-unpaid'
  return 'is-paid'
}

function payBadgeLabel(item: OwnerBookingItem) {
  if (item.status === 'CANCELLED') return bookingStatusLabel(item.status)
  return paymentStatusLabel(item.paymentStatus)
}

function equipmentCardLine(item: OwnerBookingItem) {
  if (!item.equipment.length) return ''
  return item.equipment.map((row) => (
    `${row.name} × ${formatNumber(row.quantity)}\u00a0${t('owner.equipmentQtyUnit')}`
  )).join('، ')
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
            class="canva-booking-card"
            @click="openDetail(item)"
          >
            <div class="canva-booking-card-top">
              <p class="min-w-0 text-sm font-bold text-brand-navy">{{ item.guestName || '—' }}</p>
              <span class="canva-booking-pay-badge" :class="payBadgeClass(item)">
                {{ payBadgeLabel(item) }}
              </span>
            </div>
            <p class="canva-booking-card-meta">
              {{ item.courtName }}
              <template v-if="item.coachName">
                <span class="px-1 text-brand-gray-400" aria-hidden="true">·</span>{{ item.coachName }}
              </template>
            </p>
            <p class="canva-booking-card-meta">
              <bdi dir="ltr" class="tabular-nums">{{ formatIsoDate(item.date) }}</bdi>
              <span class="px-1 text-brand-gray-400" aria-hidden="true">·</span>
              <span dir="ltr" class="inline-block tabular-nums">
                {{ formatTimeLabel(item.startTime) }} – {{ formatTimeLabel(item.endTime) }}
              </span>
            </p>
            <p v-if="equipmentCardLine(item)" class="canva-booking-card-equip">
              {{ equipmentCardLine(item) }}
            </p>
            <div class="canva-booking-card-pay">
              <span class="font-bold tabular-nums text-brand-primary">{{ formatCurrency(item.amount) }}</span>
              <span v-if="item.guestMobile" class="tabular-nums text-brand-gray-500">
                <bdi dir="ltr">{{ formatPhone(item.guestMobile) }}</bdi>
              </span>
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
      max-width-class="canva-phone-shell canva-booking-detail-sheet max-w-sm"
      @close="closeDetail"
    >
      <div v-if="selected" class="space-y-0 px-1 pb-4 text-sm">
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
          <span class="text-brand-gray-500">{{ t('owner.bookingsCourt') }}</span>
          <span class="max-w-[60%] text-start font-bold text-brand-navy">
            {{ selected.courtName }}
            <template v-if="selected.coachName">
              <span class="px-1 text-brand-gray-400" aria-hidden="true">·</span>{{ selected.coachName }}
            </template>
          </span>
        </div>
        <div class="canva-detail-row">
          <span class="text-brand-gray-500">{{ t('owner.bookingsDate') }}</span>
          <bdi dir="ltr" class="font-bold tabular-nums text-brand-navy">{{ formatIsoDate(selected.date) }}</bdi>
        </div>
        <div class="canva-detail-row">
          <span class="text-brand-gray-500">{{ t('owner.bookingsTime') }}</span>
          <span class="font-bold text-brand-navy" dir="ltr">
            <bdi class="tabular-nums">{{ formatTimeLabel(selected.startTime) }}</bdi>
            <span aria-hidden="true"> – </span>
            <bdi class="tabular-nums">{{ formatTimeLabel(selected.endTime) }}</bdi>
          </span>
        </div>
        <div class="canva-detail-row">
          <span class="text-brand-gray-500">{{ t('owner.paymentStatusLabel') }}</span>
          <span class="font-bold text-brand-navy">{{ paymentStatusLabel(selected.paymentStatus) }}</span>
        </div>
        <div
          class="canva-detail-row"
          :class="{ 'border-b-0': !selected.equipment.length && !selected.comments }"
        >
          <span class="text-brand-gray-500">{{ t('owner.financeTable.income') }}</span>
          <span class="font-bold tabular-nums text-brand-primary">{{ formatCurrency(selected.amount) }}</span>
        </div>
        <BookingEquipmentDetail
          v-if="selected.equipment.length"
          :items="selected.equipment"
          :last="!selected.comments"
        />
        <div v-if="selected.comments" class="canva-detail-row border-b-0">
          <span class="text-brand-gray-500">{{ t('owner.noteLabel') }}</span>
          <span class="max-w-[60%] whitespace-pre-line text-start font-bold text-brand-navy">{{ selected.comments }}</span>
        </div>

        <NuxtLink
          :to="calendarLink(selected)"
          class="canva-gate-btn-primary mt-4 block w-full text-center"
          style="border-radius: var(--sz-canva-radius);"
          @click="closeDetail"
        >
          {{ t('owner.bookingsOpenCalendar') }}
        </NuxtLink>
      </div>
    </AppModal>
  </div>
</template>
