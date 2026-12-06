import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const findUniquePayment = vi.fn()
const findUniqueLedger = vi.fn()
const createLedger = vi.fn()
const updateLedger = vi.fn()
const updateManyLedger = vi.fn()
const clubTxAggregate = vi.fn()
const userTxAggregate = vi.fn()
const findUniqueCoach = vi.fn()
const findUniqueClub = vi.fn()
const findFirstCoachSession = vi.fn()
const clubWalletUpsert = vi.fn()
const clubWalletUpdate = vi.fn()
const clubWalletTxCreate = vi.fn()
const transaction = vi.fn()
const creditWallet = vi.fn()
const debitWallet = vi.fn()

vi.mock('./wallet', () => ({
  creditWallet: (...args: unknown[]) => creditWallet(...args),
  debitWallet: (...args: unknown[]) => debitWallet(...args),
}))

vi.mock('./reversedStillPaid', () => ({
  paymentIdsBlockedForWithdraw: async () => new Set<string>(),
}))

vi.stubGlobal('prisma', {
  payment: { findUnique: (...args: unknown[]) => findUniquePayment(...args) },
  settlementLedgerEntry: {
    findUnique: (...args: unknown[]) => findUniqueLedger(...args),
    create: (...args: unknown[]) => createLedger(...args),
    update: (...args: unknown[]) => updateLedger(...args),
    updateMany: (...args: unknown[]) => updateManyLedger(...args),
  },
  walletTransaction: { aggregate: (...args: unknown[]) => userTxAggregate(...args) },
  coach: { findUnique: (...args: unknown[]) => findUniqueCoach(...args) },
  coachSession: { findFirst: (...args: unknown[]) => findFirstCoachSession(...args) },
  platformCommissionSetting: {
    findUnique: async () => ({ commissionBps: 1000, coachCourtCommissionBps: null }),
  },
  club: { findUnique: (...args: unknown[]) => findUniqueClub(...args) },
  clubWallet: {
    upsert: (...args: unknown[]) => clubWalletUpsert(...args),
    update: (...args: unknown[]) => clubWalletUpdate(...args),
  },
  clubWalletTransaction: {
    create: (...args: unknown[]) => clubWalletTxCreate(...args),
    findFirst: async () => null,
    aggregate: (...args: unknown[]) => clubTxAggregate(...args),
  },
  $transaction: (...args: unknown[]) => transaction(...args),
})

vi.stubGlobal('createError', (input: { statusCode: number; statusMessage: string }) => {
  const err = new Error(input.statusMessage) as Error & { statusCode: number }
  err.statusCode = input.statusCode
  return err
})

import { clawbackOwnerForPayment, creditOwnerForPaidPayment } from './settlement'

