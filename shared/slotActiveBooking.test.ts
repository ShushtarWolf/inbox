import { readFileSync } from 'node:fs'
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

  it.each(['owner', 'admin'])('imports the helper in the %s calendar', (role) => {
    const source = readFileSync(new URL(`../app/pages/${role}/calendar.vue`, import.meta.url), 'utf8')
    expect(source).toMatch(/import\s*\{[^}]*\bslotActiveBooking\b[^}]*\}\s*from\s*['"]#shared\/slotActiveBooking(?:\.ts)?['"]/)
  })

  it('treats cancelled-only slots as open for occupancy when FREE', () => {
    const slot = { bookings: [{ id: 'c1', status: 'CANCELLED' }] }
    expect(isSlotOpenForOccupancy('FREE', slot)).toBe(true)
    expect(activeSlotBooking(slot.bookings)).toBeNull()
  })
})