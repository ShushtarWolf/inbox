import { createError } from 'h3'
import type { GiftVoucherCode, GiftVoucherCampaign, Prisma } from '@prisma/client'
import { parsePaymentMetadata } from '#shared/cancelRefund.ts'
import {
  applyGiftVoucherToSubtotal,
  evaluateGiftVoucherBatchPrefix,
  evaluateGiftVoucherUsable,
  evaluatePrefixedGiftVoucherCode,
  evaluateVanityGiftVoucherCode,
  formatPrefixedGiftVoucherCode,
  GIFT_VOUCHER_META_AMOUNT_KEY,
  GIFT_VOUCHER_META_CODE_KEY,
  GIFT_VOUCHER_META_ID_KEY,
  giftVoucherAmountFromMeta,
  normalizeGiftVoucherBatchPrefix,
  normalizeGiftVoucherCode,
  normalizeVanityGiftVoucherCode,
} from '#shared/giftVoucher.ts'
import {
  isReversedCaptureReadyToReplace,
  shouldPreserveUnsettledCapture,
} from '#shared/paymentInFlight.ts'
import { prisma } from './prisma'

type DbClient = Prisma.TransactionClient | typeof prisma

const paymentSelectForGiftReleaseGuard = {
  status: true,
  gatewayRef: true,
  metadataJson: true,
  bookingId: true,
} as const

type GiftReleaseGuardPayment = {
  status: string
  gatewayRef?: string | null
  metadataJson?: string | null
}

/** Do not release/revoke RESERVED back to ACTIVE while capture or settlement may still apply. */
export function paymentBlocksGiftVoucherReservationRelease(
  payment: GiftReleaseGuardPayment | null | undefined,
): boolean {
  if (!payment) return false
  if (payment.status === 'PAID' || payment.status === 'REFUNDED') return true
  if (shouldPreserveUnsettledCapture(payment) && !isReversedCaptureReadyToReplace(payment.metadataJson)) {
    return true
  }
  return false
}

async function linkedPaymentsBlockGiftReservationRelease(
  opts: { redeemedPaymentId: string | null; redeemedBookingId: string | null },
  db: DbClient,
): Promise<boolean> {
  const paymentClient = (db as Prisma.TransactionClient).payment
  if (!paymentClient) return false

  const scan = (rows: GiftReleaseGuardPayment[]) =>
    rows.some(payment => paymentBlocksGiftVoucherReservationRelease(payment))

  if (opts.redeemedPaymentId && paymentClient.findUnique) {
    const row = await paymentClient.findUnique({
      where: { id: opts.redeemedPaymentId },
      select: paymentSelectForGiftReleaseGuard,
    })
    if (paymentBlocksGiftVoucherReservationRelease(row)) return true
    const bookingId = row?.bookingId || opts.redeemedBookingId
    if (bookingId && paymentClient.findMany) {
      const rows = await paymentClient.findMany({
        where: { bookingId },
        select: paymentSelectForGiftReleaseGuard,
      })
      if (scan(rows)) return true
    }
    return false
  }

  if (opts.redeemedBookingId && paymentClient.findMany) {
    const rows = await paymentClient.findMany({
      where: { bookingId: opts.redeemedBookingId },
      select: paymentSelectForGiftReleaseGuard,
    })
    return scan(rows)
  }
  return false
}

export type ResolvedGiftVoucher = {
  id: string
  code: string
  amountToman: number
  giftAmount: number
  subtotal: number
  total: number
  campaignId: string
  campaignNameFa: string
}

export async function findGiftVoucherByInput(raw: string | null | undefined) {
  const code = normalizeGiftVoucherCode(raw)
  if (!code) return null
  return prisma.giftVoucherCode.findUnique({
    where: { code },
    include: { campaign: true },
  })
}

function giftError(statusMessage: string, data?: Record<string, unknown>) {
  throw createError({ statusCode: 400, statusMessage, data })
}

export function assertGiftVoucherUsable(
  row: GiftVoucherCode,
  now = new Date(),
) {
  const verdict = evaluateGiftVoucherUsable({
    status: row.status,
    expiresAt: row.expiresAt,
    now,
  })
  if (verdict.ok) return
  const statusMessage = ({
    missing: 'GIFT_VOUCHER_REQUIRED',
    not_found: 'GIFT_VOUCHER_INVALID',
    revoked: 'GIFT_VOUCHER_REVOKED',
    expired: 'GIFT_VOUCHER_EXPIRED',
    already_used: 'GIFT_VOUCHER_USED',
  } as const)[verdict.reason]
  giftError(statusMessage)
}

