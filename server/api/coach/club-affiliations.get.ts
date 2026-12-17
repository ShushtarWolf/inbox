import { listCoachClubAffiliationInvites } from '../../utils/ownerCoachInvite'

/** Pending club collaboration invites for the signed-in coach. */
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'COACH')
  return listCoachClubAffiliationInvites(user.id)
})