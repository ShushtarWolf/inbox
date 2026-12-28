import { requireAdminSecret } from '../../../../utils/adminAuth'

export default defineEventHandler(async (event) => {
  requireAdminSecret(event)
  const campaigns = await prisma.giftVoucherCampaign.findMany({
    orderBy: { createdAt: 'desc' },
    take: 200,
    include: {
      _count: { select: { codes: true } },
    },
  })
  return {
    campaigns: campaigns.map((c) => ({
      id: c.id,
      nameFa: c.nameFa,
      noteFa: c.noteFa,
      budgetCapToman: c.budgetCapToman,
      issuedAmountToman: c.issuedAmountToman,
      redeemedAmountToman: c.redeemedAmountToman,
      codeCount: c._count.codes,
      createdAt: c.createdAt.toISOString(),
    })),
  }
})