export async function resolveGiftVoucherForBooking(opts: {
  code?: string | null
  subtotal: number
  now?: Date
}): Promise<ResolvedGiftVoucher | null> {
  const code = normalizeGiftVoucherCode(opts.code)
  if (!code) return null
  const row = await findGiftVoucherByInput(code)
  if (!row) giftError('GIFT_VOUCHER_INVALID')
  assertGiftVoucherUsable(row, opts.now)
  const applied = applyGiftVoucherToSubtotal(opts.subtotal, row.amountToman)
  return {
    id: row.id,
    code: row.code,
    amountToman: row.amountToman,
    giftAmount: applied.giftAmount,
    subtotal: applied.subtotalBeforeGift,
    total: applied.total,
    campaignId: row.campaignId,
    campaignNameFa: row.campaign.nameFa,
  }
}

export function giftVoucherPaymentMetadata(gift: ResolvedGiftVoucher) {
  return {
    [GIFT_VOUCHER_META_CODE_KEY]: gift.code,
    [GIFT_VOUCHER_META_ID_KEY]: gift.id,
    [GIFT_VOUCHER_META_AMOUNT_KEY]: gift.giftAmount,
    subtotalBeforeGift: gift.subtotal,
  }
}

/** Hold a one-time code on booking create — released if payment never settles. */
export async function reserveGiftVoucherCode(
  tx: Prisma.TransactionClient,
  opts: {
    giftVoucherId: string
    userId: string
    bookingId: string
    paymentId: string
    now?: Date
  },
) {
  const now = opts.now || new Date()
  const claimed = await tx.giftVoucherCode.updateMany({
    where: {
      id: opts.giftVoucherId,
      status: 'ACTIVE',
      expiresAt: { gt: now },
    },
    data: {
      status: 'RESERVED',
      redeemedByUserId: opts.userId,
      redeemedBookingId: opts.bookingId,
      redeemedPaymentId: opts.paymentId,
    },
  })
  if (claimed.count !== 1) {
    giftError('GIFT_VOUCHER_USED')
  }
}

/** Move reservation to a replacement checkout payment row (also matches booking id). */
export async function transferGiftVoucherReservationPayment(
  opts: { fromPaymentId: string; toPaymentId: string; bookingId?: string },
  db: DbClient = prisma,
) {
  if (!opts.fromPaymentId || !opts.toPaymentId || opts.fromPaymentId === opts.toPaymentId) return
  const or: Array<{ redeemedPaymentId: string } | { redeemedBookingId: string; redeemedPaymentId: string }> = [
    { redeemedPaymentId: opts.fromPaymentId },
  ]
  if (opts.bookingId) {
    or.push({ redeemedBookingId: opts.bookingId, redeemedPaymentId: opts.fromPaymentId })
  }
  await db.giftVoucherCode.updateMany({
    where: {
      status: 'RESERVED',
      OR: or,
    },
    data: { redeemedPaymentId: opts.toPaymentId },
  })
}

export type GiftVoucherFinalizeResult =
  | { finalized: false }
  | { finalized: true; giftVoucherId: string; giftAmountToman: number }

