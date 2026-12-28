import { beforeEach, describe, expect, it, vi } from 'vitest'

const openMatchFindUnique = vi.fn()
const slotFindUnique = vi.fn()
const peerUpsert = vi.fn()
const openMatchUpdate = vi.fn()
const historyFindMany = vi.fn()
const skillFindMany = vi.fn()
const peerFindMany = vi.fn()
const applyPostMatchSkillUpdates = vi.fn()
const $transaction = vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({
  openMatchPeerRating: { upsert: (...a: unknown[]) => peerUpsert(...a) },
  openMatch: { update: (...a: unknown[]) => openMatchUpdate(...a) },
}))

vi.mock('./prisma', () => ({
  prisma: {
    openMatch: {
      findUnique: (...a: unknown[]) => openMatchFindUnique(...a),
      update: (...a: unknown[]) => openMatchUpdate(...a),
    },
    slot: { findUnique: (...a: unknown[]) => slotFindUnique(...a) },
    openMatchPeerRating: {
      upsert: (...a: unknown[]) => peerUpsert(...a),
      findMany: (...a: unknown[]) => peerFindMany(...a),
    },
    skillRatingHistory: {
      findMany: (...a: unknown[]) => historyFindMany(...a),
    },
    userSportSkillRating: {
      findMany: (...a: unknown[]) => skillFindMany(...a),
    },
    $transaction: (...a: unknown[]) => $transaction(...a),
  },
}))

vi.mock('./skillRating', () => ({
  readUserSkillForSport: vi.fn(),
  applyPostMatchSkillUpdates: (...a: unknown[]) => applyPostMatchSkillUpdates(...a),
}))
vi.mock('./openMatchClubGate', () => ({
  assertOpenMatchClubAllowed: vi.fn(),
  openMatchClubAllowlist: () => [],
  openMatchClubPrismaFilter: () => undefined,
}))
vi.mock('./settlement', () => ({
  clawbackOwnerForPayment: vi.fn(),
  settleOpenMatchOnConfirm: vi.fn(),
}))
vi.mock('./splitPayWallet', () => ({ releaseSplitWalletDebit: vi.fn() }))
vi.mock('./cancellations', () => ({ cancelCourtBooking: vi.fn() }))
vi.mock('./refunds', () => ({ refundPaymentForCancellation: vi.fn() }))
vi.mock('./notify', () => ({ createInAppNotification: vi.fn() }))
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

const { submitOpenMatchPeerRatings } = await import('./openMatches')

describe('submitOpenMatchPeerRatings skill idempotency', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    applyPostMatchSkillUpdates.mockResolvedValue(undefined)
    peerUpsert.mockResolvedValue({})
    openMatchFindUnique.mockResolvedValue({
      id: 'om-1',
      status: 'COMPLETED',
      sportId: 'sport-1',
      matchType: 'FRIENDLY',
      club: { id: 'c1', slug: 'club' },
      participants: [
        { userId: 'u1', status: 'JOINED' },
        { userId: 'u2', status: 'JOINED' },
      ],
    })
    peerFindMany.mockResolvedValue([
      { toUserId: 'u2', perceivedLevel: 4, fairPlayScore: 5 },
    ])
    skillFindMany.mockResolvedValue([
      { userId: 'u1', rating: 3 },
      { userId: 'u2', rating: 3.5 },
    ])
  })

  it('waits for every joiner to rate before applying skill Elo', async () => {
    historyFindMany.mockResolvedValue([])
    peerFindMany.mockResolvedValue([
      { fromUserId: 'u1', toUserId: 'u2', perceivedLevel: 4, fairPlayScore: 5 },
    ])
    const first = await submitOpenMatchPeerRatings({
      openMatchId: 'om-1',
      fromUserId: 'u1',
      ratings: [{ toUserId: 'u2', perceivedLevel: 4, fairPlayScore: 5 }],
    })
    expect(first.skillUpdated).toBe(false)
    expect(first.awaitingAllRaters).toBe(true)
    expect(applyPostMatchSkillUpdates).not.toHaveBeenCalled()

    peerFindMany.mockResolvedValue([
      { fromUserId: 'u1', toUserId: 'u2', perceivedLevel: 4, fairPlayScore: 5 },
      { fromUserId: 'u2', toUserId: 'u1', perceivedLevel: 3, fairPlayScore: 4 },
    ])
    const whenComplete = await submitOpenMatchPeerRatings({
      openMatchId: 'om-1',
      fromUserId: 'u2',
      ratings: [{ toUserId: 'u1', perceivedLevel: 3, fairPlayScore: 4 }],
    })
    expect(whenComplete.skillUpdated).toBe(true)
    expect(applyPostMatchSkillUpdates).toHaveBeenCalledWith(expect.objectContaining({
      userOutcomes: expect.arrayContaining([
        expect.objectContaining({ userId: 'u1' }),
        expect.objectContaining({ userId: 'u2' }),
      ]),
    }))

    applyPostMatchSkillUpdates.mockClear()
    historyFindMany.mockResolvedValue([
      { userSportSkillRating: { userId: 'u1' } },
      { userSportSkillRating: { userId: 'u2' } },
    ])
    const again = await submitOpenMatchPeerRatings({
      openMatchId: 'om-1',
      fromUserId: 'u1',
      ratings: [{ toUserId: 'u2', perceivedLevel: 4, fairPlayScore: 5 }],
    })
    expect(again.skillUpdated).toBe(false)
    expect(applyPostMatchSkillUpdates).not.toHaveBeenCalled()
  })

  it('clamps perceived level into 1..7', async () => {
    historyFindMany.mockResolvedValue([
      { userSportSkillRating: { userId: 'u1' } },
      { userSportSkillRating: { userId: 'u2' } },
    ])
    await submitOpenMatchPeerRatings({
      openMatchId: 'om-1',
      fromUserId: 'u1',
      ratings: [{ toUserId: 'u2', perceivedLevel: 99, fairPlayScore: 0 }],
    })
    expect(peerUpsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ perceivedLevel: 7, fairPlayScore: 1 }),
    }))
  })
})
