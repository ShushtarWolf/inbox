import { publishListOnlyClubs, type ListingPublishClubInput } from '../../../../utils/clubListingPublish'

/**
 * Publish or unpublish list-only clubs (credentialsJson `published: true`).
 * Header: x-admin-secret
 */
export default defineEventHandler(async (event) => {
  requireAdminSecret(event)
  const body = await readBody<{
    action?: 'publish' | 'unpublish'
    clubIds?: string[]
    dryRun?: boolean
    clubs?: ListingPublishClubInput[]
  }>(event)

  if (body.action !== 'publish' && body.action !== 'unpublish') {
    throw createError({ statusCode: 400, statusMessage: 'action must be publish or unpublish' })
  }
  const clubIds = body.clubIds
  if (!Array.isArray(clubIds) || !clubIds.length) {
    throw createError({ statusCode: 400, statusMessage: 'clubIds array required' })
  }

  return publishListOnlyClubs(clubIds, body.action, {
    dryRun: body.dryRun === true,
    clubs: body.clubs,
  })
})