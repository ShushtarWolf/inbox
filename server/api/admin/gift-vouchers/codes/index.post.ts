import { requireAdminSecret } from '../../../../utils/adminAuth'
import { issueGiftVoucherCodes } from '../../../../utils/giftVouchers'

export default defineEventHandler(async (event) => {
  requireAdminSecret(event)
  const body = await readBody<{
    campaignId?: string
    nameFa?: string
    noteFa?: string
    budgetCapToman?: number
    amountToman?: number
    expiresAt?: string
    count?: number
    codes?: string[]
    /** Single vanity code when count = 1. */
    customCode?: string
    /** Batch prefix (e.g. GOLZAN → GOLZAN-XXXX) when count > 1. */
    codePrefix?: string
  }>(event)

  const amountToman = Math.max(0, Math.floor(Number(body?.amountToman) || 0))
  const expiresAtRaw = typeof body?.expiresAt === 'string' ? body.expiresAt : ''
  const expiresAt = new Date(expiresAtRaw)
  if (amountToman <= 0 || Number.isNaN(expiresAt.getTime())) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid gift voucher issue payload' })
  }

  const count = Math.max(1, Math.min(500, Math.floor(Number(body?.count) || 1)))

  const created = await prisma.$transaction(async (tx) => {
    let campaignId = typeof body?.campaignId === 'string' ? body.campaignId : ''
    let campaign
    if (campaignId) {
      campaign = await tx.giftVoucherCampaign.findUniqueOrThrow({ where: { id: campaignId } })
    }
    else {
      const nameFa = typeof body?.nameFa === 'string' ? body.nameFa.trim() : ''
      const budgetCapToman = Math.max(0, Math.floor(Number(body?.budgetCapToman) || 0))
      if (!nameFa || budgetCapToman <= 0) {
        throw createError({ statusCode: 400, statusMessage: 'Campaign required' })
      }
      campaign = await tx.giftVoucherCampaign.create({
        data: {
          nameFa,
          noteFa: typeof body?.noteFa === 'string' ? body.noteFa.trim() || undefined : undefined,
          budgetCapToman,
        },
      })
    }

    const rows = await issueGiftVoucherCodes(tx, {
      campaign,
      amountToman,
      expiresAt,
      count,
      codes: Array.isArray(body?.codes) ? body.codes : undefined,
      customCode: typeof body?.customCode === 'string' ? body.customCode : undefined,
      codePrefix: typeof body?.codePrefix === 'string' ? body.codePrefix : undefined,
    })
    return rows
  })

  return {
    codes: created.map((c) => ({
      id: c.id,
      code: c.code,
      amountToman: c.amountToman,
      expiresAt: c.expiresAt.toISOString(),
      campaignId: c.campaignId,
    })),
  }
})