import { requireAdminSecret } from '../../../../utils/adminAuth'
import { generateUniqueMarketingCode, loadMarketingLinkStatsForClub } from '../../../../utils/clubMarketingLink'
import { publicSiteBase } from '../../../../utils/siteBase'
import { marketingLinkPublicPath } from '#shared/clubMarketingLink.ts'

export default defineEventHandler(async (event) => {
  requireAdminSecret(event)
  const clubId = String(getRouterParam(event, 'id') || '')
  if (!clubId) throw createError({ statusCode: 400, statusMessage: 'Club id required' })

  const body = await readBody<{ label?: string }>(event)
  const label = String(body?.label || '').trim()
  if (!label) throw createError({ statusCode: 400, statusMessage: 'label required' })

  const club = await prisma.club.findUnique({ where: { id: clubId }, select: { id: true } })
  if (!club) throw createError({ statusCode: 404, statusMessage: 'Club not found' })

  const code = await generateUniqueMarketingCode()
  await prisma.clubMarketingLink.create({
    data: { clubId, code, label },
  })

  const links = await loadMarketingLinkStatsForClub(clubId, publicSiteBase())
  const created = links.find((l) => l.code === code)
  return {
    code,
    path: marketingLinkPublicPath(code),
    links,
    link: created,
  }
})