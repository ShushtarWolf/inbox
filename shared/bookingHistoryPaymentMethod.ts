/**
 * Resolve payment method for read-only history UI (owner/coach/athlete lists).
 * Matches owner finance: Payment.method wins, then Booking.paymentMethod.
 */
export function resolveBookingHistoryPayMethod(input: {
  payment?: { method?: string | null } | null
  paymentMethod?: string | null
  bookingPaymentMethod?: string | null
}): string | null {
  const paymentMethod = input.payment?.method
  if (paymentMethod) return paymentMethod
  return input.paymentMethod ?? input.bookingPaymentMethod ?? null
}

export type HistoryPayMethodI18nKey =
  | 'athlete.paymentMethodIpg'
  | 'athlete.paymentMethodCash'
  | 'athlete.paymentMethodWallet'
  | 'athlete.paymentMethodUnpaid'

/** Map resolved method enum to athlete.* i18n key (FA labels shared across desks). */
export function historyPayMethodLabelKey(method: string | null | undefined): HistoryPayMethodI18nKey {
  if (method === 'IPG') return 'athlete.paymentMethodIpg'
  if (method === 'CASH') return 'athlete.paymentMethodCash'
  if (method === 'PAID') return 'athlete.paymentMethodWallet'
  return 'athlete.paymentMethodUnpaid'
}

export function historyPayMethodBadgeClass(method: string | null | undefined): string {
  if (method === 'IPG') return 'canva-finance-method-badge-ipg'
  if (method === 'CASH') return 'canva-finance-method-badge-cash'
  if (method === 'PAID') return 'canva-finance-method-badge-wallet'
  return 'canva-finance-method-badge-unpaid'
}