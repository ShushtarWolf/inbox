import { randomBytes } from 'node:crypto'
import { isOnlinePaymentsEnabled, isPaidPaymentStatus, isPaymentPayableOnline } from '#shared/bookingPayment.ts'
import { parseReceiptToken, signReceiptToken } from '#shared/receiptToken.ts'
import { getPaymentsMode, PAYMENT_CURRENCY, type PaymentProvider } from '#shared/payments.ts'
import { getPaymentService } from '../../../utils/payments/service'
import { checkoutPreservedMetadata } from '#shared/financeDiscount.ts'
import { receiptSigningSecret } from '../../../utils/receipt'
import { confirmZeroAmountCheckout } from '../../../utils/zeroAmountCheckout'
import {
  reconcileGiftVoucherAfterFailedCheckout,
} from '../../../utils/giftVoucherCheckout'

export default defineEventHandler(async (event) => {
  const token = getRouterParam(event, 'token') || ''
  const bookingId = parseReceiptToken(token, receiptSigningSecret())
  if (!bookingId) throw createError({ statusCode: 404, statusMessage: 'Not found' })

  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { payment: true },
  })
  if (!booking) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  if (booking.status === 'CANCELLED') {
    throw createError({ statusCode: 409, statusMessage: 'Booking cancelled' })
  }

  let existingPayment = booking.payment
  if (existingPayment && isPaidPaymentStatus(existingPayment.status)) {
    return {
      paymentId: existingPayment.id,
      mode: getPaymentsMode(),
      intent: {
        id: existingPayment.id,
        amount: existingPayment.amount,
        currency: PAYMENT_CURRENCY,
        status: existingPayment.status,
        provider: existingPayment.provider as PaymentProvider,
        providerRef: existingPayment.providerRef || undefined,
      },
    }
  }

  if (!isOnlinePaymentsEnabled()) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Online checkout is disabled; pay at the club',
    })
  }

  // Nullish only — sibling/comp amount 0 must stay 0 (never coerce via `||`).
  const payableAmount = existingPayment?.amount ?? 0
  if (payableAmount < 0) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid amount' })
  }
  if (payableAmount === 0) {
    if (!existingPayment?.id) {
      throw createError({ statusCode: 400, statusMessage: 'Invalid amount' })
    }
    const previousStatus = existingPayment.status
    const zero = await confirmZeroAmountCheckout({
      paymentId: existingPayment.id,
      bookingId,
      existingMetadataJson: existingPayment.metadataJson,
      previousStatus,
    })
    return {
      paymentId: zero.payment.id,
      mode: getPaymentsMode(),
      intent: {
        id: zero.payment.id,
        amount: zero.payment.amount,
        currency: PAYMENT_CURRENCY,
        status: 'PAID',
        provider: zero.payment.provider as PaymentProvider,
      },
    }
  }

  // Refresh the same payable row in place — preserves gift + series metadata without SUPERSEDED stranding.
  let preservedMeta: Record<string, unknown> = {}
  if (existingPayment && isPaymentPayableOnline(existingPayment.status)) {
    preservedMeta = checkoutPreservedMetadata(existingPayment.metadataJson)
  }
  else if (existingPayment) {
    return {
      paymentId: existingPayment.id,
      mode: getPaymentsMode(),
      intent: {
        id: existingPayment.id,
        amount: existingPayment.amount,
        currency: PAYMENT_CURRENCY,
        status: existingPayment.status,
        provider: existingPayment.provider as PaymentProvider,
        providerRef: existingPayment.providerRef || undefined,
      },
    }
  }

  const service = getPaymentService()
  const idempotencyKey = randomBytes(16).toString('hex')
  let session
  try {
    session = await service.createIntent({
      amount: payableAmount,
      bookingId,
      idempotencyKey,
      existingPaymentId: existingPayment?.id,
      preservedMetadata: Object.keys(preservedMeta).length ? preservedMeta : undefined,
    })
  }
  catch (err) {
    await reconcileGiftVoucherAfterFailedCheckout({
      supersededPaymentId: null,
      retriablePaymentId: existingPayment?.id,
      preservedMetadata: preservedMeta,
      bookingId,
    })
    throw err
  }

  const payment = await prisma.payment.findUnique({ where: { id: session.paymentId } })
  if (payment) {
    let meta: Record<string, unknown> = {}
    try {
      meta = payment.metadataJson ? JSON.parse(payment.metadataJson) as Record<string, unknown> : {}
    }
    catch {
      meta = {}
    }
    await prisma.payment.update({
      where: { id: payment.id },
      data: {
        metadataJson: JSON.stringify({
          ...preservedMeta,
          ...meta,
          receiptToken: signReceiptToken(bookingId, receiptSigningSecret()),
        }),
      },
    })
  }

  return session
})
