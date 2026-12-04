import { previewSeasonUnblock } from '../../utils/blockSeason'
import { resolveSeasonSessionsFromBody } from '../../utils/seasonRequestSessions'

/** Dry-run season-range unblock (date range + weekly pattern like season reserve). */
export default defineEventHandler(async (event) => {
  const { club } = await requireOwnerClub(event, 'calendar')
  const body = await readBody(event)
  const sessions = await resolveSeasonSessionsFromBody(club.id, body)
  const result = await previewSeasonUnblock({ clubId: club.id, sessions })
  return {
    willUnblockCount: result.willUnblockCount,
    skippedCount: result.skippedCount,
    willUnblock: result.willUnblock,
    conflicts: result.conflicts,
  }
})
