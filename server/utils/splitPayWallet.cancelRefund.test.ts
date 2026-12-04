import { beforeEach, describe, expect, it, vi } from 'vitest'

const creditWallet = vi.fn()
const findUniquePayment = vi.fn()
const updatePayment = vi.fn()
const queryRaw = vi.fn()
const findBooking = vi.fn()

vi.mock('./wallet', () => ({
  creditWallet: (...args: unknown[]) => creditWallet(...args),
}))

vi.mock('./prisma', () => ({
  prisma: {
    payment: {
      findUnique: (...args: unknown[]) => findUniquePayment(...args),
      update: (...args: unknown[]) => updatePayment(...args),
    },
    booking: {
      findUnique: (...args: unknown[]) => findBooking(...args),
    },
    wallet: {
      findUnique: vi.fn().mockResolvedValue({ id: 'wallet-1' }),
    },
    walletTransaction: {
      findFirst: vi.fn(),
    },
    $queryRaw: (...args: unknown[]) => queryRaw(...args),
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({
      payment: { findUnique: findUniquePayment, update: updatePayment },
      booking: { findUnique: findBooking },
      $queryRaw: queryRaw,
    }),
  },
}))

import { SPLIT_RELEASE_NOTE, releaseSplitWalletDebit } from './splitPayWallet'

describe('splitPayWallet release vs cancellation refund identity', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    queryRaw.mockResolvedValue([])
    findBooking.mockResolvedValue({ userId: 'user-1' })
    findUniquePayment.mockResolvedValue({
      id: 'pay-1',
      status: 'FAILED',
      userId: 'user-1',
      bookingId: 'book-1',
      metadataJson: JSON.stringify({
        splitPay: true,
        walletDebitAmount: 40_000,
        ipgChargeAmount: 60_000,
        splitFullAmount: 100_000,
      }),
    })
    updatePayment.mockResolvedValue({})
    creditWallet.mockResolvedValue({})
  })

  it('regression: split hold release is ADJUSTMENT, not REFUND_CREDIT', async () => {
    await releaseSplitWalletDebit('pay-1')
    expect(creditWallet).toHaveBeenCalledWith(
      'user-1',
      40_000,
      expect.objectContaining({
        type: 'ADJUSTMENT',
        paymentId: 'pay-1',
        bookingId: 'book-1',
        note: SPLIT_RELEASE_NOTE,
      }),
      expect.anything(),
    )
    expect(creditWallet).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ type: 'REFUND_CREDIT' }),
      expect.anything(),
    )
  })

  it('preservation: idempotent release skips duplicate credit', async () => {
    findUniquePayment.mockResolvedValue({
      id: 'pay-1',
      status: 'FAILED',
      userId: 'user-1',
      bookingId: 'book-1',
      metadataJson: JSON.stringify({
        splitPay: true,
        walletDebitAmount: 40_000,
        walletDebitReleased: true,
      }),
    })
    await releaseSplitWalletDebit('pay-1')
    expect(creditWallet).not.toHaveBeenCalled()
  })
})