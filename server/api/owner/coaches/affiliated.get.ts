import { listOwnerClubCoachAffiliations } from '../../../utils/ownerCoachInvite'

/** Coaches affiliated with the owner club (active or pending collaboration). */
export default defineEventHandler(async (event) => {
  const { club } = await requireOwnerClub(event, 'team')
  return listOwnerClubCoachAffiliations(club.id)
})