import { describe, expect, it, vi } from 'vitest'

vi.stubGlobal('createError', (input: { statusCode: number; statusMessage: string }) => {
  const err = new Error(input.statusMessage) as Error & { statusCode: number }
  err.statusCode = input.statusCode
  return err
})

const findUnique = vi.fn()
const findMany = vi.fn()

vi.mock('./discountMemberships', () => ({
  findBestActiveMembership: vi.fn(async () => null),
}))

vi.stubGlobal('prisma', {
  discountCode: {
    findUnique: (...args: unknown[]) => findUnique(...args),
  },
  discountMembership: {
    findMany: (...args: unknown[]) => findMany(...args),
  },
})

import { resolveDiscountForBooking } from './discountCodes'

describe('resolveDiscountForBooking court-only base', () => {
  it('applies promo percent to court subtotal only', async () => {
    findUnique.mockResolvedValueOnce({
      id: 'dc-1',
      code: 'COURT20',
      percent: 20,
      labelFa: null,
      labelEn: null,
      active: true,
      clubId: 'club-1',
      boundUserId: null,
      startsAt: null,
      endsAt: null,
      maxRedemptions: null,
      redemptionCount: 0,
    })

    const resolved = await resolveDiscountForBooking({
      code: 'court20',
      clubId: 'club-1',
      courtSubtotal: 500_000,
      nonCourtSubtotal: 80_000,
    })

    expect(resolved).toMatchObject({
      discountAmount: 100_000,
      total: 480_000,
      subtotal: 580_000,
    })
  })
})