import { parseProofUrls } from '../../../utils/discountMemberships'

export default defineEventHandler(async (event) => {
  const { club } = await requireOwnerClub(event, 'settings')
  const rows = await prisma.discountMembership.findMany({
    where: { clubId: club.id, revokedAt: null },
    orderBy: { approvedAt: 'desc' },
    take: 200,
    include: {
      user: { select: { id: true, name: true, phone: true } },
      program: {
        select: {
          id: true,
          titleFa: true,
          titleEn: true,
          active: true,
          verificationKind: true,
          studentCardTier: true,
        },
      },
    },
  })

  const approvedApps = rows.length
    ? await prisma.discountApplication.findMany({
        where: {
          clubId: club.id,
          status: 'APPROVED',
          OR: rows.map((row) => ({
            programId: row.programId,
            userId: row.userId,
          })),
        },
        select: {
          programId: true,
          userId: true,
          proofUrlsJson: true,
          fullName: true,
          studentNumber: true,
          ownershipConfirmed: true,
          ownershipConfirmedAt: true,
        },
      })
    : []

  const appByPair = new Map(
    approvedApps.map((app) => [`${app.programId}:${app.userId}`, app] as const),
  )

  return rows.map((row) => {
    const app = appByPair.get(`${row.programId}:${row.userId}`)
    return {
      id: row.id,
      percent: row.percent,
      labelFa: row.labelFa,
      labelEn: row.labelEn,
      approvedAt: row.approvedAt.toISOString(),
      expiresAt: row.expiresAt?.toISOString() || null,
      user: row.user,
      program: row.program,
      proofUrls: app ? parseProofUrls(app.proofUrlsJson) : [],
      fullName: app?.fullName ?? null,
      studentNumber: app?.studentNumber ?? null,
      ownershipConfirmed: app?.ownershipConfirmed ?? false,
      ownershipConfirmedAt: app?.ownershipConfirmedAt?.toISOString() || null,
    }
  })
})
