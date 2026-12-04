import { beforeEach, describe, expect, it, vi } from 'vitest'

const paymentFindUnique = vi.fn()
const participantFindFirst = vi.fn()
const participantUpdate = vi.fn()
const participantCount = vi.fn()
const openMatchUpdate = vi.fn()
const cancelOpenMatch = vi.fn()

vi.stubGlobal('prisma', {
  payment: {
    findUnique: (...a: unknown[]) => paymentFindUnique(...a),
  },
  openMatchParticipant: {
    findFirst: (...a: unknown[]) => participantFindFirst(...a),
    update: (...a: unknown[]) => participantUpdate(...a),
    count: (...a: unknown[]) => participantCount(...a),
  },
  openMatch: {
    update: (...a: unknown[]) => openMatchUpdate(...a),
  },
  booking: { findUnique: vi.fn(), update: vi.fn() },
})

vi.mock('./openMatches', () => ({
  cancelOpenMatch: (...a: unknown[]) => cancelOpenMatch(...a),
  confirmOpenMatchShareFromPayment: vi.fn(),
  syncOpenMatchHostBookingOnPayment: vi.fn(),
}))

vi.mock('./splitPayWallet', () => ({
  promoteSplitPayAmountOnPaid: vi.fn(),
  releaseSplitWalletDebit: vi.fn(),
}))
vi.mock('./onlinePaymentHold', () => ({ promoteOnlineHoldOnPaid: vi.fn() }))
vi.mock('./contactSync', () => ({ syncClubContactForBooking: vi.fn() }))
vi.mock('./bookingNotify', () => ({
  clubNotifyName: vi.fn(),
  courtNotifyName: vi.fn(),
  notifyBookingPaid: vi.fn(),
  notifyOwnerBookingPaid: vi.fn(),
  ownerNotifyPhone: vi.fn(),
  personNotifyName: vi.fn(),
}))
vi.mock('./adminNotify', () => ({ notifyAdminWalletTopUp: vi.fn() }))
vi.mock('./wallet', () => ({ creditWalletForTopUpPayment: vi.fn() }))
vi.mock('./settlement', () => ({ creditOwnerForPaidPayment: vi.fn() }))
vi.mock('./moneyJobs', () => ({
  enqueueMoneyJobsForPaidPayment: vi.fn(),
  markMoneyJobsDoneForPaidPayment: vi.fn(),
}))
vi.mock('./competitions', () => ({
  confirmEntryFromPayment: vi.fn(),
  findCompetitionLatePayTarget: vi.fn(),
}))
vi.mock('./payments/service', () => ({ getPaymentService: () => ({ confirm: vi.fn() }) }))
vi.mock('./refunds', () => ({ refundPaymentForCancellation: vi.fn() }))

const { syncPaymentToParent } = await import('./paymentSync')

describe('syncPaymentToParent — open_match host fail', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    cancelOpenMatch.mockResolvedValue({ cancelled: true })
    participantUpdate.mockResolvedValue({})
  })

  it('cancels SPLIT match when host share fails', async () => {
    paymentFindUnique.mockResolvedValue({
      id: 'pay-host',
      purpose: 'open_match',
      status: 'FAILED',
      method: 'IPG',
      bookingId: null,
      coachSessionId: null,
      packageBookingId: null,
      metadataJson: null,
    })
    participantFindFirst.mockResolvedValue({
      id: 'part-host',
      openMatchId: 'om-1',
      userId: 'host',
      isHost: true,
      openMatch: {
        id: 'om-1',
        status: 'OPEN',
        maxPlayers: 4,
        minPlayers: 4,
        hostUserId: 'host',
        paymentMode: 'SPLIT_ONLINE',
      },
    })

    await syncPaymentToParent('pay-host')

    expect(participantUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'LEFT', paymentId: null }),
    }))
    expect(cancelOpenMatch).toHaveBeenCalledWith({
      openMatchId: 'om-1',
      reason: 'open_match_host_share_failed',
    })
  })

  it('leaves joiner fail as seat LEFT without cancelling the match', async () => {
    paymentFindUnique.mockResolvedValue({
      id: 'pay-j',
      purpose: 'open_match',
      status: 'FAILED',
      method: 'IPG',
      bookingId: null,
      coachSessionId: null,
      packageBookingId: null,
      metadataJson: null,
    })
    participantFindFirst.mockResolvedValue({
      id: 'part-j',
      openMatchId: 'om-1',
      userId: 'joiner',
      isHost: false,
      openMatch: {
        id: 'om-1',
        status: 'OPEN',
        maxPlayers: 4,
        minPlayers: 4,
        hostUserId: 'host',
        paymentMode: 'SPLIT_ONLINE',
      },
    })
    participantCount.mockResolvedValue(1)

    await syncPaymentToParent('pay-j')

    expect(cancelOpenMatch).not.toHaveBeenCalled()
    expect(participantUpdate).toHaveBeenCalled()
  })
})
