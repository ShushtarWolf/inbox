<script setup lang="ts">
import { PERSIAN_MONTHS, isoToJalaali } from '#shared/jalali.ts'
import { normalizeDiscountCode } from '#shared/discountCode.ts'
import { applyPercentDiscountCourtOnly } from '#shared/courtOnlyDiscount.ts'
import { computeBookingPrice, computeListedSlotPrice } from '#shared/courtPricing.ts'
import { uniqueOrdered } from '#shared/courtSlotSelection.ts'
import { bookingTrackingCode } from '#shared/bookingTrackingCode.ts'
import {
  isSellEquipmentCategory,
  minAvailableEquipmentAcrossTimes,
  normalizeSlotTime,
} from '#shared/equipmentAvailability.ts'
import {
  defaultAthleteSeasonFinishDate,
  MAX_ATHLETE_SEASON_OCCURRENCES,
} from '#shared/athleteSeason.ts'

export type ConfirmSlot = {
  id: string
  /** ISO date — required for multi-day baskets; falls back to props.date. */
  date?: string
  startTime: string
  endTime?: string
  price?: number
  /** Live Court.price — preferred over slot.price for the confirm total. */
  courtPrice?: number
  courtId?: string
  courtLabel?: string
  /** Court pricingJson — used so owner last-second discount matches IPG. */
  pricingJson?: string | null
}

export type ConfirmEquipment = {
  id: string
  nameFa: string
  nameEn: string
  price: number
  quantity?: number
  category?: 'RENTAL' | 'SELL' | 'SERVICE' | 'CLUB'
}

const props = defineProps<{
  open: boolean
  clubId?: string
  clubName: string
  locationLine?: string
  sportLabel?: string
  ratingDisplay?: string
  date: string
  courtId?: string
  courtLabel?: string
  slots: ConfirmSlot[]
  /** MEN/WOMEN policy reminders for courts in this basket (Persian i18n from parent). */
  audienceNotices?: string[]
  bookableEquipment?: ConfirmEquipment[]
  /** Club opted in — show cash-at-club choice for paid checkouts. */
  allowCashAtClub?: boolean
}>()

const emit = defineEmits<{
  close: []
  success: []
  slotConflict: []
}>()

const { t } = useI18n()
const localePath = useLocalePath()
const { formatCurrency, formatNumber, formatWeekday, formatTimeLabel } = useFormatters()
const { localizedField } = useLocalizedField()
const { fetchErrorMessage } = useFetchError()
const { user } = useAuth()
const { athleteSeasonEnabled } = usePilotFlags()
const {
  confirming,
  paying,
  feedback,
  feedbackTone,
  done,
  onlineEnabled,
  walletBalance,
  createdBookingId,
  createdTrackingCode,
  lastPaymentStatus,
  resetBookingState,
  gateGuestAuth,
  createCourtBookings,
  createSeasonBookings,
  payBooking,
  payBookingWithWallet,
  canUseWalletForAmount,
  walletCoversAmount,
} = useCourtBooking()

const paymentChoice = ref<'online' | 'cash_at_club'>('online')

const equipmentQuantities = ref<Record<string, number>>({})
const equipmentAvailability = ref<Record<string, number>>({})
const availabilityLoading = ref(false)
const discountInput = ref('')
const discountApplying = ref(false)
const discountError = ref('')
const appliedDiscount = ref<{
  code: string
  percent: number
  discountAmount: number
  kind?: 'code' | 'membership' | 'gift'
  label?: string
} | null>(null)
const membershipAuto = ref(false)

const weeklyRepeat = ref(false)
const seasonStartDate = ref('')
const seasonFinishDate = ref('')
const seasonPreviewing = ref(false)
const seasonPreviewError = ref('')
const seasonPreview = ref<{
  willCreateCount: number
  skippedCount: number
  totalAmount: number
} | null>(null)
let seasonPreviewTimer: ReturnType<typeof setTimeout> | null = null

const singleSlotCourtId = computed(() =>
  props.slots[0]?.courtId || props.courtId || '',
)

const canOfferWeekly = computed(() =>
  athleteSeasonEnabled.value
  && props.slots.length === 1
  && Boolean(props.clubId)
  && Boolean(singleSlotCourtId.value)
  && Boolean(props.date)
  && Boolean(props.slots[0]?.startTime),
)

const seasonActive = computed(() => canOfferWeekly.value && weeklyRepeat.value)

function equipmentCatalogStock(item: ConfirmEquipment) {
  return Math.max(0, Number(item.quantity ?? 1))
}

function equipmentStock(item: ConfirmEquipment) {
  const live = equipmentAvailability.value[item.id]
  if (live != null) return Math.max(0, live)
  return equipmentCatalogStock(item)
}

async function refreshEquipmentAvailability() {
  if (!props.open || !props.clubId || !props.date || !props.slots.length || multiDay.value || seasonActive.value) {
    equipmentAvailability.value = {}
    return
  }
  const equipmentIds = (props.bookableEquipment || []).map((item) => item.id)
  if (!equipmentIds.length) {
    equipmentAvailability.value = {}
    return
  }
  const startTimes = uniqueOrdered(
    props.slots.map((slot) => normalizeSlotTime(slot.startTime)).filter(Boolean),
  )
  availabilityLoading.value = true
  try {
    const result = await $fetch<{ available: Record<string, number> }>('/api/equipment/availability', {
      method: 'POST',
      body: {
        clubId: props.clubId,
        date: props.date,
        startTimes,
        equipmentIds,
      },
    })
    equipmentAvailability.value = result.available || {}
  }
  catch {
    equipmentAvailability.value = {}
  }
  finally {
    availabilityLoading.value = false
  }
}

