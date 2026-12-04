import { beforeEach, describe, expect, it, vi } from 'vitest'

const callOrder: string[] = []

const previewResult = {
  willCreateCount: 1,
  willCreate: [{ date: '2099-01-06', startTime: '18:00', courtId: 'c1' }],
  conflicts: [],
  skippedCount: 0,
}

vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
vi.stubGlobal('readBody', async () => ({
  clubId: 'club-1',
  courtId: 'c1',
  startDate: '2099-01-01',
  finishDate: '2099-01-31',
  startTime: '18:00',
}))
vi.stubGlobal('requireUser', async () => ({ id: 'u1' }))
vi.stubGlobal('createError', (opts: { statusCode?: number; statusMessage?: string }) => {
  const err = new Error(opts.statusMessage || 'error') as Error & { statusCode?: number; statusMessage?: string }
  err.statusCode = opts.statusCode
  err.statusMessage = opts.statusMessage
  return err
})
vi.stubGlobal('assertAthleteSeasonEnabled', () => {})
vi.stubGlobal('prisma', {
  club: { findFirst: vi.fn(async () => ({ id: 'club-1' })) },
  user: { findUniqueOrThrow: vi.fn(async () => ({ phone: '09120000000', name: 'A', nameFamily: 'B' })) },
  booking: { findUniqueOrThrow: vi.fn(async () => ({ paymentStatus: 'PAY_AT_CLUB' })) },
})
vi.mock('../../utils/requireOnlinePayments', () => ({ requireOnlinePaymentsForAthlete: () => {} }))
vi.mock('../../utils/assertAthleteNoCashConfirm', () => ({ assertAthleteDidNotConfirmCash: () => {} }))
vi.mock('../../utils/athleteSeasonGate', () => ({ assertAthleteSeasonEnabled: () => {} }))
vi.mock('../../utils/onlinePaymentHold', () => ({
  releaseExpiredOnlinePaymentHolds: vi.fn(async () => {
    callOrder.push('release')
  }),
}))
vi.mock('../../utils/athleteSeasonPreview', () => ({
  previewAthleteWeeklySeason: vi.fn(async () => {
    callOrder.push('preview')
    return previewResult
  }),
}))
vi.mock('../../utils/seasonReserve', () => ({
  createSeasonSessions: vi.fn(async () => ({
    primaryBookingId: 'book-1',
    bookingIds: ['book-1'],
    totalAmount: 1000,
    seasonBookingId: 'season-1',
    slotsCreated: 1,
    slotsSkipped: 0,
    conflicts: [],
  })),
}))
vi.mock('../../utils/receipt', () => ({ bookingTrackingCode: () => 'TRK1' }))

describe('bookings/season.post hold release ordering', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    callOrder.length = 0
    vi.resetModules()
  })

  it('releases expired holds before season preview (regression)', async () => {
    const { default: handler } = await import('./season.post')
    await handler({} as never)
    expect(callOrder).toEqual(['release', 'preview'])
  })
})