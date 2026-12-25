import { COACH_BOOKABLE_CLUB_WHERE } from '#shared/clubDirectory.ts'

/** Partner clubs a coach may book courts at — no owner affiliation. */
export default defineEventHandler(async (event) => {
  assertCoachProductEnabled(event)
  await requireRole(event, 'COACH')

  const clubs = await prisma.club.findMany({
    where: COACH_BOOKABLE_CLUB_WHERE,
    orderBy: { nameFa: 'asc' },
    select: {
      id: true,
      nameFa: true,
      nameEn: true,
      city: true,
      courts: { select: { id: true, nameFa: true, nameEn: true } },
    },
  })

  return { clubs }
})