function resetSeasonState() {
  weeklyRepeat.value = false
  seasonStartDate.value = props.date || ''
  seasonFinishDate.value = props.date
    ? defaultAthleteSeasonFinishDate(props.date)
    : ''
  seasonPreview.value = null
  seasonPreviewError.value = ''
  seasonPreviewing.value = false
  if (seasonPreviewTimer) {
    clearTimeout(seasonPreviewTimer)
    seasonPreviewTimer = null
  }
}

async function refreshSeasonPreview() {
  if (!seasonActive.value || !props.clubId || !props.date || !seasonFinishDate.value) {
    seasonPreview.value = null
    seasonPreviewError.value = ''
    return
  }
  // Keep start pinned to the selected slot day (calendar may nudge start).
  if (seasonStartDate.value !== props.date) seasonStartDate.value = props.date
  const slot = props.slots[0]
  if (!slot?.startTime || !singleSlotCourtId.value) return

  seasonPreviewing.value = true
  seasonPreviewError.value = ''
  try {
    const result = await $fetch<{
      willCreateCount: number
      skippedCount: number
      totalAmount: number
    }>('/api/bookings/season-preview', {
      method: 'POST',
      body: {
        clubId: props.clubId,
        courtId: singleSlotCourtId.value,
        startDate: props.date,
        finishDate: seasonFinishDate.value,
        startTime: slot.startTime,
        endTime: slot.endTime,
      },
    })
    seasonPreview.value = {
      willCreateCount: result.willCreateCount,
      skippedCount: result.skippedCount,
      totalAmount: result.totalAmount,
    }
    if (result.willCreateCount < 1) {
      seasonPreviewError.value = t('booking.seasonNoFreeSlots')
    }
  }
  catch (error: unknown) {
    seasonPreview.value = null
    seasonPreviewError.value = fetchErrorMessage(error, t('booking.seasonPreviewFailed'))
  }
  finally {
    seasonPreviewing.value = false
  }
}

function scheduleSeasonPreview() {
  if (seasonPreviewTimer) clearTimeout(seasonPreviewTimer)
  seasonPreviewTimer = setTimeout(() => {
    void refreshSeasonPreview()
  }, 280)
}

function equipmentQty(id: string) {
  return Math.max(0, equipmentQuantities.value[id] || 0)
}

function bumpEquipment(id: string, delta: number) {
  const item = visibleEquipment.value.find((row) => row.id === id)
  if (!item) return
  const max = equipmentStock(item)
  if (max < 1) return
  const next = Math.min(max, Math.max(0, equipmentQty(id) + delta))
  if (next <= 0) {
    const quantities = { ...equipmentQuantities.value }
    delete quantities[id]
    equipmentQuantities.value = quantities
    return
  }
  equipmentQuantities.value = { ...equipmentQuantities.value, [id]: next }
}

const selectedEquipmentIds = computed(() =>
  Object.entries(equipmentQuantities.value)
    .filter(([, qty]) => qty > 0)
    .map(([id]) => id),
)

function formatDateHeading(iso: string) {
  if (!iso) return ''
  const j = isoToJalaali(iso)
  const weekday = formatWeekday(iso, 'long')
  return `${weekday} ${formatNumber(j.jd)} ${PERSIAN_MONTHS[j.jm - 1]}`
}

function slotDate(slot: ConfirmSlot) {
  return slot.date || props.date
}

const slotDateGroups = computed(() => {
  const groups: Array<{
    date: string
    heading: string
    rows: Array<{ id: string; label: string; startTime: string }>
  }> = []
  const byDate = new Map<string, ConfirmSlot[]>()
  for (const slot of props.slots) {
    const date = slotDate(slot)
    const list = byDate.get(date) || []
    list.push(slot)
    byDate.set(date, list)
  }
  for (const date of [...byDate.keys()].sort()) {
    // One row per slot: court label | time (full-width, like equipment rows).
    const rows = (byDate.get(date) || []).map((slot) => ({
      id: slot.id,
      label: slot.courtLabel || props.courtLabel || '',
      startTime: slot.startTime || '',
    }))
    rows.sort((a, b) => {
      const byTime = a.startTime.localeCompare(b.startTime)
      if (byTime) return byTime
      return a.label.localeCompare(b.label, 'fa')
    })
    groups.push({
      date,
      heading: formatDateHeading(date),
      rows,
    })
  }
  return groups
})

const multiDay = computed(() => slotDateGroups.value.length > 1)

/** ponytail: equipment availability API is single-date — hide steppers on multi-day baskets. */
const visibleEquipment = computed(() => {
  if (multiDay.value || seasonActive.value) return []
  return (props.bookableEquipment || []).filter((item) => equipmentStock(item) > 0)
})

const showMultiDayEquipmentHint = computed(() =>
  multiDay.value && Boolean(props.bookableEquipment?.length),
)

