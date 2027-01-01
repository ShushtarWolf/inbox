import { describe, expect, it } from 'vitest'
import {
  bookingCancelSourceLabelKey,
  cancelEventExpiredOnlineHold,
  deriveBookingCancelSource,
  isOwnerDeskCancellationReason,
} from './bookingCancelSource.ts'
import { ONLINE_HOLD_EXPIRED_FAIL_REASON } from './onlinePaymentHold.ts'

describe('deriveBookingCancelSource', () => {
  it('returns unknown when booking is not cancelled', () => {
    expect(deriveBookingCancelSource({ status: 'CONFIRMED' })).toBe('unknown')
  })

  it('classifies owner calendar CUSTOMER_REQUEST as club (not customer)', () => {
    const kind = deriveBookingCancelSource({
      status: 'CANCELLED',
      cancellationReason: 'CUSTOMER_REQUEST',
      payment: { status: 'REFUNDED', method: 'IPG' },
    })
    expect(kind).toBe('owner')
    expect(bookingCancelSourceLabelKey(kind)).toBe('booking.cancelSource.owner')
    expect(isOwnerDeskCancellationReason('CUSTOMER_REQUEST')).toBe(true)
  })

  it('uses neutral label when desk reason contradicts athlete actor', () => {
    expect(deriveBookingCancelSource({
      status: 'CANCELLED',
      cancellationReason: 'CUSTOMER_REQUEST',
      cancelEvent: { actorRole: 'ATHLETE' },
    })).toBe('unknown')
  })

  it('classifies owner desk NO_PAYMENT without hold expiry as owner', () => {
    expect(deriveBookingCancelSource({
      status: 'CANCELLED',
      cancellationReason: 'NO_PAYMENT',
      payment: { status: 'FAILED' },
    })).toBe('owner')
  })

  it('classifies owner-cancel prefix', () => {
    expect(deriveBookingCancelSource({
      status: 'CANCELLED',
      cancellationReason: 'owner-cancel-series',
    })).toBe('owner')
  })

  it('classifies athlete-cancel', () => {
    expect(deriveBookingCancelSource({
      status: 'CANCELLED',
      cancellationReason: 'athlete-cancel',
    })).toBe('athlete')
  })

  it('classifies admin-cancel', () => {
    expect(deriveBookingCancelSource({
      status: 'CANCELLED',
      cancellationReason: 'admin-cancel-coach-session',
    })).toBe('admin')
  })

  it('classifies cron hold release via NO_PAYMENT + expiredOnlineHold event', () => {
    expect(deriveBookingCancelSource({
      status: 'CANCELLED',
      cancellationReason: 'NO_PAYMENT',
      paymentStatus: 'FAILED',
      cancelEvent: {
        metadataJson: JSON.stringify({ reason: 'NO_PAYMENT', expiredOnlineHold: true }),
      },
    })).toBe('system_unpaid_hold')
  })

  it('classifies hold expiry from payment failReason without event flag', () => {
    expect(deriveBookingCancelSource({
      status: 'CANCELLED',
      cancellationReason: 'NO_PAYMENT',
      payment: {
        status: 'FAILED',
        metadataJson: JSON.stringify({ failReason: ONLINE_HOLD_EXPIRED_FAIL_REASON }),
      },
    })).toBe('system_unpaid_hold')
  })

  it('uses actor role when reason is opaque', () => {
    expect(deriveBookingCancelSource({
      status: 'CANCELLED',
      cancellationReason: '',
      cancelEvent: { actorUserId: 'u1', actorRole: 'CLUB_ADMIN' },
    })).toBe('owner')
  })

  it('maps label keys for each kind', () => {
    expect(bookingCancelSourceLabelKey('owner')).toBe('booking.cancelSource.owner')
    expect(bookingCancelSourceLabelKey('system_unpaid_hold')).toBe('booking.cancelSource.systemUnpaidHold')
  })
})

describe('cancelEventExpiredOnlineHold', () => {
  it('reads expiredOnlineHold from metadata', () => {
    expect(cancelEventExpiredOnlineHold({
      metadataJson: JSON.stringify({ expiredOnlineHold: true }),
    })).toBe(true)
    expect(cancelEventExpiredOnlineHold({ metadataJson: '{}' })).toBe(false)
  })
})