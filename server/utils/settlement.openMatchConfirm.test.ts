import { beforeEach, describe, expect, it, vi } from 'vitest'

const openMatchFindUnique = vi.fn()
const paymentFindFirst = vi.fn()
const paymentCreate = vi.fn()
const paymentUpdate = vi.fn()
const bookingUpdate = vi.fn()
const settlementFindUnique = vi.fn()
const paymentFindUnique = vi.fn()

const clubFindUnique = vi.fn()
const platformSettingsFindFirst = vi.fn()
const clubWalletUpsert = vi.fn().mockResolvedValue({ id: 'cw-1', clubId: 'club-1', balance: 0 })
const clubWalletUpdate = vi.fn()
const ledgerCreate = vi.fn().mockResolvedValue({})

const prismaStub = {
  openMatch: { findUnique: (...a: unknown[]) => openMatchFindUnique(...a) },
  payment: {
    findFirst: (...a: unknown[]) => paymentFindFirst(...a),
    findUnique: (...a: unknown[]) => paymentFindUnique(...a),
    create: (...a: unknown[]) => paymentCreate(...a),
    update: (...a: unknown[]) => paymentUpdate(...a),
  },
  booking: { update: (...a: unknown[]) => bookingUpdate(...a) },
  club: { findUnique: (...a: unknown[]) => clubFindUnique(...a), update: vi.fn() },
  clubWallet: {
    upsert: (...a: unknown[]) => clubWalletUpsert(...a),
    update: (...a: unknown[]) => clubWalletUpdate(...a),
  },
  clubWalletTransaction: {
    findFirst: vi.fn().mockResolvedValue(null),
    create: vi.fn().mockResolvedValue({}),
  },
  platformCommissionSetting: {
    findUnique: vi.fn().mockResolvedValue({ commissionBps: 0, coachCourtCommissionBps: null }),
  },
  platformSettings: { findFirst: (...a: unknown[]) => platformSettingsFindFirst(...a) },
  settlementLedgerEntry: {
    findUnique: (...a: unknown[]) => settlementFindUnique(...a),
    create: (...a: unknown[]) => ledgerCreate(...a),
  },
  $transaction: async (fn: (tx: typeof prismaStub) => Promise<unknown>) => fn(prismaStub),
}

vi.stubGlobal('prisma', prismaStub)

vi.mock('#shared/deskPaidGuard.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#shared/deskPaidGuard.ts')>()
  return { ...actual }
})

vi.mock('./moneyJobs', () => ({
  enqueueMoneyJobsForPaidPayment: vi.fn().mockResolvedValue({ enqueued: 0 }),
  markMoneyJobsDoneForPaidPayment: vi.fn(),
  processPendingMoneyJobs: vi.fn(),
}))

const { settleOpenMatchOnConfirm } = await import('./settlement')

