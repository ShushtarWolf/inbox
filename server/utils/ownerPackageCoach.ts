import { PUBLIC_COACH_WHERE } from './coaches'

/** Marketplace-approved coaches, plus coaches actively affiliated with this club. */
export async function listOwnerPackageCoaches(clubId: string) {
  const affiliated = await prisma.staffMembership.findMany({
    where: { clubId, role: 'COACH', active: true, coachId: { not: null } },
    select: { coachId: true },
  })
  const affiliatedIds = affiliated
    .map((row) => row.coachId)
    .filter((id): id is string => Boolean(id))

  return prisma.coach.findMany({
    where: {
      OR: [
        PUBLIC_COACH_WHERE,
        ...(affiliatedIds.length ? [{ id: { in: affiliatedIds } }] : []),
      ],
    },
    select: {
      id: true,
      nameFa: true,
      nameEn: true,
      sessionPrice: true,
      approvalStatus: true,
    },
    orderBy: [{ nameFa: 'asc' }, { nameEn: 'asc' }],
  })
}

/** A package may name an approved coach, or a coach this club has already affiliated. */
export async function findOwnerPackageCoach(clubId: string, coachId: string) {
  const coach = await prisma.coach.findUnique({
    where: { id: coachId },
    select: { id: true, approvalStatus: true },
  })
  if (!coach) return null
  if (coach.approvalStatus === 'APPROVED') return coach

  const membership = await prisma.staffMembership.findFirst({
    where: { clubId, coachId: coach.id, role: 'COACH', active: true },
    select: { id: true },
  })
  return membership ? coach : null
}
