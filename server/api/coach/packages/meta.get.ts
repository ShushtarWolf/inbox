import { coachBookableClubWhere } from '#shared/coachClubBooking.ts'
import { assertPackagesEnabled } from '../../../utils/packagesGate'
import {
  isCoachBookableClubListing,
  requireApprovedCoach,
  requireCoachBookableClub,
} from '../../../utils/coachClubLinks'

/** Packages-only: listed bookable clubs + courts of the signed-in coach sport. */
export default defineEventHandler(async (event) => {
  assertPackagesEnabled(event)
  const user = await requireRole(event, 'COACH')
  const coach = await requireApprovedCoach(user.id)
  const query = getQuery(event)
  const clubId = typeof query.clubId === 'string' ? query.clubId : ''

  const clubs = await prisma.club.findMany({
    where: coachBookableClubWhere(coach.sportId),
    orderBy: { nameFa: 'asc' },
    select: {
      id: true,
      nameFa: true,
      nameEn: true,
      isUnlisted: true,
      credentialsJson: true,
      courts: {
        where: { sportId: coach.sportId },
        select: { id: true, nameFa: true, nameEn: true },
      },
    },
  })

  const bookable = clubs
    .filter((club) => isCoachBookableClubListing(club))
    .map(({ isUnlisted: _isUnlisted, credentialsJson: _credentialsJson, ...club }) => club)

  if (clubId) {
    await requireCoachBookableClub(clubId, coach.sportId)
    const club = bookable.find((c) => c.id === clubId)
    return {
      clubId,
      courts: club?.courts || [],
      clubs: bookable.map((c) => ({ id: c.id, nameFa: c.nameFa, nameEn: c.nameEn })),
    }
  }

  return {
    clubs: bookable.map((c) => ({
      id: c.id,
      nameFa: c.nameFa,
      nameEn: c.nameEn,
      courts: c.courts,
    })),
  }
})
