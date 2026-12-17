import { acceptCoachClubAffiliation } from '../../../../utils/ownerCoachInvite'

export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'COACH')
  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Invalid input' })

  return acceptCoachClubAffiliation({ membershipId: id, coachUserId: user.id })
})