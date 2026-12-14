import { parseSeriesPaymentMeta, seriesRegisteredSessionCount, isSeriesPaymentGroup } from './athleteSeason.ts'
import { financeIncomeAmount } from './bookingPayment.ts'

export type OwnerIncomePayment = {
  amount: number
  status?: string | null
  method?: string | null
  metadataJson?: string | null
}

/**
 * Money still attributed to a series/group payment after session-level wallet refunds.
 * Full cancels that mark REFUNDED are handled elsewhere; this is for PAID rows that keep
 * a residual for remaining siblings (sessionRefundsTotal).
 */
export function seriesPaymentKeptAmount(payment: {
  amount: number
  metadataJson?: string | null
}): number {
  const amount = Math.max(0, Math.round(Number(payment.amount) || 0))
  const refunded = Math.max(
    0,
    Math.floor(Number(parseSeriesPaymentMeta(payment.metadataJson).sessionRefundsTotal) || 0),
  )
  return Math.max(0, amount - refunded)
}

/** Registered sessions minus distinct refunded booking ids (floor at 1 when money remains). */
export function seriesActiveSessionCount(meta: ReturnType<typeof parseSeriesPaymentMeta>): number {
  const registered = seriesRegisteredSessionCount(meta)
  if (registered == null) return 1
  const refundedIds = Array.isArray(meta.sessionRefundedBookingIds)
    ? meta.sessionRefundedBookingIds
    : []
  const refunded = new Set(
    refundedIds.map((id) => String(id || '').trim()).filter(Boolean),
  ).size
  return Math.max(1, registered - Math.min(registered, refunded))
}

/**
 * Per-active-session share of kept series money.
 * Example: 600k for 2 student hours → 300k each; after one session refund → 300k for the one left.
 */
export function seriesSessionIncomeShare(payment: {
  amount: number
  metadataJson?: string | null
}): number {
  const meta = parseSeriesPaymentMeta(payment.metadataJson)
  const kept = seriesPaymentKeptAmount(payment)
  if (!isSeriesPaymentGroup(meta) || seriesRegisteredSessionCount(meta) == null) {
    return kept
  }
  return Math.floor(kept / seriesActiveSessionCount(meta))
}

/**
 * Owner calendar slot «درآمد» — never invent list-price income for amount-0 covered siblings.
 * Multi-hour group primaries show the per-session share, not the sheet total.
 */
export function ownerCalendarSlotIncome(opts: {
  listPrice: number
  bookingStatus?: string | null
  payment?: OwnerIncomePayment | null
  /** Primary series payment when this seat is covered (amount 0). */
  coverPayment?: OwnerIncomePayment | null
}): number {
  const payment = opts.payment
  if (!payment) return Math.max(0, Math.round(Number(opts.listPrice) || 0))

  const meta = parseSeriesPaymentMeta(payment.metadataJson)
  const cover = opts.coverPayment

  if (payment.amount <= 0 && (meta.coveredByBookingId || cover)) {
    if (cover && (cover.status === 'PAID' || cover.status === 'REFUNDED')) {
      return seriesSessionIncomeShare(cover)
    }
    // Payment row exists (comp / covered) — do not fall back to court list price.
    return 0
  }

  if (payment.status === 'FAILED') return 0

  if (
    payment.amount > 0
    && isSeriesPaymentGroup(meta)
    && seriesRegisteredSessionCount(meta) != null
    && (payment.status === 'PAID' || payment.status === 'REFUNDED')
  ) {
    return seriesSessionIncomeShare(payment)
  }

  return financeIncomeAmount(payment, opts.listPrice, {
    bookingStatus: opts.bookingStatus,
    paymentStatus: payment.status,
  })
}
