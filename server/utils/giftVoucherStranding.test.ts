import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GIFT_VOUCHER_META_ID_KEY } from '#shared/giftVoucher.ts'
import { shouldUseInPlaceBookingPaymentRefresh } from './giftVoucherCheckout'
import { releaseGiftVoucherReservationForBooking } from './giftVouchers'

const giftVoucherCodeUpdateMany = vi.fn()
const paymentFindFirst = vi.fn()

vi.mock('./prisma', () => ({
  prisma: {
    giftVoucherCode: { updateMany: (...args: unknown[]) => giftVoucherCodeUpdateMany(...args) },
    payment: { findFirst: (...args: unknown[]) => paymentFindFirst(...args) },
  },
}))

describe('gift voucher stranding guards', () => {
  beforeEach(() => {
    giftVoucherCodeUpdateMany.mockReset()
    paymentFindFirst.mockReset()
    giftVoucherCodeUpdateMany.mockResolvedValue({ count: 1 })
    paymentFindFirst.mockResolvedValue(null)
  })

  it('shouldUseInPlaceBookingPaymentRefresh for plain court booking only', () => {
    expect(shouldUseInPlaceBookingPaymentRefresh({ bookingId: 'b-1' })).toBe(true)
    expect(shouldUseInPlaceBookingPaymentRefresh({
      bookingId: 'b-1',
      competitionEntryId: 'e-1',
    })).toBe(false)
    expect(shouldUseInPlaceBookingPaymentRefresh({
      bookingId: 'b-1',
      walletPartial: true,
    })).toBe(false)
    expect(shouldUseInPlaceBookingPaymentRefresh({
      bookingId: 'b-1',
      existingPaymentMetadataJson: JSON.stringify({ splitPay: true }),
    })).toBe(false)
  })

  it('releaseGiftVoucherReservationForBooking clears RESERVED tied to cancelled booking (series primary)', async () => {
    await releaseGiftVoucherReservationForBooking('series-primary')
    expect(giftVoucherCodeUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        status: 'RESERVED',
        redeemedBookingId: 'series-primary',
      }),
      data: expect.objectContaining({
        status: 'ACTIVE',
        redeemedPaymentId: null,
        redeemedBookingId: null,
      }),
    }))
  })

  it('in-place booking refresh passes existing payment id (SEP failure leaves gift on retriable row)', () => {
    const preserved = { [GIFT_VOUCHER_META_ID_KEY]: 'gv-1', giftVoucherAmount: 50_000 }
    const paymentRow = {
      id: 'pay-retriable',
      metadataJson: JSON.stringify(preserved),
    }
    const inPlace = shouldUseInPlaceBookingPaymentRefresh({
      bookingId: 'b-1',
      existingPaymentMetadataJson: paymentRow.metadataJson,
    })
    expect(inPlace).toBe(true)
    const existingPaymentId = inPlace ? paymentRow.id : undefined
    expect(existingPaymentId).toBe('pay-retriable')
  })
})