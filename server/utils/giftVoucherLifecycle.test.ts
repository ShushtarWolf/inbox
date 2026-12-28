import { describe, expect, it, vi, beforeEach } from 'vitest'
import {
  finalizeGiftVoucherForPaidPayment,
  releaseGiftVoucherReservationForBooking,
  releaseGiftVoucherReservationForPayment,
  reserveGiftVoucherCode,
  transferGiftVoucherReservationPayment,
} from './giftVouchers'

const giftVoucherCodeUpdateMany = vi.fn()
const giftVoucherCodeFindUnique = vi.fn()
const giftVoucherCampaignUpdate = vi.fn()
const paymentFindUnique = vi.fn()
const paymentFindFirst = vi.fn()

vi.mock('./prisma', () => ({
  prisma: {
    payment: {
      findUnique: (...args: unknown[]) => paymentFindUnique(...args),
      findFirst: (...args: unknown[]) => paymentFindFirst(...args),
    },
    giftVoucherCode: { updateMany: (...args: unknown[]) => giftVoucherCodeUpdateMany(...args) },
    $transaction: async (fn: (tx: unknown) => Promise<void>) => fn({
      giftVoucherCode: {
        findUnique: (...args: unknown[]) => giftVoucherCodeFindUnique(...args),
        updateMany: (...args: unknown[]) => giftVoucherCodeUpdateMany(...args),
      },
      giftVoucherCampaign: { update: (...args: unknown[]) => giftVoucherCampaignUpdate(...args) },
    }),
  },
}))

describe('gift voucher reservation lifecycle', () => {
  beforeEach(() => {
    giftVoucherCodeUpdateMany.mockReset()
    giftVoucherCodeFindUnique.mockReset()
    giftVoucherCampaignUpdate.mockReset()
    paymentFindUnique.mockReset()
    paymentFindFirst.mockReset()
    paymentFindFirst.mockResolvedValue(null)
  })

  it('reserveGiftVoucherCode claims ACTIVE only', async () => {
    giftVoucherCodeUpdateMany.mockResolvedValue({ count: 1 })
    const tx = { giftVoucherCode: { updateMany: giftVoucherCodeUpdateMany } }
    await reserveGiftVoucherCode(tx as never, {
      giftVoucherId: 'gv-1',
      userId: 'u-1',
      bookingId: 'b-1',
      paymentId: 'p-1',
    })
    expect(giftVoucherCodeUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ status: 'ACTIVE' }),
      data: expect.objectContaining({ status: 'RESERVED' }),
    }))
  })

  it('releaseGiftVoucherReservationForBooking clears by redeemedBookingId', async () => {
    giftVoucherCodeUpdateMany.mockResolvedValue({ count: 1 })
    await releaseGiftVoucherReservationForBooking('b-series')
    expect(giftVoucherCodeUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ redeemedBookingId: 'b-series' }),
    }))
  })

  it('releaseGiftVoucherReservationForPayment clears RESERVED row', async () => {
    giftVoucherCodeUpdateMany.mockResolvedValue({ count: 1 })
    await releaseGiftVoucherReservationForPayment('p-1')
    expect(giftVoucherCodeUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { status: 'RESERVED', redeemedPaymentId: 'p-1' },
      data: expect.objectContaining({ status: 'ACTIVE', redeemedPaymentId: null }),
    }))
  })

  it('transferGiftVoucherReservationPayment retargets payment id', async () => {
    giftVoucherCodeUpdateMany.mockResolvedValue({ count: 1 })
    await transferGiftVoucherReservationPayment({ fromPaymentId: 'p-old', toPaymentId: 'p-new' })
    expect(giftVoucherCodeUpdateMany).toHaveBeenCalledWith({
      where: {
        status: 'RESERVED',
        OR: [{ redeemedPaymentId: 'p-old' }],
      },
      data: { redeemedPaymentId: 'p-new' },
    })
  })

  it('finalizeGiftVoucherForPaidPayment redeems RESERVED and increments campaign', async () => {
    paymentFindUnique.mockResolvedValue({
      id: 'p-1',
      status: 'PAID',
      metadataJson: JSON.stringify({ giftVoucherId: 'gv-1', giftVoucherAmount: 40_000 }),
    })
    giftVoucherCodeFindUnique.mockResolvedValue({
      id: 'gv-1',
      status: 'RESERVED',
      redeemedPaymentId: 'p-1',
      campaignId: 'camp-1',
    })
    giftVoucherCodeUpdateMany.mockResolvedValue({ count: 1 })

    const result = await finalizeGiftVoucherForPaidPayment('p-1')

    expect(result.finalized).toBe(true)
    expect(giftVoucherCampaignUpdate).toHaveBeenCalledWith({
      where: { id: 'camp-1' },
      data: { redeemedAmountToman: { increment: 40_000 } },
    })
  })
})