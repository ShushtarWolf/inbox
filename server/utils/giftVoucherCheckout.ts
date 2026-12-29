import { GIFT_VOUCHER_META_ID_KEY } from '#shared/giftVoucher.ts'
import { parsePaymentMetadata } from '#shared/cancelRefund.ts'
import { readSplitPayMeta } from '#shared/splitPay.ts'
import {
  releaseGiftVoucherReservationForPayment,
  transferGiftVoucherReservationPayment,
} from './giftVouchers'
import { prisma } from './prisma'

/** Court booking IPG retry refreshes the same payable row so gift metadata is never stranded on SUPERSEDED. */
export function shouldUseInPlaceBookingPaymentRefresh(opts: {
  bookingId?: string
  coachSessionId?: string
  packageBookingId?: string
  competitionEntryId?: string
  openMatchParticipantId?: string
  walletPartial?: boolean
  existingPaymentMetadataJson?: string | null
}): boolean {
  if (!opts.bookingId) return false
  if (opts.coachSessionId || opts.packageBookingId || opts.competitionEntryId || opts.openMatchParticipantId) {
    return false
  }
  if (opts.walletPartial) return false
  if (readSplitPayMeta(parsePaymentMetadata(opts.existingPaymentMetadataJson))) return false
  return true
}

export function preservedMetadataHasGift(preserved: Record<string, unknown>): boolean {
  return typeof preserved[GIFT_VOUCHER_META_ID_KEY] === 'string'
    && String(preserved[GIFT_VOUCHER_META_ID_KEY]).trim().length > 0
}

/** After a successful replace checkout, point the RESERVED code at the new payable row. */
export async function reconcileGiftVoucherAfterCheckoutSupersede(opts: {
  supersededPaymentId: string
  newPaymentId: string
  preservedMetadata: Record<string, unknown>
  bookingId?: string
}) {
  if (!preservedMetadataHasGift(opts.preservedMetadata)) {
    await releaseGiftVoucherReservationForPayment(opts.supersededPaymentId)
    return
  }
  await transferGiftVoucherReservationPayment({
    fromPaymentId: opts.supersededPaymentId,
    toPaymentId: opts.newPaymentId,
    bookingId: opts.bookingId,
  })
}

/**
 * When createIntent fails after supersede, move the reservation off the SUPERSEDED row
 * onto the retriable payment row (FAILED / PENDING) so retry checkout keeps the same code.
 */
export async function reconcileGiftVoucherAfterFailedCheckout(opts: {
  supersededPaymentId: string | null
  retriablePaymentId: string | null | undefined
  preservedMetadata: Record<string, unknown>
  bookingId?: string
}) {
  if (!opts.supersededPaymentId) return
  if (!preservedMetadataHasGift(opts.preservedMetadata)) {
    await releaseGiftVoucherReservationForPayment(opts.supersededPaymentId)
    return
  }
  if (opts.retriablePaymentId) {
    await transferGiftVoucherReservationPayment({
      fromPaymentId: opts.supersededPaymentId,
      toPaymentId: opts.retriablePaymentId,
      bookingId: opts.bookingId,
    })
    return
  }
  if (opts.bookingId) {
    const fallback = await prisma.payment.findFirst({
      where: {
        bookingId: opts.bookingId,
        status: { in: ['PENDING_ONLINE', 'FAILED'] },
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    })
    if (fallback) {
      await transferGiftVoucherReservationPayment({
        fromPaymentId: opts.supersededPaymentId,
        toPaymentId: fallback.id,
        bookingId: opts.bookingId,
      })
    }
  }
}