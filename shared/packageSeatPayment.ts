import { applyDiscountPercent, clampDiscountPercent } from './discountCode.ts'
import { getPaymentsMode, resolvePaymentProvider, type PaymentProvider } from './payments.ts'

export type OwnerPackagePayMethod = 'IPG' | 'CASH'

/** Owner desk: دانشجو (STUDENT) or آزاد (OPEN). */
export type PackageSeatKind = 'OPEN' | 'STUDENT'

export type OwnerPackagePlayerInput = {
  guestName?: string | null
  guestMobile?: string | null
  /** Seat price; omit/null → class list seat price (see packageListSeatPrice). */
  price?: number | null
  /** IPG = pay link; CASH = desk till. */
  paymentMethod?: string | null
  /** For CASH: PAID = collected now; otherwise unpaid at club. IPG ignores PAID. */
  paymentStatus?: string | null
  /** دانشجو / آزاد — defaults to OPEN (آزاد). */
  seatKind?: string | null
  level?: number | null
}

export function resolvePackageSeatKind(raw?: string | null): PackageSeatKind {
  return String(raw || '').toUpperCase() === 'STUDENT' ? 'STUDENT' : 'OPEN'
}

export type OwnerPackageSeatPayment = {
  paymentMethod: OwnerPackagePayMethod
  paymentStatus: 'PAID' | 'PAY_AT_CLUB' | 'PENDING_ONLINE'
  payment: {
    amount: number
    method: 'IPG' | 'CASH' | 'NOT_PAID'
    status: 'PAID' | 'PAY_AT_CLUB' | 'PENDING_ONLINE'
    provider: PaymentProvider
  }
  bookingStatus: 'CONFIRMED' | 'PENDING'
}

export type PackagePricingFields = {
  price?: number | null
  discount?: number | null
  courtFee?: number | null
  coachFee?: number | null
  clubProfit?: number | null
}

/** New model: owner sets per-session court + coach fees on the package. */
export function packageUsesPerSessionFees(pkg: PackagePricingFields): boolean {
  return Math.max(0, Math.round(Number(pkg.courtFee) || 0)) > 0
}

function packageDiscount(pkg: PackagePricingFields): number {
  return Math.max(0, Math.round(Number(pkg.discount) || 0))
}

/** Per-session court share collected from athletes (discount reduces court only). */
export function packageCourtPortionPerSession(pkg: PackagePricingFields): number {
  const courtFee = Math.max(0, Math.round(Number(pkg.courtFee) || 0))
  if (courtFee > 0) {
    return Math.max(0, courtFee - packageDiscount(pkg))
  }
  const legacyPrice = Math.max(0, Math.round(Number(pkg.price) || 0))
  if (!legacyPrice) return 0
  const list = Math.max(0, legacyPrice - packageDiscount(pkg))
  const coach = packageCoachPortionPerSession(pkg)
  if (coach > 0 && list >= coach) return list - coach
  return list
}

export function packageCoachPortionPerSession(pkg: PackagePricingFields): number {
  return Math.max(0, Math.round(Number(pkg.coachFee) || 0))
}

/** Fixed club profit per session. Not reduced by the court discount. */
export function packageClubProfitPerSession(pkg: PackagePricingFields): number {
  return Math.max(0, Math.round(Number(pkg.clubProfit) || 0))
}

/** One seat, one session — athlete list price before multiplying by session count. */
export function packageListSeatPricePerSession(pkg: PackagePricingFields): number {
  return packageCourtPortionPerSession(pkg)
    + packageClubProfitPerSession(pkg)
    + packageCoachPortionPerSession(pkg)
}

/**
 * Full-class list seat price (not per-seat overrides).
 * Legacy packages: price − discount for the whole class.
 * Per-session fee packages: per-session list × sessionCount.
 */
export function packageListSeatPrice(pkg: PackagePricingFields, sessionCount = 1): number {
  if (packageUsesPerSessionFees(pkg)) {
    const sessions = Math.max(1, Math.round(Number(sessionCount) || 0) || 1)
    return packageListSeatPricePerSession(pkg) * sessions
  }
  return Math.max(0, Math.round(Number(pkg.price) || 0) - packageDiscount(pkg))
}

/** Club operating cost for the class (court + coach per session, discount is club-funded). */
export function packageClassOperatingCost(pkg: PackagePricingFields, sessionCount: number): number {
  if (!packageUsesPerSessionFees(pkg)) return 0
  const sessions = Math.max(0, Math.round(Number(sessionCount) || 0))
  const court = Math.max(0, Math.round(Number(pkg.courtFee) || 0))
  const coach = packageCoachPortionPerSession(pkg)
  return sessions * (court + coach)
}

