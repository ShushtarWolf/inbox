import { parseReceiptToken, signReceiptToken } from '#shared/receiptToken.ts'

type PaymentReturn = {
  purpose?: string | null
  metadataJson?: string | null
  bookingId?: string | null
  coachSessionId?: string | null
  packageBookingId?: string | null
}

export function paymentReturnPath(
  payment: PaymentReturn | null | undefined,
  outcome: 'success' | 'cancelled' | 'error',
  secret: string | (() => string),
) {
  if (payment?.purpose === 'topup') {
    return `/athlete/wallet?payment=${outcome}`
  }
  if (payment?.purpose === 'competition') {
    return `/athlete/competitions?payment=${outcome}`
  }
  if (payment?.purpose === 'open_match') {
    let openMatchId = ''
    if (payment.metadataJson) {
      try {
        const meta = JSON.parse(payment.metadataJson) as { openMatchId?: string }
        if (typeof meta.openMatchId === 'string') openMatchId = meta.openMatchId.trim()
      }
      catch { /* ignore */ }
    }
    if (openMatchId) {
      return `/athlete/open-match/${encodeURIComponent(openMatchId)}?payment=${outcome}`
    }
    return `/athlete/open-match?payment=${outcome}`
  }
  const signingSecret = typeof secret === 'function' ? secret() : secret
  if (payment?.coachSessionId) {
    if (outcome === 'success') {
      const token = signReceiptToken(`coachSession:${payment.coachSessionId}`, signingSecret)
      return `/r/${encodeURIComponent(token)}?payment=${outcome}`
    }
    return `/athlete/bookings?payment=${outcome}&coachSession=${encodeURIComponent(payment.coachSessionId)}`
  }
  if (payment?.packageBookingId) {
    if (outcome === 'success') {
      const token = signReceiptToken(`packageBooking:${payment.packageBookingId}`, signingSecret)
      return `/r/${encodeURIComponent(token)}?payment=${outcome}`
    }
    return `/athlete/bookings?payment=${outcome}&packageBooking=${encodeURIComponent(payment.packageBookingId)}`
  }

  let receiptToken = ''
  if (payment?.metadataJson) {
    try {
      const meta = JSON.parse(payment.metadataJson) as { receiptToken?: unknown }
      if (typeof meta.receiptToken === 'string') receiptToken = meta.receiptToken.trim()
    }
    catch {
      // Older or malformed payment metadata may not contain a receipt token.
    }
  }

  // Keep a valid existing token (including a season's primary booking token).
  if (receiptToken && parseReceiptToken(receiptToken, signingSecret)) {
    return `/r/${encodeURIComponent(receiptToken)}?payment=${outcome}`
  }

  // Booking payments created before receipt tokens were persisted still have bookingId.
  if (payment?.bookingId) {
    const token = signReceiptToken(payment.bookingId, signingSecret)
    return `/r/${encodeURIComponent(token)}?payment=${outcome}`
  }

  return `/athlete/bookings?payment=${outcome}`
}
