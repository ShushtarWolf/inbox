import { requireAdminSecret } from '../../../../../utils/adminAuth'
import { giftVoucherReservedByActivePayableCheckout } from '../../../../../utils/giftVouchers'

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
    if (current.status === 'RESERVED') {
      const pending = await giftVoucherReservedByActivePayableCheckout(current, tx)
      if (pending) {
        throw createError({ statusCode: 409, statusMessage: 'GIFT_VOUCHER_RESERVED_CHECKOUT_PENDING' })
      }
    }

    const revokeableStatuses: Array<'ACTIVE' | 'EXPIRED' | 'RESERVED'> =
      current.status === 'RESERVED' ? ['RESERVED'] : ['ACTIVE', 'EXPIRED']
    const claimed = await tx.giftVoucherCode.updateMany({
      where: { id, status: { in: revokeableStatuses } },
      data: {
        status: 'REVOKED',
        revokedAt: new Date(),
        redeemedAt: null,
        redeemedByUserId: null,
        redeemedBookingId: null,
        redeemedPaymentId: null,
      },
    })
    if (claimed.count !== 1) {
      if (current.status === 'REDEEMED') {
        throw createError({ statusCode: 409, statusMessage: 'Gift voucher already redeemed' })
      }
      throw createError({ statusCode: 409, statusMessage: 'GIFT_VOUCHER_REVOKE_CONFLICT' })
    }
    const updated = await tx.giftVoucherCode.findUniqueOrThrow({ where: { id } })
    if (current.status === 'ACTIVE' || current.status === 'EXPIRED' || current.status === 'RESERVED') {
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