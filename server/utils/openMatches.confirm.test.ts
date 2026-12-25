import { beforeEach, describe, expect, it, vi } from 'vitest'

const openMatchFindUnique = vi.fn()
const openMatchUpdate = vi.fn()
const bookingUpdate = vi.fn()
const settleOpenMatchOnConfirm = vi.fn()
const createInAppNotification = vi.fn()

vi.mock('./prisma', () => ({
  prisma: {
    openMatch: {
      findUnique: (...a: unknown[]) => openMatchFindUnique(...a),
      update: (...a: unknown[]) => openMatchUpdate(...a),
    },
    booking: {
      update: (...a: unknown[]) => bookingUpdate(...a),
    },
  },
}))

vi.mock('./settlement', () => ({
  clawbackOwnerForPayment: vi.fn(),
  settleOpenMatchOnConfirm: (...a: unknown[]) => settleOpenMatchOnConfirm(...a),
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
vi.mock('./cancellations', () => ({ cancelCourtBooking: vi.fn() }))
vi.mock('./refunds', () => ({ refundPaymentForCancellation: vi.fn() }))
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

const { maybeConfirmOpenMatch } = await import('./openMatches')

describe('maybeConfirmOpenMatch', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    settleOpenMatchOnConfirm.mockResolvedValue({ settled: true })
    createInAppNotification.mockResolvedValue(undefined)
    openMatchUpdate.mockResolvedValue({})
    bookingUpdate.mockResolvedValue({})
  })

  it('does not confirm SPLIT when roster is short of maxPlayers', async () => {
    openMatchFindUnique.mockResolvedValue({
      id: 'om-1',
      status: 'OPEN',
      paymentMode: 'SPLIT_ONLINE',
      minPlayers: 4,
      maxPlayers: 4,
      slotTotalPrice: 400_000,
      bookingId: 'b1',
      participants: [
        { shareAmount: 100_000, paymentId: 'p1', payment: { status: 'PAID', amount: 100_000 }, userId: 'u1' },
        { shareAmount: 100_000, paymentId: 'p2', payment: { status: 'PAID', amount: 100_000 }, userId: 'u2' },
      ],
      booking: { payment: null, paymentStatus: 'PENDING_ONLINE' },
    })

    const result = await maybeConfirmOpenMatch('om-1')
    expect(result).toBeNull()
    expect(openMatchUpdate).not.toHaveBeenCalled()
    expect(settleOpenMatchOnConfirm).not.toHaveBeenCalled()
  })

  it('does not confirm SPLIT when a joined share is unpaid', async () => {
    openMatchFindUnique.mockResolvedValue({
      id: 'om-1',
      status: 'FULL',
      paymentMode: 'SPLIT_ONLINE',
      minPlayers: 2,
      maxPlayers: 2,
      slotTotalPrice: 200_000,
      bookingId: 'b1',
      participants: [
        { shareAmount: 100_000, paymentId: 'p1', payment: { status: 'PAID', amount: 100_000 }, userId: 'u1' },
        { shareAmount: 100_000, paymentId: 'p2', payment: { status: 'PENDING_ONLINE', amount: 100_000 }, userId: 'u2' },
      ],
      booking: { payment: null, paymentStatus: 'PENDING_ONLINE' },
    })

    expect(await maybeConfirmOpenMatch('om-1')).toBeNull()
    expect(settleOpenMatchOnConfirm).not.toHaveBeenCalled()
  })

  it('confirms SPLIT when full roster is PAID and settles club once', async () => {
    const confirmed = { id: 'om-1', status: 'CONFIRMED' }
    openMatchFindUnique
      .mockResolvedValueOnce({
        id: 'om-1',
        status: 'FULL',
        paymentMode: 'SPLIT_ONLINE',
        minPlayers: 2,
        maxPlayers: 2,
        slotTotalPrice: 200_000,
        bookingId: 'b1',
        participants: [
          { shareAmount: 100_000, paymentId: 'p1', payment: { status: 'PAID', amount: 100_000 }, userId: 'u1' },
          { shareAmount: 100_000, paymentId: 'p2', payment: { status: 'PAID', amount: 100_000 }, userId: 'u2' },
        ],
        booking: { payment: null, paymentStatus: 'PENDING_ONLINE' },
      })
      .mockResolvedValueOnce(confirmed)

    const result = await maybeConfirmOpenMatch('om-1')
    expect(bookingUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: { paymentStatus: 'PAID' },
    }))
    expect(openMatchUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: { status: 'CONFIRMED' },
    }))
    expect(settleOpenMatchOnConfirm).toHaveBeenCalledWith('om-1', expect.anything(), { allowPreConfirm: true })
    expect(result).toEqual(confirmed)
  })

  it('does not confirm when club settle fails', async () => {
    openMatchFindUnique.mockResolvedValue({
      id: 'om-1',
      status: 'FULL',
      paymentMode: 'SPLIT_ONLINE',
      minPlayers: 2,
      maxPlayers: 2,
      slotTotalPrice: 200_000,
      bookingId: 'b1',
      participants: [
        { shareAmount: 100_000, paymentId: 'p1', payment: { status: 'PAID', amount: 100_000 }, userId: 'u1' },
        { shareAmount: 100_000, paymentId: 'p2', payment: { status: 'PAID', amount: 100_000 }, userId: 'u2' },
      ],
      booking: { payment: null, paymentStatus: 'PENDING_ONLINE' },
    })
    settleOpenMatchOnConfirm.mockResolvedValue({ settled: false, reason: 'booking_payment_busy' })

    expect(await maybeConfirmOpenMatch('om-1')).toBeNull()
    expect(openMatchUpdate).not.toHaveBeenCalled()
  })

  it('does not confirm SPLIT when paid share sum !== slotTotalPrice', async () => {
    openMatchFindUnique.mockResolvedValue({
      id: 'om-1',
      status: 'FULL',
      paymentMode: 'SPLIT_ONLINE',
      minPlayers: 2,
      maxPlayers: 2,
      slotTotalPrice: 200_000,
      bookingId: 'b1',
      participants: [
        { shareAmount: 100_000, paymentId: 'p1', payment: { status: 'PAID', amount: 90_000 }, userId: 'u1' },
        { shareAmount: 100_000, paymentId: 'p2', payment: { status: 'PAID', amount: 100_000 }, userId: 'u2' },
      ],
      booking: { payment: null, paymentStatus: 'PENDING_ONLINE' },
    })

    expect(await maybeConfirmOpenMatch('om-1')).toBeNull()
    expect(settleOpenMatchOnConfirm).not.toHaveBeenCalled()
    expect(openMatchUpdate).not.toHaveBeenCalled()
  })
})
