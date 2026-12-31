/**
 * Resolve payment method for read-only history UI (owner/coach/athlete lists).
 * Matches owner finance: Payment.method wins, then Booking.paymentMethod.
 * Returns only settled channel enums — NOT_PAID / missing / unknown → null (no misleading badge).
 */
export type KnownHistoryPayMethod = 'IPG' | 'CASH' | 'PAID'

export function resolveBookingHistoryPayMethod(input: {
  payment?: { method?: string | null } | null
  paymentMethod?: string | null
  bookingPaymentMethod?: string | null
}): KnownHistoryPayMethod | null {
  const candidates = [
    input.payment?.method,
    input.paymentMethod,
    input.bookingPaymentMethod,
  ]
  for (const raw of candidates) {
    if (raw === 'IPG' || raw === 'CASH' || raw === 'PAID') return raw
  }
  return null
}

export type HistoryPayMethodI18nKey =
  | 'athlete.paymentMethodIpg'
  | 'athlete.paymentMethodCash'
  | 'athlete.paymentMethodWallet'

/** Map resolved method enum to athlete.* i18n key (FA labels shared across desks). */
export function historyPayMethodLabelKey(method: KnownHistoryPayMethod): HistoryPayMethodI18nKey {
  if (method === 'IPG') return 'athlete.paymentMethodIpg'
  if (method === 'CASH') return 'athlete.paymentMethodCash'
  return 'athlete.paymentMethodWallet'
}

export function historyPayMethodBadgeClass(method: KnownHistoryPayMethod): string {
  if (method === 'IPG') return 'canva-finance-method-badge-ipg'
  if (method === 'CASH') return 'canva-finance-method-badge-cash'
  return 'canva-finance-method-badge-wallet'
}