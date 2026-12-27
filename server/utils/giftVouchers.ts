import { createError } from 'h3'
import type { GiftVoucherCode, GiftVoucherCampaign, Prisma } from '@prisma/client'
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
  normalizeGiftVoucherBatchPrefix,
  normalizeGiftVoucherCode,
  normalizeVanityGiftVoucherCode,
} from '#shared/giftVoucher.ts'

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

/** Atomic one-time redeem — fails if already claimed or no longer ACTIVE. */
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
  const now = opts.now || new Date()
  const claimed = await tx.giftVoucherCode.updateMany({
    where: {
      id: opts.giftVoucherId,
      status: 'ACTIVE',
      expiresAt: { gt: now },
    },
    data: {
      status: 'REDEEMED',
      redeemedAt: now,
      redeemedByUserId: opts.userId,
      redeemedBookingId: opts.bookingId,
      redeemedPaymentId: opts.paymentId,
    },
  })
  if (claimed.count !== 1) {
    giftError('GIFT_VOUCHER_USED')
  }
  const row = await tx.giftVoucherCode.findUniqueOrThrow({
    where: { id: opts.giftVoucherId },
    select: { campaignId: true },
  })
  await tx.giftVoucherCampaign.update({
    where: { id: row.campaignId },
    data: { redeemedAmountToman: { increment: opts.redeemedAmountToman } },
  })
}

export async function assertCampaignBudgetForIssue(
  tx: Prisma.TransactionClient,
  campaignId: string,
  additionalToman: number,
) {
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
  if (existing) return existing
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