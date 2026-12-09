import { importClubListings, type ClubListingImportRow } from '../../../../utils/clubListingImport'

export default defineEventHandler(async (event) => {
  requireAdminSecret(event)
  const body = await readBody<{ listings?: ClubListingImportRow[]; dryRun?: boolean }>(event)
  const listings = body.listings
  if (!Array.isArray(listings) || !listings.length) {
    throw createError({ statusCode: 400, statusMessage: 'listings array required' })
  }
  if (listings.length > 500) {
    throw createError({ statusCode: 400, statusMessage: 'At most 500 listings per request' })
  }

  const result = await importClubListings(listings, { dryRun: body.dryRun === true })
  return {
    dryRun: body.dryRun === true,
    created: result.created,
    skipped: result.skipped,
  }
})