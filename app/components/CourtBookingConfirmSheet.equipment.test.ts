import { describe, expect, it } from 'vitest'
import { sumEquipmentPricesForSessions } from '../../server/utils/bookingTotal'

/**
 * CourtBookingConfirmSheet multiplies RENTAL equipment by props.slots.length (same rule).
 */
describe('CourtBookingConfirmSheet equipment pricing (IB-94)', () => {
  const rental = { id: 'r', price: 50_000, category: 'RENTAL' as const, quantity: 1 }
  const sell = { id: 's', price: 120_000, category: 'SELL' as const, quantity: 1 }

  it('charges rental per selected hour and sell once for two-hour basket', () => {
    expect(sumEquipmentPricesForSessions([rental], 2)).toBe(100_000)
    expect(sumEquipmentPricesForSessions([rental, sell], 2)).toBe(220_000)
  })
})