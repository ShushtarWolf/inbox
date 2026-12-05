import { getPaymentsMode, resolvePaymentProvider, type PaymentProvider } from './payments.ts'

export type OwnerPackagePayMethod = 'IPG' | 'CASH'

/** Owner desk: دانشجو (STUDENT) or آزاد (OPEN). */
export type PackageSeatKind = 'OPEN' | 'STUDENT'

export type OwnerPackagePlayerInput = {
  guestName?: string | null
  guestMobile?: string | null
  /** Seat price; omit/null → class list price (package.price − package.discount). */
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

/** Class list price after the package-wide discount (not per-seat overrides). */
export function packageListSeatPrice(pkg: { price: number; discount?: number | null }): number {
  return Math.max(0, Math.round(Number(pkg.price) || 0) - Math.max(0, Math.round(Number(pkg.discount) || 0)))
}

export function resolveOwnerPackageSeatPrice(
  pkg: { price: number; discount?: number | null },
  player: { price?: number | null },
): number {
  if (player.price === null || player.price === undefined) {
    return packageListSeatPrice(pkg)
  }
  // Cleared number inputs become '' — treat as omit (list price), not free.
  if (player.price === ('' as unknown as number)) {
    return packageListSeatPrice(pkg)
  }
  const n = Math.round(Number(player.price))
  if (!Number.isFinite(n)) {
    return packageListSeatPrice(pkg)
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
