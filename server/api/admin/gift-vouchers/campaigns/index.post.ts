import { requireAdminSecret } from '../../../../utils/adminAuth'

export default defineEventHandler(async (event) => {
  requireAdminSecret(event)
  const body = await readBody<{
    nameFa?: string
    noteFa?: string
    budgetCapToman?: number
  }>(event)
  const nameFa = typeof body?.nameFa === 'string' ? body.nameFa.trim() : ''
  if (!nameFa) {
    throw createError({ statusCode: 400, statusMessage: 'Campaign name required' })
  }
  const budgetCapToman = Math.max(0, Math.floor(Number(body?.budgetCapToman) || 0))
  if (budgetCapToman <= 0) {
    throw createError({ statusCode: 400, statusMessage: 'Budget cap required' })
  }
  const noteFa = typeof body?.noteFa === 'string' ? body.noteFa.trim() : null
  const campaign = await prisma.giftVoucherCampaign.create({
    data: { nameFa, noteFa: noteFa || undefined, budgetCapToman },
  })
  return { campaign: { ...campaign, createdAt: campaign.createdAt.toISOString() } }
})