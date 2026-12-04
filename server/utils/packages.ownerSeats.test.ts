import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const findFirstPkg = vi.fn()
const countActivePackageSeats = vi.fn()
const findFirstBooking = vi.fn()
const createBooking = vi.fn()
const createPayment = vi.fn()
const lockRaw = vi.fn()
const ensureAthlete = vi.fn()
const transaction = vi.fn()

vi.mock('./prisma', () => ({
  prisma: {
    $transaction: (...args: unknown[]) => transaction(...args),
    $queryRaw: (...args: unknown[]) => lockRaw(...args),
    packageDraft: {
      findFirst: (...args: unknown[]) => findFirstPkg(...args),
    },
    packageBooking: {
      findFirst: (...args: unknown[]) => findFirstBooking(...args),
      create: (...args: unknown[]) => createBooking(...args),
      count: vi.fn(),
    },
    packagePlayer: {
      count: vi.fn(),
    },
  },
}))

vi.mock('./phoneAuth', () => ({
  ensureAthleteUserForOwnerDesk: (...args: unknown[]) => ensureAthlete(...args),
}))

vi.mock('./receipt', () => ({
  receiptUrlForPackageBooking: (id: string) => `https://inboxs.ir/p/${id}`,
}))

vi.stubGlobal('createError', (input: { statusCode: number; statusMessage: string }) => {
  const err = new Error(input.statusMessage) as Error & { statusCode: number }
  err.statusCode = input.statusCode
  return err
})

vi.stubEnv('PAYMENTS_MODE', 'test')

import { createOwnerPackageSeats } from './packages'

describe('createOwnerPackageSeats', () => {
  const tx = {
    $queryRaw: lockRaw,
    packageDraft: { findFirst: findFirstPkg },
    packageBooking: {
      findFirst: findFirstBooking,
      create: createBooking,
      count: vi.fn().mockResolvedValue(0),
    },
    packagePlayer: { count: vi.fn().mockResolvedValue(0) },
    payment: { create: createPayment },
  }

  beforeEach(() => {
    vi.clearAllMocks()
    lockRaw.mockResolvedValue([{ id: 'pkg-1' }])
    transaction.mockImplementation(async (fn: (inner: typeof tx) => unknown) => fn(tx))
    findFirstPkg.mockResolvedValue({
      id: 'pkg-1',
      clubId: 'club-1',
      status: 'OPEN',
      capacity: 8,
      price: 800_000,
      discount: 0,
      daysJson: '[]',
      timesJson: null,
    })
    countActivePackageSeats.mockResolvedValue(2)
    findFirstBooking.mockResolvedValue(null)
    ensureAthlete.mockResolvedValue({ id: 'athlete-1' })
    createBooking.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: 'pb-new',
      ...data,
    }))
    createPayment.mockResolvedValue({ id: 'pay-new' })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.stubEnv('PAYMENTS_MODE', 'test')
  })

  it('creates cash-paid seat as CONFIRMED without pay URL', async () => {
    const results = await createOwnerPackageSeats({
      packageId: 'pkg-1',
      clubId: 'club-1',
      players: [{
        guestName: 'علی',
        guestMobile: '09121234567',
        price: 500_000,
        paymentMethod: 'CASH',
        paymentStatus: 'PAID',
        seatKind: 'STUDENT',
      }],
    })

    expect(results).toHaveLength(1)
    expect(results[0]).toMatchObject({
      price: 500_000,
      paymentMethod: 'CASH',
      paymentStatus: 'PAID',
      seatKind: 'STUDENT',
      payUrl: null,
    })
    expect(createBooking).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          price: 500_000,
          seatKind: 'STUDENT',
          status: 'CONFIRMED',
          paymentStatus: 'PAID',
        }),
      }),
    )
    expect(createPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          method: 'CASH',
          status: 'PAID',
          amount: 500_000,
        }),
      }),
    )
  })

  it('creates IPG seat as PENDING with pay link', async () => {
    const results = await createOwnerPackageSeats({
      packageId: 'pkg-1',
      clubId: 'club-1',
      players: [{
        guestName: 'سارا',
        guestMobile: '09123334455',
        paymentMethod: 'IPG',
        seatKind: 'OPEN',
      }],
    })

    expect(results[0]?.payUrl).toBe('https://inboxs.ir/p/pb-new')
    expect(createBooking).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          price: 800_000,
          status: 'PENDING',
          paymentStatus: 'PENDING_ONLINE',
        }),
      }),
    )
  })

  it('rejects when capacity would be exceeded', async () => {
    tx.packageBooking.count = vi.fn().mockResolvedValue(8)
    tx.packagePlayer.count = vi.fn().mockResolvedValue(0)
    findFirstPkg.mockResolvedValueOnce({
      id: 'pkg-1',
      clubId: 'club-1',
      status: 'OPEN',
      capacity: 8,
      price: 800_000,
      discount: 0,
      daysJson: '[]',
      timesJson: null,
    })
    await expect(createOwnerPackageSeats({
      packageId: 'pkg-1',
      clubId: 'club-1',
      players: [{ guestName: 'x', guestMobile: '09120000001' }],
    })).rejects.toMatchObject({ message: 'Package is full' })
  })
})