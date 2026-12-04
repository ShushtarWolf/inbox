import { beforeEach, describe, expect, it, vi } from 'vitest'

const findFirst = vi.fn()
const findUnique = vi.fn()
const confirm = vi.fn()
const refundPaymentForCancellation = vi.fn()
const runPaidSteps = vi.fn()

vi.stubGlobal('prisma', {
  payment: {
    findFirst: (...args: unknown[]) => findFirst(...args),
    findUnique: (...args: unknown[]) => findUnique(...args),
  },
  booking: {
    findUnique: vi.fn(),
  },
})

vi.mock('./payments/service', () => ({
  getPaymentService: () => ({ confirm: (...args: unknown[]) => confirm(...args) }),
}))

vi.mock('./refunds', () => ({
  refundPaymentForCancellation: (...args: unknown[]) => refundPaymentForCancellation(...args),
}))

vi.mock('./wallet', () => ({
  creditWalletForTopUpPayment: vi.fn(),
}))

vi.mock('./settlement', () => ({
  creditOwnerForPaidPayment: vi.fn(),
}))

vi.mock('./moneyJobs', () => ({
  enqueueMoneyJobsForPaidPayment: vi.fn().mockResolvedValue({ enqueued: 0 }),
  markMoneyJobsDoneForPaidPayment: vi.fn(),
}))

vi.mock('./splitPayWallet', () => ({
  promoteSplitPayAmountOnPaid: vi.fn(),
  releaseSplitWalletDebit: vi.fn(),
}))

vi.mock('./competitions', () => ({
  findCompetitionLatePayTarget: vi.fn().mockResolvedValue(null),
  confirmEntryFromPayment: vi.fn(),
}))

vi.mock('./openMatches', () => ({
  confirmOpenMatchShareFromPayment: vi.fn(),
  syncOpenMatchHostBookingOnPayment: vi.fn(),
}))

vi.mock('./onlinePaymentHold', () => ({ promoteOnlineHoldOnPaid: vi.fn() }))
vi.mock('./contactSync', () => ({ syncClubContactForBooking: vi.fn() }))
vi.mock('./bookingNotify', () => ({
  clubNotifyName: vi.fn(),
  notifyBookingPaid: vi.fn(),
  notifyOwnerBookingPaid: vi.fn(),
  ownerNotifyPhone: vi.fn(),
}))
vi.mock('./adminNotify', () => ({ notifyAdminWalletTopUp: vi.fn() }))

import { confirmPaymentAndSync } from './paymentSync'
import { creditOwnerForPaidPayment } from './settlement'

describe('confirmPaymentAndSync cancel during provider verify', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    refundPaymentForCancellation.mockResolvedValue({ refunded: true, amount: 100_000 })
  })

  it('regression: refunds when booking cancelled after snapshot but before PAID bookkeeping', async () => {
    findFirst.mockResolvedValue({
      id: 'pay-race',
      amount: 100_000,
      status: 'PENDING_ONLINE',
      provider: 'sep',
      providerRef: 'INBrace',
      userId: 'user-1',
      purpose: 'booking',
      booking: { id: 'b-race', status: 'CONFIRMED', userId: 'user-1' },
    })
    confirm.mockResolvedValue({
      id: 'pay-race',
      amount: 100_000,
      status: 'PAID',
      provider: 'sep',
      providerRef: 'INBrace',
    })
    findUnique.mockImplementation(async (args: { include?: unknown }) => {
      if (args?.include) {
        return {
          id: 'pay-race',
          status: 'PAID',
          userId: 'user-1',
          booking: { id: 'b-race', status: 'CANCELLED', userId: 'user-1' },
          packageBooking: null,
        }
      }
      return {
        id: 'pay-race',
        status: 'REFUNDED',
        provider: 'sep',
        providerRef: 'INBrace',
      }
    })

    const result = await confirmPaymentAndSync('INBrace', 'sep', { refNum: '9' })

    expect(refundPaymentForCancellation).toHaveBeenCalledWith({
      paymentId: 'pay-race',
      userId: 'user-1',
      reason: 'Late pay after cancelled hold',
      bookingId: 'b-race',
    })
    expect(creditOwnerForPaidPayment).not.toHaveBeenCalled()
    expect(result.status).toBe('REFUNDED')
    expect(runPaidSteps).not.toHaveBeenCalled()
  })

  it('preservation: active booking still runs normal PAID path', async () => {
    findFirst.mockResolvedValue({
      id: 'pay-ok',
      amount: 50_000,
      status: 'PENDING_ONLINE',
      provider: 'sep',
      providerRef: 'INBok',
      userId: 'user-2',
      purpose: 'booking',
      booking: { id: 'b-ok', status: 'CONFIRMED', userId: 'user-2' },
    })
    confirm.mockResolvedValue({
      id: 'pay-ok',
      status: 'PAID',
      provider: 'sep',
      providerRef: 'INBok',
      amount: 50_000,
    })
    findUnique.mockImplementation(async (args: { include?: unknown; where?: { id: string } }) => {
      if (args?.include) {
        return {
          id: 'pay-ok',
          status: 'PAID',
          userId: 'user-2',
          booking: { id: 'b-ok', status: 'CONFIRMED', userId: 'user-2' },
          packageBooking: null,
        }
      }
      return { id: 'pay-ok', status: 'PAID', provider: 'sep', providerRef: 'INBok', amount: 50_000 }
    })

    await confirmPaymentAndSync('INBok', 'sep')

    expect(refundPaymentForCancellation).not.toHaveBeenCalled()
  })
})