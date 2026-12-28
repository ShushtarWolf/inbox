import { beforeEach, describe, expect, it, vi } from 'vitest'

const paymentFindUnique = vi.fn()
const paymentUpdateMany = vi.fn()
const releaseSplitWalletDebit = vi.fn()

const participantUpdateMany = vi.fn()

vi.mock('./prisma', () => ({
  prisma: {
    payment: {
      findUnique: (...a: unknown[]) => paymentFindUnique(...a),
      updateMany: (...a: unknown[]) => paymentUpdateMany(...a),
    },
    openMatchParticipant: {
      updateMany: (...a: unknown[]) => participantUpdateMany(...a),
    },
  },
}))

vi.mock('./splitPayWallet', () => ({
  releaseSplitWalletDebit: (...a: unknown[]) => releaseSplitWalletDebit(...a),
}))

vi.mock('./openMatchClubGate', () => ({
  assertOpenMatchClubAllowed: vi.fn(),
  openMatchClubAllowlist: () => [],
  openMatchClubPrismaFilter: () => undefined,
}))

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

const { abandonOpenMatchUnpaidShare } = await import('./openMatches')

describe('abandonOpenMatchUnpaidShare', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    releaseSplitWalletDebit.mockResolvedValue(undefined)
  })

  it('fails PENDING_ONLINE open_match share and releases split wallet debit', async () => {
    paymentFindUnique.mockResolvedValue({
      id: 'pay-1',
      purpose: 'open_match',
      status: 'PENDING_ONLINE',
      metadataJson: null,
      gatewayRef: null,
    })
    paymentUpdateMany.mockResolvedValue({ count: 1 })
    participantUpdateMany.mockResolvedValue({ count: 1 })

    const result = await abandonOpenMatchUnpaidShare('pay-1', 'open_match_leave')
    expect(result.abandoned).toBe(true)
    expect(participantUpdateMany).toHaveBeenCalled()
    expect(paymentUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'FAILED',
          metadataJson: expect.stringContaining('open_match_leave'),
        }),
      }),
    )
    expect(releaseSplitWalletDebit).toHaveBeenCalledWith('pay-1', expect.anything())
  })

  it('does not touch PAID shares', async () => {
    paymentFindUnique.mockResolvedValue({
      id: 'pay-1',
      purpose: 'open_match',
      status: 'PAID',
      metadataJson: null,
    })
    const result = await abandonOpenMatchUnpaidShare('pay-1', 'open_match_leave')
    expect(result.abandoned).toBe(false)
    expect(paymentUpdateMany).not.toHaveBeenCalled()
  })
})
