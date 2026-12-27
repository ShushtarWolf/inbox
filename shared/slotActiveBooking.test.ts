import { describe, expect, it } from 'vitest'
import { activeSlotBooking, isSlotOpenForOccupancy, slotActiveBooking } from './slotActiveBooking.ts'

describe('slotActiveBooking', () => {
  it('returns non-cancelled booking from bookings array', () => {
    const slot = {
      bookings: [
        { id: 'c1', status: 'CANCELLED' },
        { id: 'a1', status: 'CONFIRMED' },
      ],
    }
    expect(slotActiveBooking(slot)?.id).toBe('a1')
  })

  it('picks first active booking when multiple live rows exist (overlap data does not throw)', () => {
    const slot = {
      bookings: [
        { id: 'b1', status: 'CONFIRMED' },
        { id: 'b2', status: 'CONFIRMED' },
      ],
    }
    expect(slotActiveBooking(slot)?.id).toBe('b1')
    expect(() => slotActiveBooking(slot)).not.toThrow()
  })

  it('treats cancelled-only slots as open for occupancy when FREE', () => {
    const slot = { bookings: [{ id: 'c1', status: 'CANCELLED' }] }
    expect(isSlotOpenForOccupancy('FREE', slot)).toBe(true)
    expect(activeSlotBooking(slot.bookings)).toBeNull()
  })
})