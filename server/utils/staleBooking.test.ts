import { describe, expect, it } from 'vitest'
import {
  isDetachedCancelledPayment,
  resolvePaymentClubId,
} from './staleBooking'

describe('isDetachedCancelledPayment', () => {
  it('flags historical detached payments', () => {
    expect(isDetachedCancelledPayment({ bookingId: null, metadataJson: '{"detachedFromBookingId":"b1"}' })).toBe(true)
    expect(isDetachedCancelledPayment({ bookingId: 'b2', metadataJson: '{"detachedFromBookingId":"b1"}' })).toBe(false)
  })
})

describe('resolvePaymentClubId', () => {
  it('prefers live booking FK over metadata', () => {
    expect(resolvePaymentClubId({
      booking: { slot: { court: { clubId: 'live' } } },
      metadataJson: '{"detachedClubId":"meta"}',
    })).toBe('live')
  })

  it('falls back to detachedClubId when booking is gone', () => {
    expect(resolvePaymentClubId({
      booking: null,
      metadataJson: '{"detachedClubId":"club-detached"}',
    })).toBe('club-detached')
  })
})