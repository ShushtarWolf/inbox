import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { bookingTrackingCode } from './bookingTrackingCode'

describe('bookingTrackingCode (client-safe)', () => {
  it('matches node crypto output for sample booking ids', () => {
    for (const id of ['booking-1', 'cm123abc', 'coachSession:xyz', 'packageBooking:abc']) {
      const fromNode = (() => {
        const n = parseInt(
          createHash('sha256').update(`track:${id}`).digest('hex').slice(0, 8),
          16,
        )
        return String(1_000_000 + (n % 9_000_000))
      })()
      expect(bookingTrackingCode(id)).toBe(fromNode)
    }
  })

  it('returns stable 7-digit strings', () => {
    expect(bookingTrackingCode('booking-1')).toMatch(/^\d{7}$/)
    expect(bookingTrackingCode('booking-1')).toBe(bookingTrackingCode('booking-1'))
    expect(bookingTrackingCode('booking-2')).not.toBe(bookingTrackingCode('booking-1'))
  })
})