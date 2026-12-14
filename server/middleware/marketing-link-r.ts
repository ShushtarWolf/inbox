import { shouldTryMarketingLinkRoute } from '#shared/clubMarketingLink.ts'
import { logMarketingLinkError, recordMarketingLinkClick } from '../utils/clubMarketingLink.ts'

/**
 * GET/HEAD /r/:code — short marketing codes only; receipt tokens pass through to the SPA.
 */
export default defineEventHandler(async (event) => {
  if (event.method !== 'GET' && event.method !== 'HEAD') return
  const path = event.path.split('?')[0] || ''
  const match = path.match(/^\/r\/([^/]+)\/?$/)
  if (!match) return

  const rawCode = match[1]!
  if (!shouldTryMarketingLinkRoute(rawCode)) return

  const code = decodeURIComponent(rawCode).trim().toLowerCase()
  try {
    const link = await prisma.clubMarketingLink.findUnique({
      where: { code },
      select: { id: true, club: { select: { slug: true, status: true } } },
    })
    if (!link || link.club.status !== 'ACTIVE') return

    await recordMarketingLinkClick(event, link.id)

    const slug = link.club.slug
    const dest = `/clubs/${encodeURIComponent(slug)}?inbox_mref=${encodeURIComponent(link.id)}`
    return sendRedirect(event, dest, 302)
  }
  catch (err) {
    logMarketingLinkError('middleware', err)
    return
  }
})