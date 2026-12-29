import { isSeriesPaymentGroup, parseSeriesPaymentMeta, type SeriesPaymentMeta } from './athleteSeason.ts'
import {
  financeIncomeAmount,
  financeSessionValue,
  isPaidPaymentStatus,
  isUnpaidPaymentStatus,
} from './bookingPayment.ts'
import { countsTowardCollectedRevenue } from './ownerRevenue.ts'
import type { FinanceLedgerIncomePayment } from './financeLedgerIncome.ts'
import { allocateSessionNets, type SeasonUnlockSession } from './seasonSettlementUnlock.ts'

export type FinanceCalendarDetailPeer = {
  id: string
  status?: string | null
  payment?: FinanceLedgerIncomePayment | null
  listPrice?: number
}

export type FinanceCalendarDetailIncomeOpts = {
  deskHold?: boolean
  clubDeskHold?: boolean
  peers?: FinanceCalendarDetailPeer[]
}

function singleRowDisplayIncome(
  bookingStatus: string,
  payment: FinanceLedgerIncomePayment | null | undefined,
  listPrice: number,
  opts?: Pick<FinanceCalendarDetailIncomeOpts, 'deskHold' | 'clubDeskHold'>,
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
  if (payment && isUnpaidPaymentStatus(payment.status)) return 0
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
  peers: FinanceCalendarDetailPeer[],
): FinanceCalendarDetailPeer | null {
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
  peers: FinanceCalendarDetailPeer[],
): string[] {
  const ids = new Set<string>([primaryId, ...(primaryMeta.groupSiblingBookingIds || [])])
  for (const row of peers) {
    const rowMeta = parseSeriesPaymentMeta(row.payment?.metadataJson)
    if (rowMeta.coveredByBookingId?.trim() === primaryId) ids.add(row.id)
  }
  return [...ids]
}

/** Sibling row paid by the primary's single checkout (0 amount, covered, PAID). */
export function isCoveredZeroPaidSibling(
  primaryId: string,
  row: FinanceCalendarDetailPeer,
): boolean {
  const covered = parseSeriesPaymentMeta(row.payment?.metadataJson).coveredByBookingId?.trim()
  if (covered !== primaryId) return false
  const amount = row.payment?.amount ?? 0
  if (amount > 0) return false
  const status = row.payment?.status
  return Boolean(status && isPaidPaymentStatus(status))
}

/**
 * True when one checkout on the primary pays for every session (siblings amount 0 + coveredBy).
 * Per-session desk / recurring pays show each row's own amount instead.
 */
export function isCombinedMultiSessionCheckout(
  primaryId: string,
  groupIds: string[],
  peers: FinanceCalendarDetailPeer[],
): boolean {
  const primary = peers.find((row) => row.id === primaryId)
  const primaryAmount = primary?.payment?.amount ?? 0
  if (primaryAmount <= 0) return false

  const siblingIds = groupIds.filter((id) => id !== primaryId)
  if (!siblingIds.length) return false

  for (const id of siblingIds) {
    const row = peers.find((peer) => peer.id === id)
    if (!row) continue
    const amount = row.payment?.amount ?? 0
    const status = row.payment?.status
    if (amount > 0 && status && isPaidPaymentStatus(status)) {
      return false
    }
    if (!isCoveredZeroPaidSibling(primaryId, row)) {
      return false
    }
  }
  return true
}

function calendarDetailSessionWeight(
  peer: FinanceCalendarDetailPeer,
  fallbackListPrice: number,
  primaryCheckoutAmount: number,
  groupSize: number,
): number {
  const list = Math.max(0, Math.floor(Number(peer.listPrice ?? fallbackListPrice) || 0))
  const meta = parseSeriesPaymentMeta(peer.payment?.metadataJson)
  let weight = financeSessionValue(meta.sessionPrice, list)
  if (groupSize > 1 && primaryCheckoutAmount > 0 && weight >= primaryCheckoutAmount) {
    weight = list > 0 ? list : 1
  }
  return weight > 0 ? weight : 1
}

/**
 * Owner calendar «رزرو فعلی» — income for the clicked session only (display).
 * Does not affect ledger, settlement, or refund math.
 */
export function financeCalendarDetailIncome(
  bookingId: string,
  bookingStatus: string,
  payment: FinanceLedgerIncomePayment | null | undefined,
  listPrice: number,
  opts?: FinanceCalendarDetailIncomeOpts,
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
    return singleRowDisplayIncome(bookingStatus, payment, listPrice, opts)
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
    return singleRowDisplayIncome(bookingStatus, payment, listPrice, opts)
  }

  if (!isCombinedMultiSessionCheckout(primaryId, groupIds, peers)) {
    return singleRowDisplayIncome(bookingStatus, payment, listPrice, opts)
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