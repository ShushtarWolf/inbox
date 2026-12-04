import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const findManyBookings = vi.fn()
const updateManyBooking = vi.fn()
const updateManyPayment = vi.fn()
const transaction = vi.fn()

vi.mock('./prisma', () => ({
  prisma: {
    packageBooking: {
      findMany: (...args: unknown[]) => findManyBookings(...args),
      updateMany: (...args: unknown[]) => updateManyBooking(...args),
    },
    payment: {
      updateMany: (...args: unknown[]) => updateManyPayment(...args),
    },
    $transaction: (...args: unknown[]) => transaction(...args),
  },
}))

vi.mock('./refunds', () => ({
  refundPaymentForCancellation: vi.fn(),
}))

vi.mock('./slots', () => ({
  formatHour: (h: number) => `${String(h).padStart(2, '0')}:00`,
  hourEnd: (h: number) => `${String(h + 1).padStart(2, '0')}:00`,
  addMinutes: () => '00:00',
  ensureSlotsForDate: vi.fn(),
}))

vi.mock('./seasonSlots', () => ({
  datesForWeekdaysInRange: () => [],
  hourFromTime: () => 0,
}))

vi.stubGlobal('createError', (input: { statusCode: number; statusMessage: string }) => {
  const err = new Error(input.statusMessage) as Error & { statusCode: number }
  err.statusCode = input.statusCode
  return err
})

import { expireStalePendingPackageBookings } from './packages'

describe('expireStalePendingPackageBookings', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    transaction.mockImplementation(async (fn: (tx: {
      packageBooking: { updateMany: typeof updateManyBooking }
      payment: { updateMany: typeof updateManyPayment }
    }) => unknown) => fn({
      packageBooking: { updateMany: updateManyBooking },
      payment: { updateMany: updateManyPayment },
    }))
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('cancels stale online PENDING seats and marks payment FAILED', async () => {
    findManyBookings.mockResolvedValue([
      {
        id: 'pb-1',
        payment: { id: 'pay-1', status: 'PENDING_ONLINE' },
      },
    ])
    updateManyBooking.mockResolvedValue({ count: 1 })
    updateManyPayment.mockResolvedValue({ count: 1 })

    const now = new Date('2026-08-30T12:00:00Z')
    const result = await expireStalePendingPackageBookings(now)

    expect(result).toEqual({ expired: 1, scanned: 1 })
    expect(updateManyBooking).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'pb-1',
          status: 'PENDING',
          paymentStatus: { in: ['PENDING_ONLINE', 'FAILED'] },
        }),
        data: expect.objectContaining({
          status: 'CANCELLED',
          cancelledAt: now,
          paymentStatus: 'FAILED',
        }),
      }),
    )
    expect(updateManyPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'pay-1', status: { in: ['PENDING_ONLINE', 'FAILED'] } },
        data: { status: 'FAILED' },
      }),
    )
  })

  it('regression: skips expiry when seat or payment no longer pending (concurrent PAID)', async () => {
    findManyBookings.mockResolvedValue([
      {
        id: 'pb-race',
        payment: { id: 'pay-race', status: 'PENDING_ONLINE' },
      },
    ])
    updateManyBooking.mockResolvedValue({ count: 0 })

    const result = await expireStalePendingPackageBookings(new Date('2026-08-30T12:00:00Z'))

    expect(result).toEqual({ expired: 0, scanned: 1 })
    expect(updateManyPayment).not.toHaveBeenCalled()
  })

  it('returns zero when nothing is stale', async () => {
    findManyBookings.mockResolvedValue([])
    const result = await expireStalePendingPackageBookings()
    expect(result).toEqual({ expired: 0, scanned: 0 })
    expect(transaction).not.toHaveBeenCalled()
  })
})
