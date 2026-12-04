import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ONLINE_PAYMENT_HOLD_MS } from '#shared/onlinePaymentHold.ts'

const bookingFindUnique = vi.fn()
const bookingFindMany = vi.fn()
const bookingUpdateMany = vi.fn()
const slotUpdateMany = vi.fn()
const paymentUpdateMany = vi.fn()
const reservationEventCreate = vi.fn()
const releaseSplitWalletDebit = vi.fn()
const tx = {
  booking: { findUnique: (...a: unknown[]) => bookingFindUnique(...a), updateMany: (...a: unknown[]) => bookingUpdateMany(...a) },
  slot: { updateMany: (...a: unknown[]) => slotUpdateMany(...a) },
  payment: { updateMany: (...a: unknown[]) => paymentUpdateMany(...a) },
  reservationEvent: { create: (...a: unknown[]) => reservationEventCreate(...a) },
}

vi.stubGlobal('prisma', {
  booking: {
    findMany: (...a: unknown[]) => bookingFindMany(...a),
    findUnique: (...a: unknown[]) => bookingFindUnique(...a),
  },
  $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
})

vi.mock('./splitPayWallet', () => ({
  releaseSplitWalletDebit: (...a: unknown[]) => releaseSplitWalletDebit(...a),
}))

const { releaseExpiredOnlinePaymentHolds } = await import('./onlinePaymentHold')

describe('releaseExpiredOnlinePaymentHolds — open match', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    releaseSplitWalletDebit.mockResolvedValue(undefined)
  })

  it('excludes open-match bookings from candidate query', async () => {
    bookingFindMany.mockResolvedValue([])
    await releaseExpiredOnlinePaymentHolds()
    expect(bookingFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ openMatch: null }),
      }),
    )
  })

  it('does not release a booking that still has an OpenMatch row', async () => {
    const createdAt = new Date(Date.now() - ONLINE_PAYMENT_HOLD_MS - 60_000)
    bookingFindMany.mockResolvedValue([{ id: 'b-om', payment: { metadataJson: null } }])
    bookingFindUnique.mockResolvedValue({
      id: 'b-om',
      source: 'PLATFORM',
      status: 'CONFIRMED',
      paymentStatus: 'PENDING_ONLINE',
      createdAt,
      slotId: 'slot-1',
      openMatch: { id: 'om-1' },
      payment: { id: 'pay-1', status: 'PENDING_ONLINE', metadataJson: null },
      slot: { id: 'slot-1' },
    })

    const result = await releaseExpiredOnlinePaymentHolds({ bookingIds: ['b-om'] })
    expect(result.released).toBe(0)
    expect(bookingUpdateMany).not.toHaveBeenCalled()
  })
})
