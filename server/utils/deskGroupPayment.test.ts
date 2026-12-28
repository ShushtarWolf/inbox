import { beforeEach, describe, expect, it, vi } from 'vitest'

const paymentFind = vi.fn()
const paymentUpdate = vi.fn()
const transaction = vi.fn()

vi.mock('./prisma', () => ({
  prisma: {
    payment: {
      findUnique: (...args: unknown[]) => paymentFind(...args),
      update: (...args: unknown[]) => paymentUpdate(...args),
    },
    $transaction: (ops: unknown) => transaction(ops),
  },
}))

import { initDeskGroupPrimary, linkDeskGroupSibling, isDeskGroupFirstHour } from './deskGroupPayment'

beforeEach(() => {
  vi.clearAllMocks()
  paymentUpdate.mockResolvedValue({})
  transaction.mockImplementation(async (ops: unknown) => {
    if (Array.isArray(ops)) {
      for (const op of ops) await op
    }
    return ops
  })
})

describe('deskGroupPayment', () => {
  it('detects first hour of a multi-hour desk group', () => {
    expect(isDeskGroupFirstHour(3, undefined)).toBe(true)
    expect(isDeskGroupFirstHour(1, undefined)).toBe(false)
    expect(isDeskGroupFirstHour(3, 'primary-1')).toBe(false)
  })

  it('links sibling: primary total increases, sibling amount 0', async () => {
    paymentFind
      .mockResolvedValueOnce({
        bookingId: 'b1',
        amount: 400_000,
        metadataJson: JSON.stringify({ groupPrimaryBookingId: 'b1', groupSiblingBookingIds: [] }),
      })
      .mockResolvedValueOnce({
        bookingId: 'b2',
        amount: 400_000,
        metadataJson: null,
      })

    await linkDeskGroupSibling({
      primaryBookingId: 'b1',
      siblingBookingId: 'b2',
      sessionPrice: 350_000,
      combineAmount: true,
    })

    expect(transaction).toHaveBeenCalled()
    const updates = paymentUpdate.mock.calls.map((c) => c[0]) as Array<{ where: { bookingId: string }, data: { amount?: number } }>
    const sibling = updates.find((u) => u.where.bookingId === 'b2')
    const primary = updates.find((u) => u.where.bookingId === 'b1')
    expect(sibling?.data.amount).toBe(0)
    expect(primary?.data.amount).toBe(750_000)
  })

  it('initDeskGroupPrimary stamps group primary metadata', async () => {
    paymentFind.mockResolvedValue({ bookingId: 'b1', amount: 100, metadataJson: null })
    await initDeskGroupPrimary('b1', 100)
    expect(paymentUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { bookingId: 'b1' },
    }))
  })
})