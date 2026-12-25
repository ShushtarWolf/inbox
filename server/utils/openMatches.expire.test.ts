import { beforeEach, describe, expect, it, vi } from 'vitest'

const openMatchFindMany = vi.fn()
const openMatchFindUnique = vi.fn()
const cancelOpenMatch = vi.fn()
const maybeConfirmOpenMatch = vi.fn()
const settleOpenMatchOnConfirm = vi.fn()

vi.mock('./prisma', () => ({
  prisma: {
    openMatch: {
      findMany: (...a: unknown[]) => openMatchFindMany(...a),
      findUnique: (...a: unknown[]) => openMatchFindUnique(...a),
    },
    payment: { findUnique: vi.fn() },
  },
}))

vi.mock('./settlement', () => ({
  clawbackOwnerForPayment: vi.fn(),
  settleOpenMatchOnConfirm: (...a: unknown[]) => settleOpenMatchOnConfirm(...a),
}))

// expireUnfilledOpenMatches imports cancel/maybeConfirm from same module — test via rewired behavior
// by importing after mocks and stubbing isOpenMatchEnabled through env.
vi.mock('./openMatchClubGate', () => ({
  assertOpenMatchClubAllowed: vi.fn(),
  openMatchClubAllowlist: () => [],
  openMatchClubPrismaFilter: () => undefined,
}))
vi.mock('./splitPayWallet', () => ({ releaseSplitWalletDebit: vi.fn() }))
vi.mock('./cancellations', () => ({ cancelCourtBooking: vi.fn() }))
vi.mock('./refunds', () => ({ refundPaymentForCancellation: vi.fn() }))
vi.mock('./skillRating', () => ({
  readUserSkillForSport: vi.fn(),
  applyPostMatchSkillUpdates: vi.fn(),
}))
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

const openMatches = await import('./openMatches')

describe('expireUnfilledOpenMatches', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    settleOpenMatchOnConfirm.mockResolvedValue({ settled: true })
  })

  it('queries both HOST_PAYS and SPLIT after fillCutoff (not SPLIT-only)', async () => {
    openMatchFindMany
      .mockResolvedValueOnce([]) // cutoff candidates
      .mockResolvedValueOnce([]) // confirmed settle retry
    await openMatches.expireUnfilledOpenMatches(new Date('2099-01-01T12:00:00+03:30'))
    expect(openMatchFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        status: { in: ['OPEN', 'FULL'] },
        fillCutoffAt: expect.objectContaining({ lte: expect.any(Date) }),
      }),
    }))
    // Must NOT restrict paymentMode to SPLIT_ONLINE on the expire candidate query.
    const firstWhere = openMatchFindMany.mock.calls[0]?.[0]?.where
    expect(firstWhere?.paymentMode).toBeUndefined()
  })
})
