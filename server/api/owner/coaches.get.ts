import { PUBLIC_COACH_WHERE } from '../../utils/coaches'

/**
 * Approved coaches for owner desk pickers (packages, calendar reserve).
 * Coaches are marketplace-independent — any approved coach can be tagged on a club booking.
 *
 * Always returns the list when the owner can open the desk: package create must
 * keep the coach picker usable even while PILOT_NO_COACH hides athlete coach product.
 * Calendar UI still gates coach session type with pilotNoCoach on the client.
 */
export default defineEventHandler(async (event) => {
  await requireOwnerClub(event, 'calendar')

  return prisma.coach.findMany({
    where: PUBLIC_COACH_WHERE,
    select: {
      id: true,
      nameFa: true,
      nameEn: true,
      sessionPrice: true,
    },
    orderBy: [{ nameFa: 'asc' }, { nameEn: 'asc' }],
  })
})
