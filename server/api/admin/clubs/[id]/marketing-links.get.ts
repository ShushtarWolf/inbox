import { requireAdminSecret } from '../../../../utils/adminAuth'
import { loadMarketingLinkStatsForClub } from '../../../../utils/clubMarketingLink'
import { publicSiteBase } from '../../../../utils/siteBase'

export default defineEventHandler(async (event) => {
  requireAdminSecret(event)
  const clubId = String(getRouterParam(event, 'id') || '')
  if (!clubId) throw createError({ statusCode: 400, statusMessage: 'Club id required' })

  const club = await prisma.club.findUnique({ where: { id: clubId }, select: { id: true } })
  if (!club) throw createError({ statusCode: 404, statusMessage: 'Club not found' })

  const links = await loadMarketingLinkStatsForClub(clubId, publicSiteBase())
  return { links }
})