export function packageClassProfit(
  playerRevenue: number,
  pkg: PackagePricingFields,
  sessionCount: number,
): number {
  return Math.round(Number(playerRevenue) || 0) - packageClassOperatingCost(pkg, sessionCount)
}

/**
 * Club membership / student-card percent — applies to the court portion only (never coach).
 */
export function packageListSeatPriceWithMembershipDiscount(
  pkg: PackagePricingFields,
  sessionCount: number,
  membershipPercent: number,
): number {
  const percent = clampDiscountPercent(membershipPercent)
  if (percent < 1) return packageListSeatPrice(pkg, sessionCount)

  if (packageUsesPerSessionFees(pkg)) {
    const sessions = Math.max(1, Math.round(Number(sessionCount) || 0) || 1)
    const courtPer = packageCourtPortionPerSession(pkg)
    const clubProfit = packageClubProfitPerSession(pkg)
    const coachPer = packageCoachPortionPerSession(pkg)
    const courtAfter = applyDiscountPercent(courtPer, percent).total
    return (courtAfter + clubProfit + coachPer) * sessions
  }

  const baseList = packageListSeatPrice(pkg, sessionCount)
  const courtPart = packageCourtPortionPerSession(pkg)
  const coachPart = Math.max(0, baseList - courtPart)
  const courtAfter = applyDiscountPercent(courtPart, percent).total
  return courtAfter + coachPart
}

function defaultListSeatPrice(
  pkg: PackagePricingFields,
  sessionCount: number,
  membershipPercent = 0,
): number {
  if (membershipPercent > 0) {
    return packageListSeatPriceWithMembershipDiscount(pkg, sessionCount, membershipPercent)
  }
  return packageListSeatPrice(pkg, sessionCount)
}

export function resolveOwnerPackageSeatPrice(
  pkg: PackagePricingFields,
  player: { price?: number | null },
  sessionCount = 1,
  membershipPercent = 0,
): number {
  if (player.price === null || player.price === undefined) {
    return defaultListSeatPrice(pkg, sessionCount, membershipPercent)
  }
  if (player.price === ('' as unknown as number)) {
    return defaultListSeatPrice(pkg, sessionCount, membershipPercent)
  }
  const n = Math.round(Number(player.price))
  if (!Number.isFinite(n)) {
    return defaultListSeatPrice(pkg, sessionCount, membershipPercent)
  }
  if (n < 0) {
    throw new Error('INVALID_SEAT_PRICE')
  }
  return n
}

/**
 * Desk seat payment for owner-created package players.
 * - CASH + PAID → till paid now
 * - CASH (else) → pay at club unpaid
 * - IPG → pay-link / online pending (PENDING_ONLINE when gateway on; else CASH unpaid)
 */
export function resolveOwnerPackageSeatPayment(
  amount: number,
  player: { paymentMethod?: string | null; paymentStatus?: string | null },
): OwnerPackageSeatPayment {
  const rawMethod = String(player.paymentMethod || 'CASH').toUpperCase()
  const method: OwnerPackagePayMethod = rawMethod === 'IPG' ? 'IPG' : 'CASH'
  const wantPaid = String(player.paymentStatus || '').toUpperCase() === 'PAID'

  if (method === 'CASH') {
    if (wantPaid) {
      return {
        paymentMethod: 'CASH',
        paymentStatus: 'PAID',
        payment: {
          amount,
          method: 'CASH',
          status: 'PAID',
          provider: 'pay_at_club',
        },
        bookingStatus: 'CONFIRMED',
      }
    }
    return {
      paymentMethod: 'CASH',
      paymentStatus: 'PAY_AT_CLUB',
      payment: {
        amount,
        method: 'CASH',
        status: 'PAY_AT_CLUB',
        provider: 'pay_at_club',
      },
      bookingStatus: 'PENDING',
    }
  }

  // Pay link
  if (getPaymentsMode() === 'pay_at_club') {
    // No gateway — fall back to unpaid cash desk.
    return {
      paymentMethod: 'CASH',
      paymentStatus: 'PAY_AT_CLUB',
      payment: {
        amount,
        method: 'CASH',
        status: 'PAY_AT_CLUB',
        provider: 'pay_at_club',
      },
      bookingStatus: 'PENDING',
    }
  }

  return {
    paymentMethod: 'IPG',
    paymentStatus: 'PENDING_ONLINE',
    payment: {
      amount,
      method: 'NOT_PAID',
      status: 'PENDING_ONLINE',
      provider: resolvePaymentProvider(),
    },
    bookingStatus: 'PENDING',
  }
}
