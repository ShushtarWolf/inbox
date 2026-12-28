import type { Prisma } from '@prisma/client'
import { parsePaymentMetadata } from '#shared/cancelRefund.ts'
import { prisma } from './prisma'
import {
  GIFT_VOUCHER_META_AMOUNT_KEY,
  GIFT_VOUCHER_META_ID_KEY,
  giftVoucherAmountFromMeta,
} from '#shared/giftVoucher.ts'
import { ensureGiftVoucherMarketingLedger } from './giftVouchers'

/** After club settlement for a gift-backed booking, record platform marketing expense. */
export async function recordGiftVoucherMarketingIfNeeded(
  paymentId: string,
  db: Prisma.TransactionClient | typeof prisma = prisma,
) {
  const payment = await db.payment.findUnique({
    where: { id: paymentId },
    select: { id: true, metadataJson: true, status: true },
  })
  if (!payment || payment.status !== 'PAID') return null
  const meta = parsePaymentMetadata(payment.metadataJson)
  const amount = giftVoucherAmountFromMeta(meta)
  const giftVoucherId = typeof meta[GIFT_VOUCHER_META_ID_KEY] === 'string'
    ? meta[GIFT_VOUCHER_META_ID_KEY]
    : ''
  if (!giftVoucherId || amount <= 0) return null

  const code = await db.giftVoucherCode.findUnique({
    where: { id: giftVoucherId },
    select: { id: true, campaignId: true, redeemedPaymentId: true, status: true },
  })
  if (!code || code.status !== 'REDEEMED') return null
  if (code.redeemedPaymentId && code.redeemedPaymentId !== paymentId) return null

  const run = async (tx: Prisma.TransactionClient) => ensureGiftVoucherMarketingLedger(tx, {
    giftVoucherCodeId: code.id,
    paymentId: payment.id,
    campaignId: code.campaignId,
    amountToman: amount,
  })

  if (db === prisma) return prisma.$transaction(run)
  return run(db as Prisma.TransactionClient)
}