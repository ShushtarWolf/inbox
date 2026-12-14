import { loadMarketingLinkStatsForClub } from '../../../utils/clubMarketingLink'
import { publicSiteBase } from '../../../utils/siteBase'

export default defineEventHandler(async (event) => {
  const { club } = await requireOwnerClub(event, 'settings')
  const links = await loadMarketingLinkStatsForClub(club.id, publicSiteBase())
  return { links }
})