/** Free RESERVED gift tied to a cancelled unpaid booking (incl. series slot without paymentId). */
export async function releaseGiftVoucherReservationForBooking(
  bookingId: string,
  db: DbClient = prisma,
) {
  if (!bookingId) return
  if (!(db as Prisma.TransactionClient).giftVoucherCode?.updateMany) return
  if (await linkedPaymentsBlockGiftReservationRelease(
    { redeemedPaymentId: null, redeemedBookingId: bookingId },
    db,
  )) {
    return
  }
  await db.giftVoucherCode.updateMany({
    where: {
      status: 'RESERVED',
      redeemedBookingId: bookingId,
    },
    data: {
      status: 'ACTIVE',
      redeemedAt: null,
      redeemedByUserId: null,
      redeemedBookingId: null,
      redeemedPaymentId: null,
    },
  })
  const paymentClient = (db as Prisma.TransactionClient).payment
  if (paymentClient?.findFirst) {
    const unpaid = await paymentClient.findFirst({
      where: {
        bookingId,
        status: { in: ['PENDING_ONLINE', 'FAILED', 'PAY_AT_CLUB', 'PENDING_AT_CLUB'] },
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    })
    if (unpaid?.id) {
      await releaseGiftVoucherReservationForPayment(unpaid.id, db)
    }
  }
}

/** Free a reserved code when checkout / hold is abandoned without payment. */
export async function releaseGiftVoucherReservationForPayment(
  paymentId: string,
  db: DbClient = prisma,
) {
  if (!paymentId) return
  if (!(db as Prisma.TransactionClient).giftVoucherCode?.updateMany) return
  if (await linkedPaymentsBlockGiftReservationRelease(
    { redeemedPaymentId: paymentId, redeemedBookingId: null },
    db,
  )) {
    return
  }
  await db.giftVoucherCode.updateMany({
    where: {
      status: 'RESERVED',
      redeemedPaymentId: paymentId,
    },
    data: {
      status: 'ACTIVE',
      redeemedAt: null,
      redeemedByUserId: null,
      redeemedBookingId: null,
      redeemedPaymentId: null,
    },
  })
}

/** Finalize reserved code when payment is PAID — idempotent for REDEEMED same payment. */
export async function finalizeGiftVoucherForPaidPayment(
  paymentId: string,
  db: DbClient = prisma,
): Promise<GiftVoucherFinalizeResult> {
  const payment = await db.payment.findUnique({
    where: { id: paymentId },
    select: { id: true, status: true, metadataJson: true },
  })
  if (!payment || payment.status !== 'PAID') return { finalized: false }
  const meta = parsePaymentMetadata(payment.metadataJson)
  const giftVoucherId = typeof meta[GIFT_VOUCHER_META_ID_KEY] === 'string'
    ? meta[GIFT_VOUCHER_META_ID_KEY]
    : ''
  const redeemedAmountToman = giftVoucherAmountFromMeta(meta)
  if (!giftVoucherId || redeemedAmountToman <= 0) return { finalized: false }

  let result: GiftVoucherFinalizeResult = { finalized: false }

  const run = async (tx: Prisma.TransactionClient) => {
    const existing = await tx.giftVoucherCode.findUnique({
      where: { id: giftVoucherId },
      select: { id: true, status: true, redeemedPaymentId: true, campaignId: true },
    })
    if (!existing) return
    if (existing.status === 'REDEEMED' && existing.redeemedPaymentId === paymentId) {
      result = { finalized: true, giftVoucherId, giftAmountToman: redeemedAmountToman }
      return
    }
    if (existing.status !== 'RESERVED') return
    if (existing.redeemedPaymentId && existing.redeemedPaymentId !== paymentId) return

    const now = new Date()
    const claimed = await tx.giftVoucherCode.updateMany({
      where: {
        id: giftVoucherId,
        status: 'RESERVED',
        OR: [
          { redeemedPaymentId: paymentId },
          { redeemedPaymentId: null },
        ],
      },
      data: {
        status: 'REDEEMED',
        redeemedAt: now,
        redeemedPaymentId: paymentId,
      },
    })
    if (claimed.count !== 1) return

    await tx.giftVoucherCampaign.update({
      where: { id: existing.campaignId },
      data: { redeemedAmountToman: { increment: redeemedAmountToman } },
    })
    result = { finalized: true, giftVoucherId, giftAmountToman: redeemedAmountToman }
  }

  if (db === prisma) await prisma.$transaction(run)
  else await run(db as Prisma.TransactionClient)
  return result
}

export async function giftVoucherReservedByActivePayableCheckout(
  code: { status: string; redeemedPaymentId: string | null; redeemedBookingId: string | null },
  db: DbClient = prisma,
): Promise<boolean> {
  if (code.status !== 'RESERVED') return false
  if (await linkedPaymentsBlockGiftReservationRelease(code, db)) return true
  const paymentClient = (db as Prisma.TransactionClient).payment
  const bookingClient = (db as Prisma.TransactionClient).booking
  if (!paymentClient?.findUnique) return false
  const paymentId = code.redeemedPaymentId
  if (!paymentId) return Boolean(code.redeemedBookingId)
  const payment = await paymentClient.findUnique({
    where: { id: paymentId },
    select: { status: true, bookingId: true },
  })
  if (!payment) return false
  const { isPaymentPayableOnline } = await import('#shared/bookingPayment.ts')
  if (!isPaymentPayableOnline(payment.status)) return false
  if (!payment.bookingId && !code.redeemedBookingId) return true
  const bookingId = payment.bookingId || code.redeemedBookingId
  if (!bookingId) return true
  const booking = bookingClient?.findUnique
    ? await bookingClient.findUnique({
        where: { id: bookingId },
        select: { status: true },
      })
    : null
  return Boolean(booking && booking.status !== 'CANCELLED')
}

/** @deprecated Use reserveGiftVoucherCode + finalizeGiftVoucherForPaidPayment. */
export async function redeemGiftVoucherCode(
  tx: Prisma.TransactionClient,
  opts: {
    giftVoucherId: string
    userId: string
    bookingId: string
    paymentId: string
    redeemedAmountToman: number
    now?: Date
  },
) {
  await reserveGiftVoucherCode(tx, opts)
  const now = opts.now || new Date()
  const claimed = await tx.giftVoucherCode.updateMany({
    where: {
      id: opts.giftVoucherId,
      status: 'RESERVED',
      redeemedPaymentId: opts.paymentId,
    },
    data: {
      status: 'REDEEMED',
      redeemedAt: now,
    },
  })
  if (claimed.count !== 1) giftError('GIFT_VOUCHER_USED')
  const row = await tx.giftVoucherCode.findUniqueOrThrow({
    where: { id: opts.giftVoucherId },
    select: { campaignId: true },
  })
  await tx.giftVoucherCampaign.update({
    where: { id: row.campaignId },
    data: { redeemedAmountToman: { increment: opts.redeemedAmountToman } },
  })
}

/** Reverse platform marketing ledger row on paid cancel / full refund. */
export async function reverseGiftVoucherMarketingForPayment(
  paymentId: string,
  db: DbClient = prisma,
) {
  const ledger = (db as Prisma.TransactionClient).platformMarketingLedgerEntry
  if (!ledger?.findUnique) return

  const row = await ledger.findUnique({
    where: { paymentId },
    select: { id: true, amountToman: true, campaignId: true, reversedAt: true },
  })
  if (!row || row.reversedAt) return

  const run = async (tx: Prisma.TransactionClient) => {
    if (!tx.platformMarketingLedgerEntry?.updateMany) return
    const claimed = await tx.platformMarketingLedgerEntry.updateMany({
      where: { paymentId, reversedAt: null },
      data: { reversedAt: new Date() },
    })
    if (claimed.count !== 1) return
    if (row.campaignId) {
      await tx.giftVoucherCampaign.update({
        where: { id: row.campaignId },
        data: { redeemedAmountToman: { decrement: row.amountToman } },
      })
    }
  }

  if (db === prisma) await prisma.$transaction(run)
  else await run(db as Prisma.TransactionClient)
}

export async function assertCampaignBudgetForIssue(
  tx: Prisma.TransactionClient,
  campaignId: string,
  additionalToman: number,
) {
  await tx.$executeRaw`SELECT id FROM "GiftVoucherCampaign" WHERE id = ${campaignId} FOR UPDATE`
  const campaign = await tx.giftVoucherCampaign.findUniqueOrThrow({ where: { id: campaignId } })
  const add = Math.max(0, Math.floor(Number(additionalToman) || 0))
  if (add <= 0) giftError('GIFT_VOUCHER_INVALID_AMOUNT')
  if (campaign.issuedAmountToman + add > campaign.budgetCapToman) {
    giftError('GIFT_VOUCHER_CAMPAIGN_BUDGET_EXCEEDED', {
      budgetCapToman: campaign.budgetCapToman,
      issuedAmountToman: campaign.issuedAmountToman,
      requestedToman: add,
    })
  }
  return campaign
}

function assertVanityFormat(code: string, prefixStyle = false) {
  const verdict = prefixStyle
    ? evaluatePrefixedGiftVoucherCode(code)
    : evaluateVanityGiftVoucherCode(code)
  if (verdict.ok) return
  giftError('GIFT_VOUCHER_CODE_INVALID')
}

export async function planGiftVoucherCodesForIssue(
  tx: Prisma.TransactionClient,
  opts: {
    count: number
    codes?: string[]
    customCode?: string | null
    codePrefix?: string | null
  },
): Promise<string[]> {
  const count = Math.max(1, Math.min(500, Math.floor(Number(opts.count) || 1)))
  const explicit = (opts.codes || []).map((c) => normalizeGiftVoucherCode(c)).filter(Boolean)
  if (explicit.length) {
    if (explicit.length !== count) giftError('GIFT_VOUCHER_CODE_COUNT_MISMATCH')
    for (const code of explicit) assertVanityFormat(code, code.includes('-'))
    return explicit
  }

  const custom = opts.customCode ? normalizeVanityGiftVoucherCode(opts.customCode) : ''
  const prefixRaw = opts.codePrefix ? normalizeGiftVoucherBatchPrefix(opts.codePrefix) : ''

  if (count === 1 && custom) {
    assertVanityFormat(custom)
    return [custom]
  }
  if (count > 1 && custom) {
    giftError('GIFT_VOUCHER_USE_PREFIX_FOR_BATCH')
  }
  if (count === 1 && prefixRaw && !custom) {
    giftError('GIFT_VOUCHER_CODE_INVALID')
  }

  if (count > 1 && prefixRaw) {
    const prefixVerdict = evaluateGiftVoucherBatchPrefix(prefixRaw)
    if (!prefixVerdict.ok) giftError('GIFT_VOUCHER_CODE_INVALID')
    const { randomBytes } = await import('node:crypto')
    const planned: string[] = []
    for (let i = 0; i < count; i++) {
      let code = ''
      for (let attempt = 0; attempt < 8; attempt++) {
        const suffix = randomBytes(2).toString('hex').toUpperCase()
        code = formatPrefixedGiftVoucherCode(prefixRaw, suffix)
        if (!planned.includes(code)) {
          const exists = await tx.giftVoucherCode.findUnique({ where: { code } })
          if (!exists) break
        }
        code = ''
      }
      if (!code) giftError('GIFT_VOUCHER_CODE_GENERATE_FAILED')
      planned.push(code)
    }
    return planned
  }

  const { randomBytes } = await import('node:crypto')
  const planned: string[] = []
  for (let i = 0; i < count; i++) {
    let code = ''
    for (let attempt = 0; attempt < 6; attempt++) {
      const suffix = randomBytes(4).toString('hex').toUpperCase()
      code = normalizeGiftVoucherCode(`GV${suffix}`)
      if (!planned.includes(code)) {
        const exists = await tx.giftVoucherCode.findUnique({ where: { code } })
        if (!exists) break
      }
      code = ''
    }
    if (!code) giftError('GIFT_VOUCHER_CODE_GENERATE_FAILED')
    planned.push(code)
  }
  return planned
}

export async function issueGiftVoucherCodes(
  tx: Prisma.TransactionClient,
  opts: {
    campaign: GiftVoucherCampaign
    amountToman: number
    expiresAt: Date
    count: number
    codes?: string[]
    customCode?: string | null
    codePrefix?: string | null
  },
) {
  const count = Math.max(1, Math.min(500, Math.floor(Number(opts.count) || 1)))
  const amount = Math.max(0, Math.floor(Number(opts.amountToman) || 0))
  await assertCampaignBudgetForIssue(tx, opts.campaign.id, amount * count)

  const created: GiftVoucherCode[] = []
  const planned = await planGiftVoucherCodesForIssue(tx, {
    count,
    codes: opts.codes,
    customCode: opts.customCode,
    codePrefix: opts.codePrefix,
  })

  for (const code of planned) {
    try {
      const row = await tx.giftVoucherCode.create({
        data: {
          code,
          amountToman: amount,
          expiresAt: opts.expiresAt,
          campaignId: opts.campaign.id,
        },
      })
      created.push(row)
    }
    catch (err: unknown) {
      const codeName = typeof err === 'object' && err && 'code' in err
        ? String((err as { code?: string }).code)
        : ''
      if (codeName === 'P2002') giftError('GIFT_VOUCHER_CODE_DUPLICATE')
      throw err
    }
  }

  await tx.giftVoucherCampaign.update({
    where: { id: opts.campaign.id },
    data: { issuedAmountToman: { increment: amount * count } },
  })

  return created
}

/** Idempotent platform marketing expense row when gift-backed settlement runs. */
export async function ensureGiftVoucherMarketingLedger(
  tx: Prisma.TransactionClient,
  opts: {
    giftVoucherCodeId: string
    paymentId: string
    campaignId: string
    amountToman: number
  },
) {
  const existing = await tx.platformMarketingLedgerEntry.findUnique({
    where: { paymentId: opts.paymentId },
  })
  if (existing) {
    if (existing.reversedAt) return null
    return existing
  }
  const amount = Math.max(0, Math.floor(Number(opts.amountToman) || 0))
  if (amount <= 0) return null
  return tx.platformMarketingLedgerEntry.create({
    data: {
      kind: 'GIFT_VOUCHER',
      amountToman: amount,
      giftVoucherCodeId: opts.giftVoucherCodeId,
      paymentId: opts.paymentId,
      campaignId: opts.campaignId,
    },
  })
}