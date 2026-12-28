import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  giftVoucherReservedByActivePayableCheckout,
  paymentBlocksGiftVoucherReservationRelease,
  releaseGiftVoucherReservationForBooking,
  releaseGiftVoucherReservationForPayment,
} from './giftVouchers'

const giftVoucherCodeUpdateMany = vi.fn()
const paymentFindUnique = vi.fn()
const paymentFindFirst = vi.fn()
const paymentFindMany = vi.fn()
const bookingFindUnique = vi.fn()

vi.mock('./prisma', () => ({
  prisma: {
    giftVoucherCode: { updateMany: (...args: unknown[]) => giftVoucherCodeUpdateMany(...args) },
    payment: {
      findUnique: (...args: unknown[]) => paymentFindUnique(...args),
      findFirst: (...args: unknown[]) => paymentFindFirst(...args),
      findMany: (...args: unknown[]) => paymentFindMany(...args),
    },
    booking: { findUnique: (...args: unknown[]) => bookingFindUnique(...args) },
  },
}))

describe('gift voucher reservation release guards', () => {
  beforeEach(() => {
    giftVoucherCodeUpdateMany.mockReset()
    paymentFindUnique.mockReset()
    paymentFindFirst.mockReset()
    paymentFindMany.mockReset()
    bookingFindUnique.mockReset()
    giftVoucherCodeUpdateMany.mockResolvedValue({ count: 0 })
    paymentFindFirst.mockResolvedValue(null)
  })

  it('paymentBlocksGiftVoucherReservationRelease for PAID, REFUNDED, and unsettled capture', () => {
    expect(paymentBlocksGiftVoucherReservationRelease({ status: 'PAID' })).toBe(true)
    expect(paymentBlocksGiftVoucherReservationRelease({ status: 'REFUNDED' })).toBe(true)
    expect(paymentBlocksGiftVoucherReservationRelease({
      status: 'PENDING_ONLINE',
      gatewayRef: 'gw-1',
    })).toBe(true)
    expect(paymentBlocksGiftVoucherReservationRelease({
      status: 'FAILED',
      metadataJson: JSON.stringify({ gatewayReversed: true }),
    })).toBe(false)
    expect(paymentBlocksGiftVoucherReservationRelease({ status: 'FAILED' })).toBe(false)
  })

  it('releaseGiftVoucherReservationForBooking skips when booking has PAID payment', async () => {
    paymentFindMany.mockResolvedValue([{ status: 'PAID', gatewayRef: null, metadataJson: null }])
    await releaseGiftVoucherReservationForBooking('b-1')
    expect(giftVoucherCodeUpdateMany).not.toHaveBeenCalled()
  })

  it('releaseGiftVoucherReservationForBooking skips when booking has REFUNDED payment', async () => {
    paymentFindMany.mockResolvedValue([{ status: 'REFUNDED', gatewayRef: null, metadataJson: null }])
    await releaseGiftVoucherReservationForBooking('b-1')
    expect(giftVoucherCodeUpdateMany).not.toHaveBeenCalled()
  })

  it('releaseGiftVoucherReservationForBooking skips when booking has unsettled capture', async () => {
    paymentFindMany.mockResolvedValue([{
      status: 'PENDING_ONLINE',
      gatewayRef: 'capture-ref',
      metadataJson: null,
    }])
    await releaseGiftVoucherReservationForBooking('b-1')
    expect(giftVoucherCodeUpdateMany).not.toHaveBeenCalled()
  })

  it('releaseGiftVoucherReservationForPayment skips when linked payment is PAID', async () => {
    paymentFindUnique.mockResolvedValue({
      status: 'PAID',
      bookingId: 'b-1',
      gatewayRef: null,
      metadataJson: null,
    })
    paymentFindMany.mockResolvedValue([])
    await releaseGiftVoucherReservationForPayment('pay-1')
    expect(giftVoucherCodeUpdateMany).not.toHaveBeenCalled()
  })

  it('releaseGiftVoucherReservationForBooking releases when only unpaid rows exist', async () => {
    paymentFindMany.mockResolvedValue([{
      status: 'PENDING_ONLINE',
      gatewayRef: null,
      metadataJson: null,
    }])
    giftVoucherCodeUpdateMany.mockResolvedValue({ count: 1 })
    await releaseGiftVoucherReservationForBooking('b-1')
    expect(giftVoucherCodeUpdateMany).toHaveBeenCalled()
  })

  it('giftVoucherReservedByActivePayableCheckout blocks revoke/release when payment is PAID', async () => {
    paymentFindUnique.mockResolvedValue({
      status: 'PAID',
      bookingId: 'b-1',
      gatewayRef: null,
      metadataJson: null,
    })
    paymentFindMany.mockResolvedValue([])
    const pending = await giftVoucherReservedByActivePayableCheckout({
      status: 'RESERVED',
      redeemedPaymentId: 'pay-1',
      redeemedBookingId: 'b-1',
    })
    expect(pending).toBe(true)
  })

  it('giftVoucherReservedByActivePayableCheckout blocks when payment has in-flight capture', async () => {
    paymentFindUnique.mockResolvedValue({
      status: 'FAILED',
      bookingId: 'b-1',
      gatewayRef: 'gw',
      metadataJson: null,
    })
    paymentFindMany.mockResolvedValue([])
    const pending = await giftVoucherReservedByActivePayableCheckout({
      status: 'RESERVED',
      redeemedPaymentId: 'pay-1',
      redeemedBookingId: 'b-1',
    })
    expect(pending).toBe(true)
  })
})