import { beforeEach, describe, expect, it, vi } from 'vitest'

const openMatchFindUnique = vi.fn()
const openMatchUpdate = vi.fn()
const openMatchParticipantUpdate = vi.fn()
const paymentFindMany = vi.fn()
const cancelCourtBooking = vi.fn()
const refundPaymentForCancellation = vi.fn()
const clawbackOwnerForPayment = vi.fn()
const createInAppNotification = vi.fn()

vi.mock('./prisma', () => ({
  prisma: {
    openMatch: {
      findUnique: (...a: unknown[]) => openMatchFindUnique(...a),
      update: (...a: unknown[]) => openMatchUpdate(...a),
    },
    openMatchParticipant: {
      update: (...a: unknown[]) => openMatchParticipantUpdate(...a),
    },
    payment: {
      findMany: (...a: unknown[]) => paymentFindMany(...a),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
}))

vi.mock('./settlement', () => ({
  clawbackOwnerForPayment: (...a: unknown[]) => clawbackOwnerForPayment(...a),
  settleOpenMatchOnConfirm: vi.fn(),
}))
vi.mock('./notify', () => ({
  createInAppNotification: (...a: unknown[]) => createInAppNotification(...a),
}))
vi.mock('./splitPayWallet', () => ({ releaseSplitWalletDebit: vi.fn() }))
vi.mock('./openMatchClubGate', () => ({
  assertOpenMatchClubAllowed: vi.fn(),
  openMatchClubAllowlist: () => [],
  openMatchClubPrismaFilter: () => undefined,
}))
vi.mock('./cancellations', () => ({
  cancelCourtBooking: (...a: unknown[]) => cancelCourtBooking(...a),
}))
vi.mock('./refunds', () => ({
  refundPaymentForCancellation: (...a: unknown[]) => refundPaymentForCancellation(...a),
}))
vi.mock('./skillRating', () => ({
  readUserSkillForSport: vi.fn(),
  applyPostMatchSkillUpdates: vi.fn(),
}))
vi.mock('./reservations', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./reservations')>()
  return { ...actual, assertSlotBookable: vi.fn() }
})
vi.mock('./externalBookingGuard', () => ({ assertExternalBookingAllowedIfEnabled: vi.fn() }))
vi.mock('./prismaErrors', () => ({
  rethrowSlotConflict: vi.fn(),
  SlotNotAvailableError: class extends Error {},
}))

vi.stubEnv('OPEN_MATCH_ENABLED', 'true')
vi.stubEnv('NUXT_PUBLIC_OPEN_MATCH_ENABLED', 'true')

const { cancelOpenMatch, clawbackOpenMatchSettlements } = await import('./openMatches')

describe('cancelOpenMatch money harden', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    refundPaymentForCancellation.mockResolvedValue({ refunded: true })
    clawbackOwnerForPayment.mockResolvedValue({ clawed: true })
    cancelCourtBooking.mockResolvedValue({})
    openMatchUpdate.mockResolvedValue({})
    openMatchParticipantUpdate.mockResolvedValue({})
    createInAppNotification.mockResolvedValue(undefined)
    paymentFindMany.mockResolvedValue([])
  })

  it('refuses CONFIRMED cancel without allowConfirmedCancel', async () => {
    openMatchFindUnique.mockResolvedValue({
      id: 'om-1',
      status: 'CONFIRMED',
      paymentMode: 'SPLIT_ONLINE',
      hostUserId: 'host',
      bookingId: 'b1',
      slotId: 's1',
      club: { id: 'c1', slug: 'club' },
      participants: [],
      booking: { userId: 'host', payment: null },
      slot: { date: '2099-06-01', startTime: '18:00' },
    })

    await expect(cancelOpenMatch({
      openMatchId: 'om-1',
      reason: 'ops_cancel',
    })).rejects.toMatchObject({ statusMessage: 'OPEN_MATCH_NOT_CANCELLABLE' })
    expect(cancelCourtBooking).not.toHaveBeenCalled()
  })

  it('clawbacks booking-free settlement rows on SPLIT cancel', async () => {
    openMatchFindUnique.mockResolvedValue({
      id: 'om-1',
      status: 'FULL',
      paymentMode: 'SPLIT_ONLINE',
      hostUserId: 'host',
      bookingId: 'b1',
      slotId: 's1',
      club: { id: 'c1', slug: 'club' },
      participants: [
        {
          id: 'part-1',
          userId: 'u1',
          paymentId: 'share-1',
          payment: { status: 'PAID', amount: 100_000 },
        },
      ],
      booking: {
        userId: 'host',
        payment: {
          id: 'book-pay',
          status: 'PAID',
          metadataJson: JSON.stringify({ openMatchSettlement: true, openMatchId: 'om-1' }),
        },
      },
      slot: { date: '2099-06-01', startTime: '18:00' },
    })
    paymentFindMany.mockResolvedValue([
      {
        id: 'settle-free',
        status: 'PAID',
        idempotencyKey: 'open-match-settle:om-1',
        metadataJson: JSON.stringify({ openMatchSettlement: true, openMatchId: 'om-1' }),
      },
      {
        id: 'book-pay',
        status: 'PAID',
        idempotencyKey: null,
        metadataJson: JSON.stringify({ openMatchSettlement: true, openMatchId: 'om-1' }),
      },
    ])

    const result = await cancelOpenMatch({ openMatchId: 'om-1', reason: 'host_left', actorUserId: 'host' })
    expect(result).toEqual(expect.objectContaining({ cancelled: true }))
    expect(clawbackOwnerForPayment).toHaveBeenCalledWith('settle-free')
    expect(clawbackOwnerForPayment).toHaveBeenCalledWith('book-pay')
    expect(cancelCourtBooking).toHaveBeenCalledWith(expect.objectContaining({
      moneyOutcome: 'zero_refund',
    }))
  })
})

describe('clawbackOpenMatchSettlements', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    clawbackOwnerForPayment.mockResolvedValue({ clawed: true })
  })

  it('collects settlement by idempotency key and openMatchSettlement meta', async () => {
    paymentFindMany.mockResolvedValue([
      {
        id: 'a',
        status: 'PAID',
        idempotencyKey: 'open-match-settle:om-x',
        metadataJson: '{}',
      },
      {
        id: 'b',
        status: 'PAID',
        idempotencyKey: 'other',
        metadataJson: JSON.stringify({ openMatchSettlement: true, openMatchId: 'om-x' }),
      },
      {
        id: 'c',
        status: 'PAID',
        idempotencyKey: 'noise',
        metadataJson: JSON.stringify({ openMatchId: 'om-x' }),
      },
    ])

    const result = await clawbackOpenMatchSettlements('om-x', 'b1')
    expect(result.paymentIds.sort()).toEqual(['a', 'b'])
    expect(clawbackOwnerForPayment).toHaveBeenCalledTimes(2)
  })
})
