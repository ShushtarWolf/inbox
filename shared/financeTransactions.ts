import { isPaidPaymentStatus } from './bookingPayment.ts'
import { normalizeDiscountCode } from './discountCode.ts'
import {
  guestSearchTextIncludes,
  guestSearchPhoneContainsNeedles,
} from './guestSearchNormalize.ts'

export type FinanceSessionFilter = 'all' | 'free' | 'coach'

export type FinanceBookingKind = 'normal' | 'package' | 'coach'

export type FinanceBookingKindFilter = 'all' | FinanceBookingKind

/** Class-package seat tag (دانشجو / آزاد). Only meaningful for package rows. */
export type FinancePackageSeatKind = 'OPEN' | 'STUDENT'

export type FinancePackageSeatKindFilter = 'all' | FinancePackageSeatKind

export type FinancePaymentFilter = 'all' | 'cash' | 'ipg' | 'unpaid'

/** Same marks as the owner calendar legend. */
export type FinanceLegendState = 'free' | 'reserved' | 'season' | 'pending' | 'blocked' | 'paid' | 'note'

export type FinanceLegendFilter = 'all' | FinanceLegendState

export type FinanceTxSortKey = 'reservation' | 'reservedAt' | 'paidAt' | 'guest' | 'method' | 'amount'

export type FinanceTxSortDir = 'asc' | 'desc'

export type FinanceTxTimes = {
  kind?: string | null
  sessionType?: string | null
  bookingKind?: FinanceBookingKind | string | null
  /** Package seat tag — OPEN (آزاد) or STUDENT (دانشجو). */
  packageSeatKind?: FinancePackageSeatKind | string | null
  reservationLabel: string
  guestName: string
  guestMobile?: string | null
  paymentMethod?: string | null
  unpaid?: boolean
  amount: number
  /** Club-local `YYYY-MM-DDTHH:mm:ss` for the slot or lesson start. */
  reservedAt: string
  /** Club-local stamp when the payment is PAID; empty when unpaid. */
  paidAt?: string | null
  bookingStatus?: string | null
  paymentStatus?: string | null
  displayStatus?: string | null
  comments?: string | null
  isRecurring?: boolean | null
  /** Set when this checkout is covered by another booking's payment (season sibling). */
  coveredByBookingId?: string | null
  /** Sessions in the same season series (primary row only; siblings are hidden from the ledger). */
  seasonSessionCount?: number | null
  /** Per-session list price when the charged amount is a series total (season primary). */
  sessionValue?: number | null
  discountCode?: string | null
}

/**
 * Covered season / multi-slot siblings store PAID amount 0 on payment metadata.
 * They must not appear as separate ledger rows — income lives on the primary checkout.
 */
export function isFinanceLedgerCoveredSibling(tx: {
  coveredByBookingId?: string | null
  amount?: number
}): boolean {
  if (!tx.coveredByBookingId?.trim()) return false
  return (tx.amount ?? 0) <= 0
}

export type FinanceTxQuery = {
  hideCoach?: boolean
  session?: FinanceSessionFilter
  bookingKind?: FinanceBookingKindFilter
  /** Filter class-package seats by دانشجو / آزاد. Non-package rows drop when not `all`. */
  packageSeatKind?: FinancePackageSeatKindFilter
  payment?: FinancePaymentFilter
  /** Calendar legend. `all` keeps bookings and hides empty FREE hours. مسدود never belongs here. */
  legend?: FinanceLegendFilter
  /** Guest name or phone. Persian and Arabic digits count as the same phone. */
  guest?: string
  /** Discount code. Letter case and Persian digits match the stored code. */
  discountCode?: string
  reservedFrom?: string
  reservedTo?: string
  paidFrom?: string
  paidTo?: string
  sortKey?: FinanceTxSortKey
  sortDir?: FinanceTxSortDir
}

export function isCoachFinanceTx(tx: { kind?: string | null; sessionType?: string | null }) {
  return tx.kind === 'coach' || tx.sessionType === 'coach'
}

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹'
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩'

function latinDigits(value: string) {
  return value.replace(/[۰-۹٠-٩]/g, (ch) => {
    const fa = PERSIAN_DIGITS.indexOf(ch)
    if (fa >= 0) return String(fa)
    const ar = ARABIC_DIGITS.indexOf(ch)
    return ar >= 0 ? String(ar) : ch
  })
}

