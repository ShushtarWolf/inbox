import { sortStudentDiscountPrograms } from '#shared/studentCardTier.ts'

export default defineEventHandler(async (event) => {
  const { club } = await requireOwnerClub(event, 'settings')
  const rows = await prisma.discountProgram.findMany({
    where: { clubId: club.id },
    orderBy: { createdAt: 'desc' },
    include: {
      _count: {
        select: {
          applications: { where: { status: 'PENDING' } },
          memberships: { where: { revokedAt: null } },
        },
      },
    },
  })
  return sortStudentDiscountPrograms(rows)
})
