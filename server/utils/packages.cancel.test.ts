import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const cancelPackageBooking = vi.fn()
const packageDraftFindFirst = vi.fn()
const packageBookingFindMany = vi.fn()
const packageBookingUpdate = vi.fn()
const packageDraftUpdate = vi.fn()
const transaction = vi.fn()
const queryRaw = vi.fn()
const slotUpdate = vi.fn()
const bookingFindMany = vi.fn()
const bookingUpdate = vi.fn()

vi.mock('./cancellations', () => ({
  cancelPackageBooking: (...args: unknown[]) => cancelPackageBooking(...args),
}))

vi.mock('./prisma', () => ({
  prisma: {
    packageDraft: {
      findFirst: (...args: unknown[]) => packageDraftFindFirst(...args),
      update: (...args: unknown[]) => packageDraftUpdate(...args),
    },
    packageBooking: {
      findMany: (...args: unknown[]) => packageBookingFindMany(...args),
      update: (...args: unknown[]) => packageBookingUpdate(...args),
    },
    slot: {
      update: (...args: unknown[]) => slotUpdate(...args),
    },
    booking: {
      findMany: (...args: unknown[]) => bookingFindMany(...args),
      update: (...args: unknown[]) => bookingUpdate(...args),
    },
    $transaction: (...args: unknown[]) => transaction(...args),
    $queryRaw: (...args: unknown[]) => queryRaw(...args),
  },
}))

vi.stubGlobal('createError', (input: { statusCode: number; statusMessage: string }) => {
  const err = new Error(input.statusMessage) as Error & { statusCode: number }
  err.statusCode = input.statusCode
  return err
})

import { cancelPackageDraft } from './packages'

describe('cancelPackageDraft', () => {
  const pkg = { id: 'pkg-1', clubId: 'club-1', status: 'OPEN' }

  beforeEach(() => {
    vi.clearAllMocks()
    transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => {
      const tx = {
        $queryRaw: queryRaw,
        packageDraft: {
          findFirst: packageDraftFindFirst,
          update: packageDraftUpdate,
        },
        slot: { update: slotUpdate },
        booking: { findMany: bookingFindMany, update: bookingUpdate },
      }
      return fn(tx)
    })
    queryRaw.mockResolvedValue([{ id: 'pkg-1' }])
    bookingFindMany.mockResolvedValue([])
    packageDraftUpdate.mockImplementation(async ({ data }: { data: { status: string } }) => ({
      ...pkg,
      ...data,
    }))
    cancelPackageBooking.mockResolvedValue({ ok: true, refund: { refunded: true } })
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('cancels paid seats via cancelPackageBooking then marks draft cancelled', async () => {
    packageDraftFindFirst
      .mockResolvedValueOnce(pkg)
      .mockResolvedValueOnce(pkg)
    packageBookingFindMany.mockResolvedValue([
      {
        id: 'seat-paid',
        athleteId: 'athlete-1',
        status: 'CONFIRMED',
        payment: { id: 'pay-1', userId: 'athlete-1' },
      },
      {
        id: 'seat-unpaid',
        athleteId: 'athlete-2',
        status: 'PENDING',
        payment: { id: 'pay-2', userId: 'athlete-2' },
      },
    ])

    const result = await cancelPackageDraft({
      packageId: 'pkg-1',
      clubId: 'club-1',
      actorUserId: 'owner-1',
    })

    expect(cancelPackageBooking).toHaveBeenCalledTimes(2)
    expect(cancelPackageBooking).toHaveBeenCalledWith(
      expect.objectContaining({
        packageBookingId: 'seat-paid',
        paymentId: 'pay-1',
        userId: 'athlete-1',
        reason: 'owner_package_cancel',
        moneyOutcome: 'full_wallet_refund',
        actorUserId: 'owner-1',
      }),
    )
    expect(cancelPackageBooking).toHaveBeenCalledWith(
      expect.objectContaining({
        packageBookingId: 'seat-unpaid',
        paymentId: 'pay-2',
        userId: 'athlete-2',
      }),
    )
    expect(packageDraftUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'pkg-1' },
        data: { status: 'CANCELLED' },
      }),
    )
    expect(result.status).toBe('CANCELLED')
  })

  it('does not mark draft cancelled when seat cancel/refund fails', async () => {
    packageDraftFindFirst.mockResolvedValueOnce(pkg)
    packageBookingFindMany.mockResolvedValue([
      {
        id: 'seat-paid',
        athleteId: 'athlete-1',
        status: 'CONFIRMED',
        payment: { id: 'pay-1', userId: 'athlete-1' },
      },
    ])
    cancelPackageBooking.mockRejectedValueOnce(new Error('refund down'))

    await expect(
      cancelPackageDraft({ packageId: 'pkg-1', clubId: 'club-1', actorUserId: 'owner-1' }),
    ).rejects.toThrow('refund down')

    expect(packageDraftUpdate).not.toHaveBeenCalled()
    expect(transaction).not.toHaveBeenCalled()
  })

  it('returns early when package already cancelled', async () => {
    packageDraftFindFirst.mockResolvedValueOnce({ ...pkg, status: 'CANCELLED' })
    const result = await cancelPackageDraft({ packageId: 'pkg-1', clubId: 'club-1' })
    expect(result.status).toBe('CANCELLED')
    expect(cancelPackageBooking).not.toHaveBeenCalled()
  })
})
