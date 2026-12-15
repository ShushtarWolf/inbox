import { isSeriesPaymentGroup, parseSeriesPaymentMeta, type SeriesPaymentMeta } from './athleteSeason.ts'
import { financeIncomeAmount } from './bookingPayment.ts'
import { countsTowardCollectedRevenue } from './ownerRevenue.ts'
import type { FinanceLedgerIncomePayment } from './financeLedgerIncome.ts'

export type FinanceLedgerBookingPeer = {
  id: string
  status?: string | null
  payment?: FinanceLedgerIncomePayment | null
}

export type FinanceLedgerBookingIncomeOpts = {
  deskHold?: boolean
  clubDeskHold?: boolean
  peers?: FinanceLedgerBookingPeer[]
}

function ledgerIncomeLegacy(
  bookingStatus: string,
  payment: FinanceLedgerIncomePayment | null | undefined,
  listPrice: number,
  opts?: Pick<FinanceLedgerBookingIncomeOpts, 'deskHold' | 'clubDeskHold'>,
): number {
  if (bookingStatus === 'CANCELLED') {
    if (!payment || payment.status !== 'PAID') return 0
    if (!countsTowardCollectedRevenue({
      amount: payment.amount,
      method: payment.method,
      status: payment.status,
      bookingStatus: 'CANCELLED',
      metadataJson: payment.metadataJson,
    })) {
      return 0
    }
    return payment.amount
  }
  if (payment?.status === 'FAILED') return 0
  return financeIncomeAmount(payment, listPrice, {
    deskHold: opts?.deskHold,
    clubDeskHold: opts?.clubDeskHold,
    bookingStatus,
    paymentStatus: payment?.status,
  })
}

function resolvePrimaryPeer(
  bookingId: string,
  payment: FinanceLedgerIncomePayment | null | undefined,
  peers: FinanceLedgerBookingPeer[],
): FinanceLedgerBookingPeer | null {
  const meta = parseSeriesPaymentMeta(payment?.metadataJson)
  const coveredBy = meta.coveredByBookingId?.trim()
  if (coveredBy) {
    return peers.find((row) => row.id === coveredBy) ?? null
  }
  const groupPrimary = meta.groupPrimaryBookingId?.trim()
  if (groupPrimary && groupPrimary !== bookingId) {
    return peers.find((row) => row.id === groupPrimary) ?? null
  }
  if (meta.groupSiblingBookingIds?.length || (payment && payment.amount > 0 && groupPrimary === bookingId)) {
    return peers.find((row) => row.id === bookingId) ?? null
  }
  if (meta.groupPrimaryBookingId?.trim() === bookingId) {
    return peers.find((row) => row.id === bookingId) ?? null
  }
  return null
}

function collectGroupBookingIds(
  primaryId: string,
  primaryMeta: SeriesPaymentMeta,
  peers: FinanceLedgerBookingPeer[],
): string[] {
  const ids = new Set<string>([primaryId, ...(primaryMeta.groupSiblingBookingIds || [])])
  for (const row of peers) {
    const rowMeta = parseSeriesPaymentMeta(row.payment?.metadataJson)
    if (rowMeta.coveredByBookingId?.trim() === primaryId) ids.add(row.id)
  }
  return [...ids]
}

/**
 * Owner ledger income for one court booking, series-aware (partial session cancel + wallet rebook).
 * `peers` should include every booking row in the finance list / calendar day that shares the series payment.
 */
export function financeBookingLedgerIncome(
  bookingId: string,
  bookingStatus: string,
  payment: FinanceLedgerIncomePayment | null | undefined,
  listPrice: number,
  opts?: FinanceLedgerBookingIncomeOpts,
): number {
  const peers = opts?.peers?.length
    ? opts.peers
    : [{ id: bookingId, status: bookingStatus, payment }]

  const selfMeta = parseSeriesPaymentMeta(payment?.metadataJson)
  const primaryPeer = resolvePrimaryPeer(bookingId, payment, peers)
  const inSeries = Boolean(primaryPeer)
    || Boolean(selfMeta.coveredByBookingId)
    || isSeriesPaymentGroup(selfMeta)

  if (!inSeries || !bookingId) {
    return ledgerIncomeLegacy(bookingStatus, payment, listPrice, opts)
  }

  const primaryId = primaryPeer?.id
    || selfMeta.coveredByBookingId?.trim()
    || selfMeta.groupPrimaryBookingId?.trim()
    || bookingId
  const primaryPayment = primaryPeer?.payment ?? (bookingId === primaryId ? payment : null)
  const primaryMeta = parseSeriesPaymentMeta(primaryPayment?.metadataJson)
  const refundsTotal = Math.max(0, Math.floor(Number(primaryMeta.sessionRefundsTotal) || 0))
  const refundedIds = new Set(primaryMeta.sessionRefundedBookingIds || [])
  const groupIds = collectGroupBookingIds(primaryId, primaryMeta, peers)
  const activeGroupIds = groupIds.filter((id) => {
    const row = peers.find((peer) => peer.id === id)
    return row && (row.status || '') !== 'CANCELLED'
  })
  const primaryPaid = primaryPayment?.status === 'PAID'
  const netCollected = primaryPaid && primaryPayment
    ? Math.max(0, primaryPayment.amount - refundsTotal)
    : 0
  const coveredByPrimary = selfMeta.coveredByBookingId?.trim() === primaryId

  if (bookingStatus === 'CANCELLED') {
    if (refundedIds.has(bookingId)) return 0
    if (refundsTotal > 0 && bookingId === primaryId) return 0
    if (coveredByPrimary || (payment && payment.amount <= 0)) return 0
    return ledgerIncomeLegacy(bookingStatus, payment, listPrice, opts)
  }

  if (netCollected > 0 && activeGroupIds.includes(bookingId)) {
    if (bookingId === primaryId && (primaryPayment?.amount ?? 0) > 0) {
      return netCollected
    }
    const primaryCancelled = (peers.find((row) => row.id === primaryId)?.status || '') === 'CANCELLED'
    if (coveredByPrimary && primaryCancelled) {
      if (activeGroupIds.length === 1) return netCollected
      return Math.floor(netCollected / activeGroupIds.length)
    }
  }

  if (payment?.status === 'FAILED') return 0
  return financeIncomeAmount(payment, listPrice, {
    deskHold: opts?.deskHold,
    clubDeskHold: opts?.clubDeskHold,
    bookingStatus,
    paymentStatus: payment?.status,
  })
}

/**
 * Owner calendar «رزرو فعلی» income row. Ledger math keeps covered siblings at 0 so finance
 * totals do not double-count; the detail sheet should still show the checkout collected on the primary.
 */
export function financeCalendarDetailIncome(
  bookingId: string,
  bookingStatus: string,
  payment: FinanceLedgerIncomePayment | null | undefined,
  listPrice: number,
  opts?: FinanceLedgerBookingIncomeOpts,
): number {
  const income = financeBookingLedgerIncome(bookingId, bookingStatus, payment, listPrice, opts)
  if (income > 0) return income
  const coveredBy = parseSeriesPaymentMeta(payment?.metadataJson).coveredByBookingId?.trim()
  if (!coveredBy || payment?.status !== 'PAID') return income
  const peers = opts?.peers?.length
    ? opts.peers
    : [{ id: bookingId, status: bookingStatus, payment }]
  const primaryPeer = peers.find((row) => row.id === coveredBy)
  if (!primaryPeer) return income
  return financeBookingLedgerIncome(
    primaryPeer.id,
    primaryPeer.status || '',
    primaryPeer.payment ?? null,
    listPrice,
    opts,
  )
}