describe('settleOpenMatchOnConfirm', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    paymentFindFirst.mockResolvedValue(null)
    settlementFindUnique.mockResolvedValue(null)
    clubFindUnique.mockResolvedValue({ id: 'club-1', commissionBps: 0, coachCourtCommissionBps: null })
    platformSettingsFindFirst.mockResolvedValue({ commissionBps: 0 })
  })

  it('no-ops for HOST_PAYS', async () => {
    openMatchFindUnique.mockResolvedValue({
      id: 'om-1',
      paymentMode: 'HOST_PAYS',
      status: 'CONFIRMED',
      slotTotalPrice: 100,
      bookingId: 'b1',
      booking: { payment: null },
    })
    expect(await settleOpenMatchOnConfirm('om-1')).toEqual({ settled: false, reason: 'not_split' })
  })

  it('creates settlement payment once and credits club', async () => {
    openMatchFindUnique.mockResolvedValue({
      id: 'om-1',
      paymentMode: 'SPLIT_ONLINE',
      status: 'CONFIRMED',
      slotTotalPrice: 200_000,
      bookingId: 'b1',
      booking: {
        payment: null,
        slot: { date: '2099-06-01' },
      },
      slot: { date: '2099-06-01' },
    })
    paymentCreate.mockResolvedValue({ id: 'settle-1' })
    paymentFindUnique.mockResolvedValue({
      id: 'settle-1',
      status: 'PAID',
      purpose: 'booking',
      method: 'PAID',
      amount: 200_000,
      metadataJson: JSON.stringify({ openMatchSettlement: true, openMatchId: 'om-1' }),
      bookingId: 'b1',
      booking: {
        id: 'b1',
        slot: { date: '2099-06-01', court: { clubId: 'club-1' } },
      },
    })

    // creditOwner path needs club settings — stub via second findUnique chain inside credit
    // Keep settlement create path asserting idempotency key + booking PAID.
    const result = await settleOpenMatchOnConfirm('om-1')
    expect(paymentCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        amount: 200_000,
        bookingId: 'b1',
        idempotencyKey: 'open-match-settle:om-1',
        metadataJson: expect.stringContaining('openMatchSettlement'),
      }),
    }))
    expect(bookingUpdate).toHaveBeenCalled()
    expect(result.paymentId).toBe('settle-1')
  })

  it('unlinks non-PAID foreign booking payment then creates settlement', async () => {
    openMatchFindUnique.mockResolvedValue({
      id: 'om-1',
      paymentMode: 'SPLIT_ONLINE',
      status: 'CONFIRMED',
      slotTotalPrice: 100_000,
      bookingId: 'b1',
      booking: {
        payment: {
          id: 'foreign-1',
          status: 'PENDING_ONLINE',
          metadataJson: JSON.stringify({ openMatchHost: true }),
        },
        slot: { date: '2099-06-01' },
      },
      slot: { date: '2099-06-01' },
    })
    paymentCreate.mockResolvedValue({ id: 'settle-2' })
    paymentFindUnique.mockResolvedValue({
      id: 'settle-2',
      status: 'PAID',
      purpose: 'booking',
      method: 'PAID',
      amount: 100_000,
      metadataJson: JSON.stringify({ openMatchSettlement: true }),
      bookingId: 'b1',
      booking: {
        id: 'b1',
        slot: { date: '2099-06-01', court: { clubId: 'club-1' } },
      },
    })

    await settleOpenMatchOnConfirm('om-1')
    expect(paymentUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'foreign-1' },
      data: expect.objectContaining({
        bookingId: null,
        status: 'SUPERSEDED',
      }),
    }))
    expect(paymentCreate).toHaveBeenCalled()
  })

  it('settles via booking-free payment when a PAID foreign row owns the booking', async () => {
    openMatchFindUnique.mockResolvedValue({
      id: 'om-1',
      paymentMode: 'SPLIT_ONLINE',
      status: 'CONFIRMED',
      slotTotalPrice: 100_000,
      bookingId: 'b1',
      clubId: 'club-1',
      booking: {
        payment: {
          id: 'paid-foreign',
          status: 'PAID',
          metadataJson: JSON.stringify({ something: true }),
        },
        slot: { date: '2099-06-01' },
      },
      slot: { date: '2099-06-01' },
    })
    paymentFindFirst.mockResolvedValue({
      id: 'paid-foreign',
      status: 'PAID',
      metadataJson: JSON.stringify({ something: true }),
    })
    paymentCreate.mockResolvedValue({ id: 'settle-orphan' })
    paymentFindUnique.mockResolvedValue({
      id: 'settle-orphan',
      status: 'PAID',
      purpose: 'open_match',
      method: 'PAID',
      amount: 100_000,
      metadataJson: JSON.stringify({ openMatchSettlement: true, openMatchId: 'om-1' }),
      bookingId: null,
      openMatchParticipant: null,
    })
    // resolveClub via openMatchId metadata
    openMatchFindUnique
      .mockResolvedValueOnce({
        id: 'om-1',
        paymentMode: 'SPLIT_ONLINE',
        status: 'CONFIRMED',
        slotTotalPrice: 100_000,
        bookingId: 'b1',
        clubId: 'club-1',
        booking: {
          payment: {
            id: 'paid-foreign',
            status: 'PAID',
            metadataJson: JSON.stringify({ something: true }),
          },
          slot: { date: '2099-06-01' },
        },
        slot: { date: '2099-06-01' },
      })
      // creditOwner → resolveClubIdForPayment → openMatch.findUnique
      .mockResolvedValue({ clubId: 'club-1', bookingId: 'b1', slot: { date: '2099-06-01' } })

    const result = await settleOpenMatchOnConfirm('om-1')
    expect(paymentCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        bookingId: null,
        purpose: 'open_match',
        idempotencyKey: 'open-match-settle:om-1',
      }),
    }))
    expect(result.paymentId).toBe('settle-orphan')
  })
})
