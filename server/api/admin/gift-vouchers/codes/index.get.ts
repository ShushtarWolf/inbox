import { deriveGiftVoucherDisplayStatus } from '#shared/giftVoucher.ts'
import { requireAdminSecret } from '../../../../utils/adminAuth'

export default defineEventHandler(async (event) => {
  requireAdminSecret(event)
  const query = getQuery(event)
  const campaignId = typeof query.campaignId === 'string' ? query.campaignId : undefined
  const status = typeof query.status === 'string' ? query.status : undefined
  const q = typeof query.q === 'string' ? query.q.trim() : ''

  const rows = await prisma.giftVoucherCode.findMany({
    where: {
      ...(campaignId ? { campaignId } : {}),
      ...(status ? { status: status as 'ACTIVE' | 'REDEEMED' | 'EXPIRED' | 'REVOKED' } : {}),
      ...(q ? { code: { contains: q.toUpperCase() } } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: 300,
    include: {
      campaign: { select: { id: true, nameFa: true } },
      redeemedByUser: { select: { id: true, phone: true, name: true, nameFamily: true } },
      redeemedBooking: { select: { id: true } },
    },
  })

  const now = new Date()
  return {
    codes: rows.map((row) => ({
      id: row.id,
      code: row.code,
      amountToman: row.amountToman,
      expiresAt: row.expiresAt.toISOString(),
      status: deriveGiftVoucherDisplayStatus({ status: row.status, expiresAt: row.expiresAt, now }),
      campaign: row.campaign,
      redeemedAt: row.redeemedAt?.toISOString() || null,
      redeemedBy: row.redeemedByUser
        ? {
            id: row.redeemedByUser.id,
            phone: row.redeemedByUser.phone,
            name: row.redeemedByUser.name,
            nameFamily: row.redeemedByUser.nameFamily,
          }
        : null,
      redeemedBookingId: row.redeemedBookingId,
      redeemedPaymentId: row.redeemedPaymentId,
      createdAt: row.createdAt.toISOString(),
    })),
  }
})