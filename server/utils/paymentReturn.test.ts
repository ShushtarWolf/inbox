import { describe, expect, it } from 'vitest'
import { parseReceiptToken, signReceiptToken } from '#shared/receiptToken.ts'
import { paymentReturnPath } from './paymentReturn'

describe('paymentReturnPath', () => {
  const secret = 'receipt-test-secret-at-least-32-chars'

  it('preserves a valid saved receipt token for booking payments', () => {
    const token = signReceiptToken('booking-1', secret)
    expect(paymentReturnPath({ bookingId: 'booking-1', metadataJson: JSON.stringify({ receiptToken: token }) }, 'success', secret))
      .toBe(`/r/${encodeURIComponent(token)}?payment=success`)
  })

  it('recreates a receipt token from bookingId when metadata is missing', () => {
    const path = paymentReturnPath({ bookingId: 'booking-2', metadataJson: null }, 'success', secret)
    const token = path.match(/^\/r\/([^?]+)\?payment=success$/)?.[1]
    expect(token).toBeTruthy()
    expect(parseReceiptToken(decodeURIComponent(token || ''), secret)).toBe('booking-2')
  })

  it('falls back to bookingId for malformed or invalid saved tokens', () => {
    const path = paymentReturnPath({ bookingId: 'booking-3', metadataJson: '{bad json' }, 'cancelled', secret)
    const token = path.match(/^\/r\/([^?]+)\?payment=cancelled$/)?.[1]
    expect(parseReceiptToken(decodeURIComponent(token || ''), secret)).toBe('booking-3')
  })

  it('keeps top-up and competition payments on their own pages', () => {
    expect(paymentReturnPath({ purpose: 'topup', bookingId: 'booking-4' }, 'success', secret))
      .toBe('/athlete/wallet?payment=success')
    expect(paymentReturnPath({ purpose: 'competition', bookingId: 'booking-4' }, 'error', secret))
      .toBe('/athlete/competitions?payment=error')
  })

  it('returns coach and package payments to the matching booking-history item', () => {
    expect(paymentReturnPath({ coachSessionId: 'coach-session-1' }, 'success', secret))
      .toBe('/athlete/bookings?payment=success&coachSession=coach-session-1')
    expect(paymentReturnPath({ packageBookingId: 'package-booking-1' }, 'success', secret))
      .toBe('/athlete/bookings?payment=success&packageBooking=package-booking-1')
  })

  it('does not request the receipt secret for top-up or competition returns', () => {
    const secretUnavailable = () => { throw new Error('receipt secret should not be read') }
    expect(paymentReturnPath({ purpose: 'topup' }, 'success', secretUnavailable))
      .toBe('/athlete/wallet?payment=success')
    expect(paymentReturnPath({ purpose: 'competition' }, 'cancelled', secretUnavailable))
      .toBe('/athlete/competitions?payment=cancelled')
  })

  it('uses the bookings page only when the payment has no receipt token or bookingId', () => {
    expect(paymentReturnPath({}, 'error', secret)).toBe('/athlete/bookings?payment=error')
  })
})
