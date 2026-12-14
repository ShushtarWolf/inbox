import { assignPublicCoachSlugs, resolveCoachIdFromPublicSegment } from './coachPublicSlug'

/** Only admin-accepted coaches are listed publicly or bookable. */
export const PUBLIC_COACH_WHERE = { approvalStatus: 'APPROVED' } as const

export function assertCoachApproved(coach: { approvalStatus: string }) {
  if (coach.approvalStatus === 'APPROVED') return
  throw createError({ statusCode: 404, statusMessage: 'Coach not found' })
}

export async function findCoachByIdOrSlug(idOrSlug: string) {
  const coach = await prisma.coach.findUnique({ where: { id: idOrSlug } })
  if (coach) return coach

  const candidates = await prisma.coach.findMany({
    where: PUBLIC_COACH_WHERE,
    select: { id: true, nameEn: true },
  })
  const coachId = resolveCoachIdFromPublicSegment(idOrSlug, candidates)
  if (!coachId) return null

  return prisma.coach.findUnique({ where: { id: coachId } })
}

export async function listPublicCoachSlugSources() {
  return prisma.coach.findMany({
    where: PUBLIC_COACH_WHERE,
    select: { id: true, nameEn: true },
  })
}

export async function buildPublicCoachSlugMap() {
  return assignPublicCoachSlugs(await listPublicCoachSlugSources())
}
