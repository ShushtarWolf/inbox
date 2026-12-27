import { requireAdminSecret } from '../../../../../utils/adminAuth'

export default defineEventHandler(async (event) => {
  requireAdminSecret(event)
  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'id required' })

  const row = await prisma.$transaction(async (tx) => {
    const current = await tx.giftVoucherCode.findUnique({ where: { id } })
    if (!current) throw createError({ statusCode: 404, statusMessage: 'Not found' })
    if (current.status === 'REDEEMED') {
      throw createError({ statusCode: 409, statusMessage: 'Gift voucher already redeemed' })
    }
    if (current.status === 'REVOKED') return current

    const updated = await tx.giftVoucherCode.update({
      where: { id },
      data: { status: 'REVOKED', revokedAt: new Date() },
    })
    if (current.status === 'ACTIVE' || current.status === 'EXPIRED') {
      await tx.giftVoucherCampaign.update({
        where: { id: current.campaignId },
        data: { issuedAmountToman: { decrement: current.amountToman } },
      })
    }
    return updated
  })

  return {
    code: {
      id: row.id,
      status: row.status,
      revokedAt: row.revokedAt?.toISOString() || null,
    },
  }
})