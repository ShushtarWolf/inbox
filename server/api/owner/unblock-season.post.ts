import { applySeasonUnblock } from '../../utils/blockSeason'
import { rethrowSlotConflict } from '../../utils/prismaErrors'
import { resolveSeasonSessionsFromBody } from '../../utils/seasonRequestSessions'

export default defineEventHandler(async (event) => {
  const { club } = await requireOwnerClub(event, 'calendar')
  const body = await readBody<{
    acceptSkips?: boolean
  } & Record<string, unknown>>(event)

  try {
    const sessions = await resolveSeasonSessionsFromBody(club.id, body)
    return await applySeasonUnblock({
      clubId: club.id,
      sessions,
      acceptSkips: Boolean(body.acceptSkips),
    })
  } catch (err) {
    rethrowSlotConflict(err)
  }
})