const costLines = computed(() => {
  if (seasonActive.value && seasonPreview.value) {
    return [{
      label: t('booking.seasonCostLine', {
        count: formatNumber(seasonPreview.value.willCreateCount),
      }),
      amount: seasonPreview.value.totalAmount,
    }]
  }
  const lines: Array<{ label: string; amount: number }> = []
  for (const slot of props.slots) {
    const time = formatTimeLabel(slot.startTime || '')
    const date = slotDate(slot)
    const listed = slot.courtPrice != null && slot.startTime
      ? computeListedSlotPrice(Number(slot.courtPrice), slot.startTime, slot.pricingJson)
      : Number(slot.price || 0)
    const amount = date && slot.startTime
      ? computeBookingPrice(listed, slot.pricingJson, date, slot.startTime)
      : listed
    const heading = formatDateHeading(date)
    if (multiDay.value && slot.courtLabel) {
      lines.push({
        label: t('booking.confirmLineSlotCourtDate', { date: heading, court: slot.courtLabel, time }),
        amount,
      })
    } else if (slot.courtLabel && props.slots.length === 1) {
      lines.push({
        label: t('booking.costCourtLine'),
        amount,
      })
    } else if (slot.courtLabel) {
      lines.push({
        label: t('booking.confirmLineSlotCourt', { court: slot.courtLabel, time }),
        amount,
      })
    } else {
      lines.push({
        label: t('booking.confirmLineSlot', { date: heading, time }),
        amount,
      })
    }
  }
  const bookedSessionCount = Math.max(1, props.slots.length)
  for (const item of visibleEquipment.value) {
    const qty = equipmentQty(item.id)
    if (qty < 1) continue
    const name = localizedField(item, 'nameFa', 'nameEn')
    const sessions = isSellEquipmentCategory(item.category) ? 1 : bookedSessionCount
    lines.push({
      label: t('booking.confirmLineEquipment', { name, qty: formatNumber(qty) }),
      amount: Number(item.price || 0) * qty * sessions,
    })
  }
  return lines
})

const subtotalAmount = computed(() => costLines.value.reduce((sum, line) => sum + line.amount, 0))

const courtSubtotalAmount = computed(() => {
  if (seasonActive.value && seasonPreview.value) {
    return seasonPreview.value.totalAmount
  }
  let sum = 0
  for (const slot of props.slots) {
    const date = slotDate(slot)
    const listed = slot.courtPrice != null && slot.startTime
      ? computeListedSlotPrice(Number(slot.courtPrice), slot.startTime, slot.pricingJson)
      : Number(slot.price || 0)
    sum += date && slot.startTime
      ? computeBookingPrice(listed, slot.pricingJson, date, slot.startTime)
      : listed
  }
  return sum
})

const nonCourtSubtotalAmount = computed(() =>
  Math.max(0, subtotalAmount.value - courtSubtotalAmount.value),
)

function courtOnlyDiscountPreview(percent: number) {
  return applyPercentDiscountCourtOnly(
    {
      courtSubtotal: courtSubtotalAmount.value,
      nonCourtSubtotal: nonCourtSubtotalAmount.value,
    },
    percent,
  )
}

const discountAmount = computed(() => {
  if (!appliedDiscount.value) return 0
  if (appliedDiscount.value.kind === 'gift') return appliedDiscount.value.discountAmount
  return courtOnlyDiscountPreview(appliedDiscount.value.percent).discountAmount
})

const totalAmount = computed(() => {
  if (!appliedDiscount.value) return subtotalAmount.value
  if (appliedDiscount.value.kind === 'gift') {
    return Math.max(0, subtotalAmount.value - appliedDiscount.value.discountAmount)
  }
  return courtOnlyDiscountPreview(appliedDiscount.value.percent).total
})

const seasonSubmitBlocked = computed(() =>
  seasonActive.value
  && (
    seasonPreviewing.value
    || Boolean(seasonPreviewError.value)
    || !seasonPreview.value
    || seasonPreview.value.willCreateCount < 1
  ),
)

const showCashAtClubChoice = computed(() =>
  Boolean(props.allowCashAtClub)
  && totalAmount.value > 0
  && onlineEnabled.value
  && !seasonActive.value,
)

/** One-time gift codes are online single checkout only (discount/membership still allowed). */
const showGiftCodeInput = computed(() =>
  !seasonActive.value && paymentChoice.value !== 'cash_at_club',
)

const showWalletCta = computed(() =>
  paymentChoice.value !== 'cash_at_club'
  && Boolean(user.value)
  && canUseWalletForAmount(totalAmount.value, lastPaymentStatus.value || 'PENDING_ONLINE')
  && (!seasonActive.value || walletCoversAmount(totalAmount.value)),
)
const walletCtaLabel = computed(() => {
  if (payBusy.value) return t('common.loading')
  if (walletCoversAmount(totalAmount.value)) return t('booking.payFromWallet')
  const walletPart = Math.min(Math.max(0, walletBalance.value), totalAmount.value)
  return t('booking.payFromWalletAndGateway', {
    wallet: formatCurrency(walletPart),
    remainder: formatCurrency(totalAmount.value - walletPart),
  })
})

const slotCourtIds = computed(() =>
  uniqueOrdered(props.slots.map((s) => s.courtId).filter((id): id is string => Boolean(id))),
)
watch(done, (isDone) => {
  if (isDone) emit('success')
})