describe('coach lesson settlement', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.PLATFORM_COMMISSION_BPS = '1000'
    delete process.env.COACH_COMMISSION_BPS
    clubWalletUpsert.mockResolvedValue({ id: 'cw-1', clubId: 'club-1', balance: 0 })
    clubWalletUpdate.mockResolvedValue({ id: 'cw-1', balance: 500_000 })
    clubWalletTxCreate.mockResolvedValue({})
    createLedger.mockResolvedValue({ id: 'led-1', ownerNet: 450_000 })
    creditWallet.mockResolvedValue({})
    debitWallet.mockResolvedValue({})
    transaction.mockImplementation(async (fn: (tx: typeof prisma) => unknown) => fn(prisma as never))
    findUniqueLedger.mockResolvedValue(null)
    findUniqueClub.mockResolvedValue({ commissionBps: null, coachCourtCommissionBps: null })
    findFirstCoachSession.mockResolvedValue(null)
    updateManyLedger.mockResolvedValue({ count: 1 })
    clubTxAggregate.mockResolvedValue({ _sum: { amount: null } })
    userTxAggregate.mockResolvedValue({ _sum: { amount: null } })
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('credits coach wallet net after 10% on lesson fee PAID', async () => {
    findUniquePayment.mockImplementation(async (args: { include?: unknown }) => {
      const base = {
        id: 'pay-lesson',
        amount: 500_000,
        status: 'PAID',
        purpose: null,
        metadataJson: null,
        coachSessionId: 'sess-1',
        bookingId: null,
        packageBookingId: null,
        coachSession: {
          id: 'sess-1',
          date: '2026-09-01',
          coach: { id: 'coach-1', userId: 'user-coach' },
        },
      }
      if (args?.include) return base
      return {
        id: 'pay-lesson',
        amount: 500_000,
        status: 'PAID',
        purpose: null,
        metadataJson: null,
        coachSessionId: 'sess-1',
      }
    })

    const result = await creditOwnerForPaidPayment('pay-lesson')

    expect(result.credited).toBe(true)
    expect(createLedger).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          coachId: 'coach-1',
          paymentId: 'pay-lesson',
          bookingId: 'sess-1',
          classDate: '2026-09-01',
          gross: 500_000,
          commissionBps: 1000,
          commission: 50_000,
          ownerNet: 450_000,
        }),
      }),
    )
    expect(creditWallet).toHaveBeenCalledWith(
      'user-coach',
      450_000,
      expect.objectContaining({ type: 'SETTLEMENT_CREDIT', paymentId: 'pay-lesson' }),
      expect.anything(),
    )
    expect(clubWalletUpdate).not.toHaveBeenCalled()
  })

  it('settles coach-lesson-court to club at half athlete commission (default)', async () => {
    findFirstCoachSession.mockResolvedValue({ id: 'sess-linked' })
    findUniquePayment.mockImplementation(async (args: { include?: unknown }) => {
      const base = {
        id: 'pay-court',
        amount: 600_000,
        status: 'PAID',
        purpose: null,
        metadataJson: JSON.stringify({ source: 'coach-lesson-court' }),
        coachSessionId: null,
        bookingId: 'book-1',
        packageBookingId: null,
        booking: {
          id: 'book-1',
          slot: { date: '2026-09-01', court: { clubId: 'club-1' } },
        },
      }
      return args?.include ? base : { ...base, booking: undefined }
    })

    const result = await creditOwnerForPaidPayment('pay-court')

    expect(result.credited).toBe(true)
    expect(findFirstCoachSession).toHaveBeenCalled()
    expect(createLedger).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          clubId: 'club-1',
          paymentId: 'pay-court',
          gross: 600_000,
          commissionBps: 500,
          commission: 30_000,
          ownerNet: 570_000,
        }),
      }),
    )
    expect(creditWallet).not.toHaveBeenCalled()
  })

  it('uses club coachCourtCommissionBps override when set', async () => {
    findFirstCoachSession.mockResolvedValue({ id: 'sess-linked' })
    findUniqueClub.mockResolvedValue({ commissionBps: 1000, coachCourtCommissionBps: 200 })
    findUniquePayment.mockImplementation(async (args: { include?: unknown }) => {
      const base = {
        id: 'pay-court',
        amount: 600_000,
        status: 'PAID',
        purpose: null,
        metadataJson: JSON.stringify({ source: 'coach-lesson-court' }),
        coachSessionId: null,
        bookingId: 'book-1',
        packageBookingId: null,
        booking: {
          id: 'book-1',
          slot: { date: '2026-09-01', court: { clubId: 'club-1' } },
        },
      }
      return args?.include ? base : { ...base, booking: undefined }
    })

    await creditOwnerForPaidPayment('pay-court')

    expect(createLedger).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          commissionBps: 200,
          commission: 12_000,
          ownerNet: 588_000,
        }),
      }),
    )
  })

  it('ignores forged coach-lesson-court source without linked session', async () => {
    findFirstCoachSession.mockResolvedValue(null)
    findUniquePayment.mockImplementation(async (args: { include?: unknown }) => {
      const base = {
        id: 'pay-forged',
        amount: 500_000,
        status: 'PAID',
        purpose: null,
        metadataJson: JSON.stringify({ source: 'coach-lesson-court' }),
        coachSessionId: null,
        bookingId: 'book-x',
        packageBookingId: null,
        booking: {
          id: 'book-x',
          slot: { date: '2026-09-01', court: { clubId: 'club-1' } },
        },
      }
      return args?.include ? base : { ...base, booking: undefined }
    })

    await creditOwnerForPaidPayment('pay-forged')

    expect(createLedger).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          commissionBps: 1000,
          commission: 50_000,
          ownerNet: 450_000,
        }),
      }),
    )
  })

  it('uses the club override (promo 0%) over the 10% global default', async () => {
    findUniqueClub.mockResolvedValue({ commissionBps: 0 })
    findUniquePayment.mockImplementation(async (args: { include?: unknown }) => {
      const base = {
        id: 'pay-promo',
        amount: 400_000,
        status: 'PAID',
        purpose: null,
        metadataJson: null,
        coachSessionId: null,
        bookingId: 'book-2',
        packageBookingId: null,
        booking: { id: 'book-2', slot: { date: '2026-09-01', court: { clubId: 'club-1' } } },
      }
      return args?.include ? base : { ...base, booking: undefined }
    })

    await creditOwnerForPaidPayment('pay-promo')

    expect(createLedger).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ commissionBps: 0, commission: 0, ownerNet: 400_000 }),
      }),
    )
  })

  it('claws back coach settlement on cancel (allow negative wallet)', async () => {
    findUniqueLedger.mockResolvedValue({
      id: 'led-coach',
      paymentId: 'pay-lesson',
      coachId: 'coach-1',
      clubId: null,
      gross: 500_000,
      ownerNet: 450_000,
      commission: 50_000,
      commissionBps: 1000,
      bookingId: 'sess-1',
      clawedBackAt: null,
    })
    findUniqueCoach.mockResolvedValue({ userId: 'user-coach' })
    updateLedger.mockResolvedValue({})

    const result = await clawbackOwnerForPayment('pay-lesson')

    expect(result.clawed).toBe(true)
    expect(debitWallet).toHaveBeenCalledWith(
      'user-coach',
      450_000,
      expect.objectContaining({
        type: 'SETTLEMENT_CLAWBACK',
        allowNegative: true,
        paymentId: 'pay-lesson',
      }),
      expect.anything(),
    )
  })

  it('settle then clawback still work after soft-revoke (approvalStatus not re-checked)', async () => {
    // Connection: money path keys off coachSession / ledger coachId, not APPROVED.
    findUniquePayment.mockImplementation(async (args: { include?: unknown }) => {
      const base = {
        id: 'pay-lesson-revoked',
        amount: 400_000,
        status: 'PAID',
        purpose: null,
        metadataJson: null,
        coachSessionId: 'sess-revoked',
        bookingId: null,
        packageBookingId: null,
        coachSession: {
          id: 'sess-revoked',
          date: '2026-09-02',
          coach: {
            id: 'coach-revoked',
            userId: 'user-revoked',
            approvalStatus: 'REJECTED',
            isBookable: false,
          },
        },
      }
      if (args?.include) return base
      return {
        id: 'pay-lesson-revoked',
        amount: 400_000,
        status: 'PAID',
        purpose: null,
        metadataJson: null,
        coachSessionId: 'sess-revoked',
      }
    })

    const credited = await creditOwnerForPaidPayment('pay-lesson-revoked')
    expect(credited.credited).toBe(true)
    expect(creditWallet).toHaveBeenCalledWith(
      'user-revoked',
      expect.any(Number),
      expect.objectContaining({ type: 'SETTLEMENT_CREDIT' }),
      expect.anything(),
    )

    findUniqueLedger.mockResolvedValue({
      id: 'led-revoked',
      paymentId: 'pay-lesson-revoked',
      coachId: 'coach-revoked',
      clubId: null,
      gross: 400_000,
      ownerNet: 360_000,
      commission: 40_000,
      commissionBps: 1000,
      bookingId: 'sess-revoked',
      clawedBackAt: null,
    })
    findUniqueCoach.mockResolvedValue({
      userId: 'user-revoked',
      approvalStatus: 'REJECTED',
    })
    updateLedger.mockResolvedValue({})

    const clawed = await clawbackOwnerForPayment('pay-lesson-revoked')
    expect(clawed.clawed).toBe(true)
    expect(debitWallet).toHaveBeenCalledWith(
      'user-revoked',
      360_000,
      expect.objectContaining({
        type: 'SETTLEMENT_CLAWBACK',
        allowNegative: true,
        paymentId: 'pay-lesson-revoked',
      }),
      expect.anything(),
    )
    // findUniqueCoach is id-only — must not require APPROVED in the where clause.
    expect(findUniqueCoach).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'coach-revoked' } }),
    )
  })

  it('club full cancel at bps=500 claws back only ownerNet (platform refunds its commission)', async () => {
    findUniqueLedger.mockResolvedValue({
      id: 'led-club',
      paymentId: 'pay-court',
      coachId: null,
      clubId: 'club-1',
      gross: 100_000,
      ownerNet: 95_000,
      commission: 5_000,
      commissionBps: 500,
      bookingId: 'bk-1',
      clawedBackAt: null,
    })
    updateLedger.mockResolvedValue({})
    clubWalletUpsert.mockResolvedValue({
      id: 'cw-1',
      clubId: 'club-1',
      balance: 95_000,
      availableBalance: 95_000,
      lockedBalance: 0,
    })

    const result = await clawbackOwnerForPayment('pay-court')

    expect(result.clawed).toBe(true)
    expect(clubWalletUpdate).toHaveBeenCalled()
    expect(clubWalletTxCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          amount: -95_000,
          type: 'CLAWBACK',
          paymentId: 'pay-court',
        }),
      }),
    )
  })

  it('full clawback after a partial series clawback takes only the remainder', async () => {
    findUniqueLedger.mockResolvedValue({
      id: 'led-club',
      paymentId: 'pay-series',
      coachId: null,
      clubId: 'club-1',
      gross: 1_000_000,
      ownerNet: 900_000,
      bookingId: 'bk-1',
      clawedBackAt: null,
    })
    clubTxAggregate.mockResolvedValue({ _sum: { amount: -180_000 } })
    clubWalletUpsert.mockResolvedValue({ id: 'cw-1', clubId: 'club-1', balance: 720_000, availableBalance: 720_000, lockedBalance: 0 })

    await clawbackOwnerForPayment('pay-series')

    expect(clubWalletTxCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ amount: -720_000, type: 'CLAWBACK' }) }),
    )
  })

  it('concurrent clawback that loses the claim debits nothing', async () => {
    findUniqueLedger.mockResolvedValue({
      id: 'led-club',
      paymentId: 'pay-court',
      coachId: null,
      clubId: 'club-1',
      gross: 100_000,
      ownerNet: 95_000,
      bookingId: 'bk-1',
      clawedBackAt: null,
    })
    updateManyLedger.mockResolvedValue({ count: 0 })

    const result = await clawbackOwnerForPayment('pay-court')

    expect(result.clawed).toBe(false)
    expect(clubWalletTxCreate).not.toHaveBeenCalled()
    expect(debitWallet).not.toHaveBeenCalled()
  })

  it('is idempotent when lesson settlement already exists', async () => {
    findUniquePayment.mockResolvedValue({
      id: 'pay-lesson',
      amount: 500_000,
      status: 'PAID',
      purpose: null,
      metadataJson: null,
      coachSessionId: 'sess-1',
    })
    findUniqueLedger.mockResolvedValue({ id: 'led-existing', ownerNet: 450_000 })

    const result = await creditOwnerForPaidPayment('pay-lesson')

    expect(result.credited).toBe(false)
    expect(result.reason).toBe('already_settled')
    expect(createLedger).not.toHaveBeenCalled()
  })
})
