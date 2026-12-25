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

  it('treats cancelled-only slots as open for occupancy when FREE', () => {
    const slot = { bookings: [{ id: 'c1', status: 'CANCELLED' }] }
    expect(isSlotOpenForOccupancy('FREE', slot)).toBe(true)
    expect(activeSlotBooking(slot.bookings)).toBeNull()
  })
})