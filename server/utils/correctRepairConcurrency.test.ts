import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  updateMany: vi.fn(),
  findUnique: vi.fn(),
  walletTxCreate: vi.fn(),
}))

vi.mock('./prisma', () => {
  const tx = {
    settlementLedgerEntry: {
      updateMany: (...args: unknown[]) => mocks.updateMany(...args),
      findUnique: (...args: unknown[]) => mocks.findUnique(...args),
    },
    coach: { findUnique: vi.fn().mockResolvedValue(null) },
    clubWallet: {
      upsert: vi.fn().mockResolvedValue({ id: 'cw-1' }),
      update: vi.fn().mockResolvedValue({}),
    },
    clubWalletTransaction: { create: (...args: unknown[]) => mocks.walletTxCreate(...args) },
    wallet: { upsert: vi.fn(), update: vi.fn() },
    walletTransaction: { create: vi.fn() },
  }
  return {
    prisma: {
      $queryRaw: vi.fn().mockResolvedValue([
        {
          id: 's1',
          paymentId: 'pay-cash',
          clubId: 'club-1',
          coachId: null,
          ownerNet: 50_000,
          bookingId: null,
        },
      ]),
      $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx),
    },
  }
})

import { correctOpenCashSettlements } from './correctCashSettlements'

describe('correctOpenCashSettlements concurrency claim', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.updateMany.mockResolvedValue({ count: 1 })
    mocks.findUnique.mockResolvedValue({
      id: 's1',
      paymentId: 'pay-cash',
      clubId: 'club-1',
      coachId: null,
      ownerNet: 50_000,
      bookingId: null,
    })
  })

  it('regression: claims clawback with updateMany before wallet mutation', async () => {
    await correctOpenCashSettlements({ apply: true })
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { paymentId: 'pay-cash', clawedBackAt: null },
      data: { clawedBackAt: expect.any(Date) },
    })
  })

  it('preservation: dry-run makes no writes', async () => {
    await correctOpenCashSettlements({ apply: false })
    expect(mocks.updateMany).not.toHaveBeenCalled()
  })

  it('preservation: losing concurrent claim skips adjustment', async () => {
    mocks.updateMany.mockResolvedValue({ count: 0 })
    const summary = await correctOpenCashSettlements({ apply: true })
    expect(summary.ok).toBe(0)
    expect(mocks.walletTxCreate).not.toHaveBeenCalled()
  })
})