import { beforeEach, describe, expect, it, vi } from 'vitest'

const tx = {
  slot: { updateMany: vi.fn(), update: vi.fn() },
  booking: { update: vi.fn() },
  reservationEvent: { create: vi.fn() },
}

const state = vi.hoisted(() => ({
  booking: {
    id: 'b-cancelled',
    userId: 'u1',
    status: 'CANCELLED' as string,
    slotId: 'slot-old',
    slot: {
      date: '2099-06-01',
      startTime: '10:00',
      court: { club: { id: 'club-1', rescheduleWindowHours: 24, bookingHorizonDays: 14 } },
    },
  },
  targetSlot: {
    id: 'slot-new',
    displayStatus: 'FREE',
    date: '2099-06-08',
    startTime: '10:00',
    bookings: [],
    court: { club: { id: 'club-1', rescheduleWindowHours: 24, bookingHorizonDays: 14 } },
  },
}))

vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
vi.stubGlobal('getRouterParam', () => 'b-cancelled')
vi.stubGlobal('readBody', async () => ({ slotId: 'slot-new' }))
vi.stubGlobal('requireUser', async () => ({ id: 'u1' }))
vi.stubGlobal('createError', (opts: { statusCode?: number; statusMessage?: string }) => {
  const err = new Error(opts.statusMessage || 'error') as Error & { statusCode?: number; statusMessage?: string }
  err.statusCode = opts.statusCode
  err.statusMessage = opts.statusMessage
  return err
})
vi.stubGlobal('prisma', {
  booking: {
    findFirst: vi.fn(async () => state.booking),
  },
  slot: {
    findUnique: vi.fn(async () => state.targetSlot),
  },
  $transaction: vi.fn(),
})
vi.mock('../../../utils/reservations', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/reservations')>()
  return {
    ...actual,
    canManageReservation: () => true,
    assertSlotBookable: vi.fn(),
  }
})

describe('bookings/[id]/reschedule.patch', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    state.booking.status = 'CANCELLED'
    ;(globalThis as { prisma: { $transaction: ReturnType<typeof vi.fn> } }).prisma.$transaction.mockReset()
  })

  it('rejects reschedule when source booking is cancelled (regression)', async () => {
    const { default: handler } = await import('./reschedule.patch')
    await expect(
      handler({} as never),
    ).rejects.toMatchObject({
      statusCode: 409,
      statusMessage: 'Cannot reschedule a cancelled booking',
    })
    expect((globalThis as { prisma: { $transaction: ReturnType<typeof vi.fn> } }).prisma.$transaction).not.toHaveBeenCalled()
  })

  it('preserves active booking reschedule path (transaction runs)', async () => {
    state.booking.status = 'CONFIRMED'
    ;(globalThis as { prisma: { $transaction: ReturnType<typeof vi.fn> } }).prisma.$transaction.mockImplementation(
      async (fn: (t: typeof tx) => Promise<void>) => {
        tx.slot.updateMany.mockResolvedValue({ count: 1 })
        await fn(tx)
      },
    )
    const { default: handler } = await import('./reschedule.patch')
    const result = await handler({} as never)
    expect(result).toEqual({ ok: true })
    expect(tx.slot.updateMany).toHaveBeenCalled()
  })
})