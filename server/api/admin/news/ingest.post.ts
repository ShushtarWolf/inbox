import { ingestNewsFeeds } from '../../../utils/newsIngest'

/** Cron / admin entry. Public pages also refresh when the catalog is empty or stale. */
export default defineEventHandler(async (event) => {
  requireAdminSecret(event)
  const result = await ingestNewsFeeds()
  return { ok: true, ...result }
})