async function loadMembershipDiscount() {
  membershipAuto.value = false
  if (!props.clubId || !user.value) return
  try {
    const result = await $fetch<{
      membership: {
        code: string
        percent: number
        labelFa: string
      } | null
    }>('/api/discounts/eligibility', {
      query: { clubId: props.clubId },
    })
    if (!result.membership) return
    const next = courtOnlyDiscountPreview(result.membership.percent)
    appliedDiscount.value = {
      code: result.membership.code,
      percent: result.membership.percent,
      discountAmount: next.discountAmount,
      kind: 'membership',
      label: result.membership.labelFa,
    }
    membershipAuto.value = true
  }
  catch {
    // optional — booking still works without auto discount
  }
}

watch(() => props.open, (isOpen) => {
  if (isOpen && !done.value) {
    paymentChoice.value = 'online'
    resetBookingState()
    equipmentQuantities.value = {}
    equipmentAvailability.value = {}
    discountInput.value = ''
    discountError.value = ''
    appliedDiscount.value = null
    membershipAuto.value = false
    resetSeasonState()
    refreshEquipmentAvailability()
    loadMembershipDiscount()
  }
})

watch(
  () => [props.slots.map((slot) => slot.id).join(','), props.date, props.bookableEquipment?.map((item) => item.id).join(',')],
  () => {
    if (!props.open) return
    if (!canOfferWeekly.value) resetSeasonState()
    else if (!seasonFinishDate.value && props.date) {
      seasonFinishDate.value = defaultAthleteSeasonFinishDate(props.date)
    }
    refreshEquipmentAvailability()
    if (seasonActive.value) scheduleSeasonPreview()
  },
)

watch(multiDay, (isMulti) => {
  if (!isMulti) return
  equipmentQuantities.value = {}
  equipmentAvailability.value = {}
  resetSeasonState()
})

function clearGiftDiscountIfBlocked() {
  if (showGiftCodeInput.value) return
  if (appliedDiscount.value?.kind === 'gift') {
    appliedDiscount.value = null
    discountInput.value = ''
    discountError.value = ''
  }
}

watch(paymentChoice, clearGiftDiscountIfBlocked)
watch(seasonActive, clearGiftDiscountIfBlocked)

watch(weeklyRepeat, (on) => {
  if (!on) {
    seasonPreview.value = null
    seasonPreviewError.value = ''
    refreshEquipmentAvailability()
    return
  }
  equipmentQuantities.value = {}
  if (!seasonFinishDate.value && props.date) {
    seasonFinishDate.value = defaultAthleteSeasonFinishDate(props.date)
  }
  scheduleSeasonPreview()
})

watch(seasonStartDate, (next) => {
  if (!seasonActive.value) return
  if (next !== props.date) seasonStartDate.value = props.date
})

watch(seasonFinishDate, () => {
  if (!seasonActive.value) return
  scheduleSeasonPreview()
})

watch(equipmentAvailability, (available) => {
  const next = { ...equipmentQuantities.value }
  let changed = false
  for (const [id, qty] of Object.entries(next)) {
    const max = available[id]
    if (max == null) continue
    if (max < 1) {
      delete next[id]
      changed = true
    }
    else if (qty > max) {
      next[id] = max
      changed = true
    }
  }
  if (changed) equipmentQuantities.value = next
})

watch([equipmentQuantities, () => props.slots], () => {
  // Recompute applied discount amount when line items change; keep code if still applied.
  if (!appliedDiscount.value) return
  const next = courtOnlyDiscountPreview(appliedDiscount.value.percent)
  appliedDiscount.value = {
    ...appliedDiscount.value,
    discountAmount: next.discountAmount,
  }
})

const payBusy = computed(() => confirming.value || paying.value)
const visibleTrackingCode = computed(() =>
  createdTrackingCode.value || (createdBookingId.value ? bookingTrackingCode(createdBookingId.value) : ''),
)

const needsGatewayPay = computed(() =>
  totalAmount.value > 0
  && onlineEnabled.value
  && lastPaymentStatus.value !== 'PAID'
  && lastPaymentStatus.value !== 'PAY_AT_CLUB',
)

const successTitle = computed(() => {
  if (lastPaymentStatus.value === 'PAY_AT_CLUB' && totalAmount.value > 0) {
    return t('booking.successPayAtClubTitle')
  }
  return t('booking.successPaidTitle')
})

const payCtaLabel = computed(() => {
  if (paying.value) {
    return needsGatewayPay.value ? t('booking.redirectingToGateway') : t('common.loading')
  }
  if (confirming.value) return t('common.loading')
  if (!user.value) return t('booking.loginToContinue')
  if (feedbackTone.value === 'error' && createdBookingId.value) {
    return needsGatewayPay.value ? t('booking.payRetry') : t('booking.confirmFreeCheckout')
  }
  if (totalAmount.value === 0) return t('booking.confirmFreeCheckout')
  if (paymentChoice.value === 'cash_at_club') return t('booking.payCashAtClubAthlete')
  return t('booking.payOnline')
})

function close() {
  if (confirming.value || paying.value) return
  emit('close')
}

function clearDiscount() {
  if (appliedDiscount.value?.kind === 'membership') return
  appliedDiscount.value = null
  discountError.value = ''
  membershipAuto.value = false
}

