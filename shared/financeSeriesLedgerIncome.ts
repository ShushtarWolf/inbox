import { isSeriesPaymentGroup, parseSeriesPaymentMeta, type SeriesPaymentMeta } from './athleteSeason.ts'
import { financeIncomeAmount, financeSessionValue } from './bookingPayment.ts'
import { countsTowardCollectedRevenue } from './ownerRevenue.ts'
import type { FinanceLedgerIncomePayment } from './financeLedgerIncome.ts'
import { allocateSessionNets, type SeasonUnlockSession } from './seasonSettlementUnlock.ts'

export type FinanceLedgerBookingPeer = {
  id: string
  status?: string | null
  payment?: FinanceLedgerIncomePayment | null
  /** Court list price for this slot — used to weight multi-session calendar income. */
  listPrice?: number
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

/** Weight for splitting collected checkout across calendar cells (per-session income). */
function calendarDetailSessionWeight(
  peer: FinanceLedgerBookingPeer,
  fallbackListPrice: number,
  primaryCheckoutAmount: number,
  groupSize: number,
): number {
  const list = Math.max(0, Math.floor(Number(peer.listPrice ?? fallbackListPrice) || 0))
  const meta = parseSeriesPaymentMeta(peer.payment?.metadataJson)
  let weight = financeSessionValue(meta.sessionPrice, list)
  // Legacy rows sometimes store the full checkout on the primary's sessionPrice — use slot list instead.
  if (groupSize > 1 && primaryCheckoutAmount > 0 && weight >= primaryCheckoutAmount) {
    weight = list > 0 ? list : 1
  }
  return weight > 0 ? weight : 1
}

/**
 * Owner calendar «رزرو فعلی» income row: per clicked session (سانس), not the whole checkout.
 * Finance ledger lists still use {@link financeBookingLedgerIncome} (primary net, siblings 0).
 */
export function financeCalendarDetailIncome(
  bookingId: string,
  bookingStatus: string,
  payment: FinanceLedgerIncomePayment | null | undefined,
  listPrice: number,
  opts?: FinanceLedgerBookingIncomeOpts,
): number {
  const peers = opts?.peers?.length
    ? opts.peers
    : [{ id: bookingId, status: bookingStatus, payment, listPrice }]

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
  const coveredByPrimary = selfMeta.coveredByBookingId?.trim() === primaryId

  if (bookingStatus === 'CANCELLED') {
    if (refundedIds.has(bookingId)) return 0
    if (refundsTotal > 0 && bookingId === primaryId) return 0
    if (coveredByPrimary || (payment && payment.amount <= 0)) return 0
    return ledgerIncomeLegacy(bookingStatus, payment, listPrice, opts)
  }

  const primaryPaid = primaryPayment?.status === 'PAID'
  const primaryAmount = primaryPayment?.amount ?? 0
  const netCollected = primaryPaid && primaryPayment
    ? Math.max(0, primaryAmount - refundsTotal)
    : 0

  if (netCollected > 0) {
    const activeIds = groupIds.filter((id) => {
      const row = peers.find((peer) => peer.id === id)
      return row && (row.status || '') !== 'CANCELLED'
    })
    if (activeIds.includes(bookingId)) {
      const groupSize = Math.max(1, groupIds.length)
      const sessions: SeasonUnlockSession[] = activeIds.map((id) => {
        const row = peers.find((peer) => peer.id === id)!
        const slotList = id === bookingId
          ? listPrice
          : (row.listPrice ?? listPrice)
        return {
          bookingId: id,
          date: '',
          sessionPrice: calendarDetailSessionWeight(row, slotList, primaryAmount, groupSize),
          cancelled: false,
        }
      })
      const shares = allocateSessionNets(netCollected, sessions)
      return shares.get(bookingId) ?? 0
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