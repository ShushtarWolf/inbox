import { coachBookableClubWhere } from '#shared/coachClubBooking.ts'
import { isCoachBookableClubListing, requireApprovedCoach } from '../../utils/coachClubLinks'

/** Listed clubs a coach may book courts at, limited to the coach sport. */
export default defineEventHandler(async (event) => {
  assertCoachProductEnabled(event)
  const user = await requireRole(event, 'COACH')
  const coach = await requireApprovedCoach(user.id)

  const clubs = await prisma.club.findMany({
    where: coachBookableClubWhere(coach.sportId),
    orderBy: { nameFa: 'asc' },
    select: {
      id: true,
      nameFa: true,
      nameEn: true,
      city: true,
      isUnlisted: true,
      credentialsJson: true,
      courts: {
        where: { sportId: coach.sportId },
        select: { id: true, nameFa: true, nameEn: true },
      },
    },
  })

  return {
    clubs: clubs
      .filter((club) => isCoachBookableClubListing(club))
      .map(({ isUnlisted: _isUnlisted, credentialsJson: _credentialsJson, ...club }) => club),
  }
})