/**
 * `ipg` = online rail (SEP + athlete wallet `PAID`); only desk `CASH` is the till.
 * Settled buckets require payment status `PAID` (the same rule as `paidAt`), so a
 * pending / failed / cancelled / refunded row never reads as collected.
 */
export function financePaymentBucket(tx: { paymentMethod?: string | null; paymentStatus?: string | null }): 'cash' | 'ipg' | 'unpaid' {
  if (!isPaidPaymentStatus(tx.paymentStatus)) return 'unpaid'
  if (tx.paymentMethod === 'IPG' || tx.paymentMethod === 'PAID') return 'ipg'
  if (tx.paymentMethod === 'CASH') return 'cash'
  return 'unpaid'
}

const RESERVED_DISPLAY = new Set(['RESERVED', 'PUBLIC', 'TEAM'])

/** Calendar legend marks on one report row. A paid reserved hour matches both. */
export function financeLegendStates(tx: FinanceTxTimes): FinanceLegendState[] {
  const states: FinanceLegendState[] = []
  const display = tx.displayStatus || ''
  const booking = tx.bookingStatus || ''
  const cancelled = booking === 'CANCELLED' || display === 'CANCELLED'
  if (!cancelled && display === 'FREE') states.push('free')
  if (!cancelled && display === 'BLOCKED') states.push('blocked')
  if (!cancelled && (booking === 'PENDING' || display === 'PENDING')) states.push('pending')
  if (!cancelled && tx.isRecurring) states.push('season')
  if (!cancelled && isPaidPaymentStatus(tx.paymentStatus)) states.push('paid')
  if ((tx.comments || '').trim()) states.push('note')
  if (!cancelled && display !== 'CLOSED' && (RESERVED_DISPLAY.has(display) || (booking === 'CONFIRMED' && !display))) {
    states.push('reserved')
  }
  return states
}

export function financeBookingKindOf(tx: {
  bookingKind?: string | null
  kind?: string | null
  sessionType?: string | null
}): FinanceBookingKind {
  if (tx.bookingKind === 'package' || tx.bookingKind === 'coach' || tx.bookingKind === 'normal') return tx.bookingKind
  if (isCoachFinanceTx(tx)) return 'coach'
  return 'normal'
}

/** Primary ledger type label: blocked / season / reserved (not payment status). */
export type FinanceRowType = 'blocked' | 'season' | 'package' | 'coach' | 'reserved'

export function financeRowTypeOf(tx: {
  kind?: string | null
  bookingKind?: string | null
  sessionType?: string | null
  displayStatus?: string | null
  bookingStatus?: string | null
  isRecurring?: boolean | null
}): FinanceRowType {
  if (tx.displayStatus === 'BLOCKED' || tx.bookingStatus === 'BLOCKED') return 'blocked'
  const kind = financeBookingKindOf(tx)
  // Package class seats before season — they must not badge as فصلی.
  if (kind === 'package') return 'package'
  if (tx.isRecurring) return 'season'
  if (kind === 'coach') return 'coach'
  return 'reserved'
}

export function isBlockedFinanceTx(tx: {
  kind?: string | null
  displayStatus?: string | null
  bookingStatus?: string | null
}) {
  return tx.kind === 'slot' || tx.displayStatus === 'BLOCKED' || tx.bookingStatus === 'BLOCKED'
}

function discountMatches(tx: FinanceTxTimes, raw: string) {
  const query = normalizeDiscountCode(latinDigits(raw))
  if (!query) return true
  return normalizeDiscountCode(latinDigits(tx.discountCode || '')).includes(query)
}

function guestMatches(tx: FinanceTxTimes, raw: string) {
  const query = raw.trim()
  if (!query) return true
  if (guestSearchTextIncludes(tx.guestName || '', query)) return true
  const phoneNeedles = guestSearchPhoneContainsNeedles(latinDigits(query))
  if (!phoneNeedles.length) return false
  const phone = latinDigits(tx.guestMobile || '').replace(/\D/g, '')
  return phoneNeedles.some((needle) => phone.includes(needle))
}

function datePart(value: string | null | undefined) {
  return (value || '').slice(0, 10)
}

function inRange(day: string, from: string, to: string) {
  if (!day) return false
  if (from && day < from) return false
  if (to && day > to) return false
  return true
}

function textCmp(a: string, b: string) {
  return a.localeCompare(b, 'fa')
}

