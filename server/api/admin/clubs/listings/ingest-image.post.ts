import { readIngestClubListingImageFromEvent } from '../../../../utils/clubListingIngestImage'

/**
 * Store a list-only club logo (photo) or gallery cover from multipart upload or remote sourceUrl.
 * Header: x-admin-secret
 *
 * JSON: { clubId, role: "photo"|"cover", sourceUrl? | storedUrl? }
 * Multipart: clubId, role, file? and/or sourceUrl
 */
export default defineEventHandler(async (event) => {
  requireAdminSecret(event)
  return readIngestClubListingImageFromEvent(event)
})