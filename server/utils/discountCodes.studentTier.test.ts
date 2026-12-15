import { describe, expect, it, vi } from 'vitest'

vi.stubGlobal('createError', (input: { statusCode: number; statusMessage: string }) => {
  const err = new Error(input.statusMessage) as Error & { statusCode: number }
  err.statusCode = input.statusCode
  return err
})

const findBestActiveMembership = vi.fn()

vi.mock('./discountMemberships', () => ({
  findBestActiveMembership: (...args: unknown[]) => findBestActiveMembership(...args),
}))

vi.stubGlobal('prisma', {
  discountCode: { findUnique: vi.fn() },
})

import { resolveDiscountForBooking } from './discountCodes'

describe('resolveDiscountForBooking student tier membership', () => {
  it('applies 50% club-university membership at booking', async () => {
    findBestActiveMembership.mockResolvedValueOnce({
      id: 'mem-club',
      percent: 50,
      labelFa: 'کارت دانشجویی دانشگاه علم و صنعت',
      labelEn: null,
    })

    const resolved = await resolveDiscountForBooking({
      clubId: 'club-1',
      userId: 'user-1',
      courtSubtotal: 1_000_000,
      nonCourtSubtotal: 0,
    })

    expect(resolved).toMatchObject({
      percent: 50,
      discountAmount: 500_000,
      total: 500_000,
      kind: 'membership',
    })
  })

  it('applies 30% other-universities membership at booking', async () => {
    findBestActiveMembership.mockResolvedValueOnce({
      id: 'mem-other',
      percent: 30,
      labelFa: 'کارت دانشجویی سایر دانشگاه‌ها',
      labelEn: null,
    })

    const resolved = await resolveDiscountForBooking({
      clubId: 'club-1',
      userId: 'user-1',
      courtSubtotal: 1_000_000,
      nonCourtSubtotal: 80_000,
    })

    expect(resolved).toMatchObject({
      percent: 30,
      discountAmount: 300_000,
      total: 780_000,
      subtotal: 1_080_000,
    })
  })
})