async function applyDiscount() {
  if (discountApplying.value || confirming.value || paying.value) return
  const code = normalizeDiscountCode(discountInput.value)
  if (!code) {
    discountError.value = t('booking.discountRequired')
    appliedDiscount.value = null
    return
  }
  if (!props.clubId) {
    discountError.value = t('booking.discountApplyFailed')
    return
  }
  discountApplying.value = true
  discountError.value = ''
  try {
    if (showGiftCodeInput.value) {
      try {
        const gift = await $fetch<{
          code: string
          giftAmount: number
          campaignNameFa: string
        }>('/api/gift-vouchers/validate', {
          method: 'POST',
          body: {
            code,
            courtSubtotal: courtSubtotalAmount.value,
            nonCourtSubtotal: nonCourtSubtotalAmount.value,
          },
        })
        appliedDiscount.value = {
          code: gift.code,
          percent: 0,
          discountAmount: gift.giftAmount,
          kind: 'gift',
          label: gift.campaignNameFa,
        }
        membershipAuto.value = false
        discountInput.value = gift.code
        return
      }
      catch (giftError: unknown) {
        const giftMsg = (giftError as { data?: { statusMessage?: string } })?.data?.statusMessage || ''
        if (giftMsg && giftMsg !== 'GIFT_VOUCHER_INVALID' && giftMsg.startsWith('GIFT_VOUCHER')) {
          throw giftError
        }
      }
    }

    const result = await $fetch<{
      code: string
      percent: number
      discountAmount: number
    }>('/api/discounts/validate', {
      method: 'POST',
      body: {
        code,
        clubId: props.clubId,
        courtSubtotal: courtSubtotalAmount.value,
        nonCourtSubtotal: nonCourtSubtotalAmount.value,
      },
    })
    appliedDiscount.value = {
      code: result.code,
      percent: result.percent,
      discountAmount: result.discountAmount,
      kind: 'code',
    }
    membershipAuto.value = false
    discountInput.value = result.code
  }
  catch (error: unknown) {
    if (!membershipAuto.value) appliedDiscount.value = null
    discountError.value = fetchErrorMessage(error, t('booking.discountInvalid'))
  }
  finally {
    discountApplying.value = false
  }
}

async function submit(preferWallet = false) {
  if (!props.slots.length || confirming.value || paying.value) return
  if (seasonSubmitBlocked.value) return

  // Guest: close confirm sheet first so AuthFlow is not buried under z-50 twin modal.
  if (!user.value) {
    const slotIds = props.slots.map((s) => s.id)
    emit('close')
    await nextTick()
    gateGuestAuth({
      date: props.date,
      courtId: props.courtId,
      courtIds: slotCourtIds.value.length ? slotCourtIds.value : undefined,
      slotIds,
    })
    return
  }

  // Booking already created (checkout failed or SEP handshake stalled) — re-checkout only.
  if (createdBookingId.value) {
    if (preferWallet) await payBookingWithWallet(createdBookingId.value)
    else await payBooking(createdBookingId.value)
    return
  }

  if (seasonActive.value) {
    const slot = props.slots[0]!
    const result = await createSeasonBookings({
      clubId: props.clubId!,
      courtId: singleSlotCourtId.value,
      clubName: props.clubName,
      startDate: props.date,
      finishDate: seasonFinishDate.value,
      startTime: slot.startTime,
      endTime: slot.endTime,
      slotIds: [slot.id],
      // Membership is resolved server-side from the athlete session — do not send MEMBER:…
      discountCode: appliedDiscount.value?.kind === 'membership' || appliedDiscount.value?.kind === 'gift'
        ? undefined
        : appliedDiscount.value?.code,
      preferWallet,
    })
    if (result && 'conflict' in result) {
      emit('slotConflict')
      scheduleSeasonPreview()
      return
    }
    if (!result) return
    if (onlineEnabled.value && lastPaymentStatus.value !== 'PAID') return
    return
  }

  const equipmentIds = selectedEquipmentIds.value
  const quantitiesPayload = equipmentIds.length
    ? Object.fromEntries(
      equipmentIds.map((id) => [id, equipmentQty(id)]),
    )
    : undefined
  const result = await createCourtBookings({
    slotIds: props.slots.map((s) => s.id),
    clubName: props.clubName,
    equipmentIds,
    equipmentQuantities: quantitiesPayload,
    giftVoucherCode: appliedDiscount.value?.kind === 'gift'
      ? appliedDiscount.value.code
      : undefined,
    discountCode: appliedDiscount.value?.kind === 'membership' || appliedDiscount.value?.kind === 'gift'
      ? undefined
      : appliedDiscount.value?.code,
    date: props.date,
    courtId: props.courtId,
    courtIds: slotCourtIds.value.length ? slotCourtIds.value : undefined,
    preferWallet,
    payAtClub: paymentChoice.value === 'cash_at_club',
  })
  if (result && 'conflict' in result) {
    emit('slotConflict')
    return
  }
  if (!result) return
  // Still on-page after online checkout means stall/error — keep slots so Pay can retry.
  if (onlineEnabled.value && lastPaymentStatus.value !== 'PAID' && lastPaymentStatus.value !== 'PAY_AT_CLUB') {
    return
  }
}
</script>