/** Null payment times stay at the bottom in both directions. */
function paidCmp(a: string | null | undefined, b: string | null | undefined, dir: FinanceTxSortDir) {
  if (!a && !b) return 0
  if (!a) return 1
  if (!b) return -1
  const cmp = a < b ? -1 : a > b ? 1 : 0
  return dir === 'asc' ? cmp : -cmp
}

function compareTx(a: FinanceTxTimes, b: FinanceTxTimes, key: FinanceTxSortKey, dir: FinanceTxSortDir) {
  if (key === 'paidAt') return paidCmp(a.paidAt, b.paidAt, dir)
  const sign = dir === 'asc' ? 1 : -1
  if (key === 'amount') return (a.amount - b.amount) * sign
  if (key === 'reservedAt') {
    const cmp = a.reservedAt < b.reservedAt ? -1 : a.reservedAt > b.reservedAt ? 1 : 0
    return cmp * sign
  }
  if (key === 'guest') return textCmp(a.guestName || '', b.guestName || '') * sign
  if (key === 'method') return textCmp(a.paymentMethod || '', b.paymentMethod || '') * sign
  return textCmp(a.reservationLabel || '', b.reservationLabel || '') * sign
}

export function selectFinanceTransactions<T extends FinanceTxTimes>(rows: T[], query: FinanceTxQuery = {}): T[] {
  const session = query.session || 'all'
  const bookingKind = query.bookingKind || 'all'
  const packageSeatKind = query.packageSeatKind || 'all'
  const payment = query.payment || 'all'
  const legend = query.legend || 'all'
  const guest = query.guest || ''
  const discountCode = query.discountCode || ''
  const reservedFrom = query.reservedFrom || ''
  const reservedTo = query.reservedTo || ''
  const paidFrom = query.paidFrom || ''
  const paidTo = query.paidTo || ''
  const sortKey = query.sortKey || 'reservedAt'
  const sortDir = query.sortDir || 'desc'
  const filtered = rows.filter((tx) => {
    if (isFinanceLedgerCoveredSibling(tx)) return false
    // مسدود is calendar-only — never ledger (named holds or empty BLOCKED hours).
    // Do not use isBlockedFinanceTx here: that also matches FREE empty `kind:slot` rows.
    if (tx.displayStatus === 'BLOCKED' || tx.bookingStatus === 'BLOCKED') return false
    if (legend === 'blocked') return false
    if (tx.kind === 'slot' && legend === 'all') return false
    if (legend !== 'all' && !financeLegendStates(tx).includes(legend)) return false
    if (payment !== 'all' && tx.kind === 'slot') return false
    if (query.hideCoach && tx.kind === 'coach') return false
    if (!query.hideCoach && session !== 'all') {
      // Package seats use bookingKind / seatKind filters — not coach/free session chips.
      if (financeBookingKindOf(tx) === 'package') return false
      const coach = isCoachFinanceTx(tx)
      if (session === 'coach' ? !coach : coach) return false
    }
    if (bookingKind !== 'all' && financeBookingKindOf(tx) !== bookingKind) return false
    if (packageSeatKind !== 'all') {
      if (financeBookingKindOf(tx) !== 'package') return false
      if (String(tx.packageSeatKind || 'OPEN').toUpperCase() !== packageSeatKind) return false
    }
    if (payment !== 'all' && financePaymentBucket(tx) !== payment) return false
    if (guest && !guestMatches(tx, guest)) return false
    if (discountCode && !discountMatches(tx, discountCode)) return false
    if ((reservedFrom || reservedTo) && !inRange(datePart(tx.reservedAt), reservedFrom, reservedTo)) return false
    if (paidFrom || paidTo) {
      if (!tx.paidAt) return false
      if (!inRange(datePart(tx.paidAt), paidFrom, paidTo)) return false
    }
    return true
  })
  return filtered.sort((a, b) => {
    const cmp = compareTx(a, b, sortKey, sortDir)
    if (cmp !== 0) return cmp
    return a.reservedAt < b.reservedAt ? 1 : a.reservedAt > b.reservedAt ? -1 : 0
  })
}

/** Snapshot used by owner finance / report filter panels (incl. session chip). */
export type OwnerFinanceTxFilterState = FinanceTxQuery & {
  session: FinanceSessionFilter
}

export function isOwnerFinanceTxFiltersActive(
  current: OwnerFinanceTxFilterState,
  defaults: OwnerFinanceTxFilterState,
): boolean {
  return (Object.keys(defaults) as Array<keyof OwnerFinanceTxFilterState>).some((key) => current[key] !== defaults[key])
}
