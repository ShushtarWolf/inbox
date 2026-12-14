import { generateUniqueMarketingCode, loadMarketingLinkStatsForClub } from '../../../utils/clubMarketingLink'
import { publicSiteBase } from '../../../utils/siteBase'
import { marketingLinkPublicPath } from '#shared/clubMarketingLink.ts'

export default defineEventHandler(async (event) => {
  const { club } = await requireOwnerClub(event, 'settings')
  const body = await readBody<{ label?: string }>(event)
  const label = String(body?.label || '').trim()
  if (!label) throw createError({ statusCode: 400, statusMessage: 'label required' })

  const code = await generateUniqueMarketingCode()
  await prisma.clubMarketingLink.create({
    data: { clubId: club.id, code, label },
  })

  const links = await loadMarketingLinkStatsForClub(club.id, publicSiteBase())
  const created = links.find((l) => l.code === code)
  return {
    code,
    path: marketingLinkPublicPath(code),
    links,
    link: created,
  }
})