<template>
  <AppModal
    :open="open"
    sheet
    popup-redesign
    redesign-tall
    :title="done ? successTitle : t('booking.confirmFinalTitle')"
    :subtitle="clubName"
    max-width-class="max-w-[440px]"
    @close="close"
  >
    <div class="canva-confirm-book flex min-h-0 flex-1 flex-col overflow-hidden">

      <div class="canva-auth-body min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-[22px] pb-4 pt-1">
        <template v-if="done">
          <div class="canva-confirm-success">
            <AppIcon name="check_circle" size="xl" class="mx-auto text-emerald-600" />
            <h2 class="canva-confirm-success-title">{{ successTitle }}</h2>
            <p class="canva-confirm-success-body" :class="{ 'text-red-600': feedbackTone === 'error' }" :role="feedbackTone === 'error' ? 'alert' : undefined">
              {{ feedback || t('booking.successPaidBody', { club: clubName }) }}
            </p>
            <div v-if="createdBookingId && visibleTrackingCode" class="canva-confirm-success-code">
              <p class="text-xs font-medium text-brand-gray-600">{{ t('booking.trackingCodeLabel') }}</p>
              <b dir="ltr" class="mt-1 block text-xl font-black tabular-nums tracking-wide text-brand-navy">
                {{ t('booking.trackingCodePrefix') }}-{{ visibleTrackingCode }}
              </b>
              <small>{{ t('booking.trackingCodeHint') }}</small>
            </div>
          </div>
        </template>

        <template v-else>
          <p
            v-for="(notice, index) in (audienceNotices || [])"
            :key="index"
            class="canva-club-audience-warn text-start"
            role="note"
          >
            {{ notice }}
          </p>

          <div class="text-start">
            <div
              v-for="group in slotDateGroups"
              :key="group.date"
            >
              <div
                v-for="row in group.rows"
                :key="row.id"
                class="popup-redesign-slotrow canva-confirm-book-slot-row"
              >
                <span>
                  <b>{{ group.heading }}</b>
                  <template v-if="row.label"> · {{ row.label }}</template>
                </span>
                <b class="canva-confirm-book-time tabular-nums">
                  <bdi dir="ltr">{{ formatTimeLabel(row.startTime) }}</bdi>
                </b>
              </div>
            </div>
          </div>

          <div v-if="showMultiDayEquipmentHint" class="text-start text-xs font-medium text-brand-gray-600">
            {{ t('booking.equipmentMultiDayHint') }}
          </div>

          <div v-if="canOfferWeekly" class="space-y-2 text-start">
            <label class="popup-redesign-switch">
              <span>{{ t('booking.seasonWeeklyToggle') }}</span>
              <input
                v-model="weeklyRepeat"
                type="checkbox"
                class="popup-redesign-switch-input"
                :disabled="payBusy"
              >
            </label>
            <template v-if="weeklyRepeat">
              <AppFormField :label="t('booking.seasonFinishLabel')" required>
                <AppDateRangeInput
                  v-model:start="seasonStartDate"
                  v-model:end="seasonFinishDate"
                  hide-label
                  :min-date="date"
                  :invalid="Boolean(seasonFinishDate && seasonFinishDate < date)"
                  :invalid-message="t('booking.seasonDateRangeInvalid')"
                />
              </AppFormField>
              <p class="text-[11px] text-brand-gray-500">
                {{ t('booking.seasonMaxHint', { max: formatNumber(MAX_ATHLETE_SEASON_OCCURRENCES) }) }}
              </p>
              <p v-if="seasonPreviewing" class="text-xs text-brand-gray-600">{{ t('common.loading') }}</p>
              <p
                v-else-if="seasonPreview"
                class="text-xs font-medium text-brand-navy"
              >
                {{ t('booking.seasonPreviewSummary', {
                  free: formatNumber(seasonPreview.willCreateCount),
                  skipped: formatNumber(seasonPreview.skippedCount),
                }) }}
              </p>
              <p v-if="seasonPreviewError" class="text-xs font-medium text-brand-primary">{{ seasonPreviewError }}</p>
            </template>
          </div>

          <div v-if="visibleEquipment.length" class="space-y-2">
            <p v-if="visibleEquipment.some((item) => item.category === 'RENTAL')" class="text-start text-xs font-bold text-brand-gray-600">
              {{ t('booking.equipmentRental') }}
            </p>
            <div
              v-for="item in visibleEquipment.filter((row) => row.category === 'RENTAL')"
              :key="item.id"
              class="canva-confirm-book-equip"
            >
              <div class="flex items-center justify-between gap-3 text-start">
                <span class="min-w-0 text-sm font-bold text-brand-navy">{{ localizedField(item, 'nameFa', 'nameEn') }}</span>
                <div class="flex shrink-0 items-center gap-2">
                  <div class="canva-qty-step" role="group" :aria-label="localizedField(item, 'nameFa', 'nameEn')">
                    <button
                      type="button"
                      class="canva-qty-step-btn"
                      :disabled="equipmentQty(item.id) <= 0 || payBusy"
                      aria-label="−"
                      @click="bumpEquipment(item.id, -1)"
                    >−</button>
                    <span class="min-w-[1.25rem] text-center tabular-nums">{{ formatNumber(equipmentQty(item.id)) }}</span>
                    <button
                      type="button"
                      class="canva-qty-step-btn"
                      :disabled="equipmentQty(item.id) >= equipmentStock(item) || payBusy || availabilityLoading"
                      aria-label="+"
                      @click="bumpEquipment(item.id, 1)"
                    >+</button>
                  </div>
                  <span class="font-bold tabular-nums text-brand-navy" dir="ltr">
                    {{ formatCurrency(item.price) }}
                  </span>
                </div>
              </div>
            </div>

            <p v-if="visibleEquipment.some((item) => item.category === 'SELL')" class="text-start text-xs font-bold text-brand-gray-600">
              {{ t('booking.equipmentSell') }}
            </p>
            <div
              v-for="item in visibleEquipment.filter((row) => row.category === 'SELL')"
              :key="item.id"
              class="canva-confirm-book-equip"
            >
              <div class="flex items-center justify-between gap-3 text-start">
                <span class="min-w-0 text-sm font-bold text-brand-navy">{{ localizedField(item, 'nameFa', 'nameEn') }}</span>
                <div class="flex shrink-0 items-center gap-2">
                  <div class="canva-qty-step" role="group" :aria-label="localizedField(item, 'nameFa', 'nameEn')">
                    <button
                      type="button"
                      class="canva-qty-step-btn"
                      :disabled="equipmentQty(item.id) <= 0 || payBusy"
                      aria-label="−"
                      @click="bumpEquipment(item.id, -1)"
                    >−</button>
                    <span class="min-w-[1.25rem] text-center tabular-nums">{{ formatNumber(equipmentQty(item.id)) }}</span>
                    <button
                      type="button"
                      class="canva-qty-step-btn"
                      :disabled="equipmentQty(item.id) >= equipmentStock(item) || payBusy || availabilityLoading"
                      aria-label="+"
                      @click="bumpEquipment(item.id, 1)"
                    >+</button>
                  </div>
                  <span class="font-bold tabular-nums text-brand-navy" dir="ltr">
                    {{ formatCurrency(item.price) }}
                  </span>
                </div>
              </div>
            </div>

            <p v-if="visibleEquipment.some((item) => item.category === 'SERVICE')" class="text-start text-xs font-bold text-brand-gray-600">
              {{ t('booking.equipmentService') }}
            </p>
            <div
              v-for="item in visibleEquipment.filter((row) => row.category === 'SERVICE')"
              :key="item.id"
              class="canva-confirm-book-equip"
            >
              <div class="flex items-center justify-between gap-3 text-start">
                <span class="min-w-0 text-sm font-bold text-brand-navy">{{ localizedField(item, 'nameFa', 'nameEn') }}</span>
                <div class="flex shrink-0 items-center gap-2">
                  <div class="canva-qty-step" role="group" :aria-label="localizedField(item, 'nameFa', 'nameEn')">
                    <button
                      type="button"
                      class="canva-qty-step-btn"
                      :disabled="equipmentQty(item.id) <= 0 || payBusy"
                      aria-label="−"
                      @click="bumpEquipment(item.id, -1)"
                    >−</button>
                    <span class="min-w-[1.25rem] text-center tabular-nums">{{ formatNumber(equipmentQty(item.id)) }}</span>
                    <button
                      type="button"
                      class="canva-qty-step-btn"
                      :disabled="equipmentQty(item.id) >= equipmentStock(item) || payBusy || availabilityLoading"
                      aria-label="+"
                      @click="bumpEquipment(item.id, 1)"
                    >+</button>
                  </div>
                  <span class="font-bold tabular-nums text-brand-navy" dir="ltr">
                    {{ formatCurrency(item.price) }}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div class="canva-confirm-book-costs text-start">
            <div
              v-for="(line, idx) in costLines"
              :key="idx"
              class="canva-confirm-book-cost-row"
            >
              <span class="canva-confirm-book-cost-label">{{ line.label }}</span>
              <span class="canva-confirm-book-cost-amount" dir="ltr">{{ formatCurrency(line.amount) }}</span>
            </div>

            <div class="canva-confirm-book-discount">
              <label class="sr-only" for="confirm-discount">{{ t('booking.discountCode') }}</label>
              <div class="canva-confirm-book-discount-row">
                <input
                  id="confirm-discount"
                  v-model="discountInput"
                  type="text"
                  class="canva-confirm-book-discount-input"
                  :placeholder="t('booking.discountPlaceholder')"
                  :disabled="discountApplying || payBusy"
                  autocomplete="off"
                  @keydown.enter.prevent="applyDiscount"
                >
                <button
                  v-if="appliedDiscount && appliedDiscount.kind !== 'membership'"
                  type="button"
                  class="canva-confirm-book-discount-btn"
                  :disabled="discountApplying || payBusy"
                  @click="clearDiscount"
                >
                  {{ t('booking.discountClear') }}
                </button>
                <button
                  v-else
                  type="button"
                  class="canva-confirm-book-discount-btn"
                  :disabled="discountApplying || payBusy || !discountInput.trim()"
                  @click="applyDiscount"
                >
                  {{ discountApplying ? t('common.loading') : t('booking.discountApply') }}
                </button>
              </div>
              <p v-if="discountError" class="canva-confirm-book-discount-note text-brand-primary">{{ discountError }}</p>
              <p v-else-if="appliedDiscount?.kind === 'membership'" class="canva-confirm-book-discount-note text-brand-navy">
                {{ t('booking.discountMembershipApplied', {
                  label: appliedDiscount.label || appliedDiscount.code,
                  percent: formatNumber(appliedDiscount.percent),
                }) }}
              </p>
              <p v-else-if="appliedDiscount?.kind === 'gift'" class="canva-confirm-book-discount-note text-brand-navy">
                {{ t('booking.giftVoucherApplied', {
                  code: appliedDiscount.code,
                  amount: formatCurrency(appliedDiscount.discountAmount),
                }) }}
              </p>
              <p v-else-if="appliedDiscount" class="canva-confirm-book-discount-note text-brand-navy">
                {{ t('booking.discountApplied', {
                  code: appliedDiscount.code,
                  percent: formatNumber(appliedDiscount.percent),
                }) }}
              </p>
            </div>

            <div
              v-if="appliedDiscount && discountAmount > 0"
              class="canva-confirm-book-cost-row"
            >
              <span class="canva-confirm-book-cost-label">{{
                appliedDiscount.kind === 'gift'
                  ? t('booking.confirmLineGiftVoucher', { code: appliedDiscount.code })
                  : appliedDiscount.kind === 'membership'
                    ? t('booking.confirmLineDiscountMembership', {
                      label: appliedDiscount.label || appliedDiscount.code,
                      percent: formatNumber(appliedDiscount.percent),
                    })
                    : t('booking.confirmLineDiscount', {
                      code: appliedDiscount.code,
                      percent: formatNumber(appliedDiscount.percent),
                    })
              }}</span>
              <span class="canva-confirm-book-cost-amount text-brand-primary" dir="ltr">−{{ formatCurrency(discountAmount) }}</span>
            </div>

            <div class="flex items-center justify-between gap-3 border-t border-brand-gray-200 pt-2 text-sm font-bold text-brand-navy">
              <span>{{ t('booking.costTotalShort') }}</span>
              <span class="tabular-nums" dir="ltr">{{ formatCurrency(totalAmount) }}</span>
            </div>
          </div>

          <p v-if="feedback && feedbackTone === 'error'" class="canva-flash-error text-start text-xs">{{ feedback }}</p>

          <p class="text-center text-[11px] text-brand-gray-600">
            {{ t('booking.acceptTerms') }}
            <NuxtLink :to="localePath('/terms')" class="font-bold text-brand-primary underline">{{ t('legal.terms') }}</NuxtLink>
          </p>
          <div
            v-if="showCashAtClubChoice"
            class="space-y-2 rounded-[2px] border border-brand-gray-200 p-3 text-start"
          >
            <p class="text-xs font-bold text-brand-navy">{{ t('booking.paymentMethodChoose') }}</p>
            <label class="flex cursor-pointer items-start gap-2">
              <input
                v-model="paymentChoice"
                type="radio"
                class="mt-0.5 h-4 w-4 shrink-0 accent-brand-primary"
                value="online"
                :disabled="payBusy"
              >
              <span>
                <span class="block text-sm font-bold text-brand-navy">{{ t('booking.payOnline') }}</span>
                <span class="text-[11px] text-brand-gray-600">{{ t('booking.onlinePayHint') }}</span>
              </span>
            </label>
            <label class="flex cursor-pointer items-start gap-2">
              <input
                v-model="paymentChoice"
                type="radio"
                class="mt-0.5 h-4 w-4 shrink-0 accent-brand-primary"
                value="cash_at_club"
                :disabled="payBusy"
              >
              <span>
                <span class="block text-sm font-bold text-brand-navy">{{ t('booking.payCashAtClubAthlete') }}</span>
                <span class="text-[11px] text-brand-gray-600">{{ t('booking.payCashAtClubAthleteHint') }}</span>
              </span>
            </label>
          </div>
          <p
            v-else-if="totalAmount > 0"
            class="text-center text-[11px] text-brand-gray-600"
          >
            {{ t('booking.onlinePayHint') }}
          </p>
        </template>
      </div>

    </div>
    <template #footer>
      <div class="canva-confirm-book-footer flex w-full flex-col gap-2">
      <template v-if="done">
        <NuxtLink
          :to="localePath('/athlete/bookings')"
          class="canva-cta canva-confirm-book-cta w-full"
          @click="close"
        >
          {{ t('booking.viewBookings') }}
        </NuxtLink>
        <NuxtLink :to="localePath('/')" class="canva-gate-btn-secondary canva-confirm-book-cta w-full text-center" @click="close">
          {{ t('booking.successBackHome') }}
        </NuxtLink>
      </template>
      <template v-else>
        <button
          type="button"
          class="canva-cta canva-confirm-book-cta w-full"
          :class="{ 'canva-cta-busy': payBusy }"
          :disabled="!slots.length || seasonSubmitBlocked"
          :aria-busy="payBusy"
          @click="submit(false)"
        >
          {{ payCtaLabel }}
        </button>
        <button
          v-if="showWalletCta"
          type="button"
          class="canva-gate-btn-secondary"
          :class="{ 'canva-cta-busy': payBusy }"
          :disabled="!slots.length || seasonSubmitBlocked"
          :aria-busy="payBusy"
          @click="submit(true)"
        >
          {{ walletCtaLabel }}
        </button>
      </template>
      </div>
    </template>
  </AppModal>
</template>
