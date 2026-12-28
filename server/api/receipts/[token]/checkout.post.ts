import { randomBytes } from 'node:crypto'
import { isOnlinePaymentsEnabled, isPaidPaymentStatus, isPaymentPayableOnline } from '#shared/bookingPayment.ts'
import { parseReceiptToken, signReceiptToken } from '#shared/receiptToken.ts'
import { getPaymentsMode, PAYMENT_CURRENCY, type PaymentProvider } from '#shared/payments.ts'
import { getPaymentService } from '../../../utils/payments/service'
import { checkoutPreservedMetadata } from '#shared/financeDiscount.ts'
import { linkPaymentSupersededBy, supersedePayablePaymentForRetry } from '../../../utils/paymentSupersede'
import { receiptSigningSecret } from '../../../utils/receipt'
import { confirmZeroAmountCheckout } from '../../../utils/zeroAmountCheckout'
import {
  reconcileGiftVoucherAfterCheckoutSupersede,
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

  // Keep series / multi-slot sibling links and gift metadata when replacing the payable row.
  let preservedMeta: Record<string, unknown> = {}
  let supersededPaymentId: string | null = null
  if (existingPayment && isPaymentPayableOnline(existingPayment.status)) {
    preservedMeta = checkoutPreservedMetadata(existingPayment.metadataJson)
    const superseded = await supersedePayablePaymentForRetry(existingPayment).catch(async () => {
      const fresh = await prisma.payment.findUnique({ where: { id: existingPayment!.id }, select: { status: true } })
      return { superseded: false, status: fresh?.status || 'UNKNOWN' }
    })
    if (!superseded.superseded && (superseded.status === 'PAID' || superseded.status === 'REFUNDED')) {
      const fresh = await prisma.payment.findUniqueOrThrow({ where: { id: existingPayment.id } })
      return {
        paymentId: fresh.id,
        mode: getPaymentsMode(),
        intent: {
          id: fresh.id,
          amount: fresh.amount,
          currency: PAYMENT_CURRENCY,
          status: fresh.status,
          provider: fresh.provider as PaymentProvider,
          providerRef: fresh.providerRef || undefined,
        },
      }
    }
    if (!superseded.superseded && superseded.status !== 'SUPERSEDED') {
      throw createError({ statusCode: 409, statusMessage: 'PAYMENT_VERIFY_PENDING' })
    }
    supersededPaymentId = superseded.superseded ? existingPayment.id : null
    existingPayment = null
  } else if (existingPayment) {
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
      preservedMetadata: Object.keys(preservedMeta).length ? preservedMeta : undefined,
    })
  }
  catch (err) {
    await reconcileGiftVoucherAfterFailedCheckout({
      supersededPaymentId,
      retriablePaymentId: session?.paymentId,
      preservedMetadata: preservedMeta,
      bookingId,
    })
    throw err
  }

  if (supersededPaymentId && session.paymentId) {
    await linkPaymentSupersededBy(supersededPaymentId, session.paymentId)
    await reconcileGiftVoucherAfterCheckoutSupersede({
      supersededPaymentId,
      newPaymentId: session.paymentId,
      preservedMetadata: preservedMeta,
      bookingId,
    })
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
