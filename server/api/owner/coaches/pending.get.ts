import { listOwnerClubCoachAffiliations } from '../../../utils/ownerCoachInvite'

/** Pending coach collaboration requests for this club. */
export default defineEventHandler(async (event) => {
  const { club } = await requireOwnerClub(event, 'team')
  const rows = await listOwnerClubCoachAffiliations(club.id)
  return rows.filter((row) => row.status === 'PENDING')
})