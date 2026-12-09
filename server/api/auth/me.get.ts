export default defineEventHandler(async (event) => {
  const session = await getUserSession(event)
  if (!session?.user) return { user: null }
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      email: true,
      name: true,
      nameFamily: true,
      nameEn: true,
      role: true,
      secondaryRole: true,
      tertiaryRole: true,
      phone: true,
      locale: true,
      gender: true,
      avatarUrl: true,
      coachProfile: { select: { photo: true, approvalStatus: true } },
      memberships: {
        // Staff must see every club they belong to (including unlisted) for owner desk nav.
        where: { active: true },
        select: {
          role: true,
          isPrimary: true,
          permissionsJson: true,
          club: {
            select: {
              id: true,
              slug: true,
              nameFa: true,
              nameEn: true,
              image: true,
              status: true,
              _count: { select: { coaches: true } },
            },
          },
        },
      },
    },
  })
  if (!user) return { user: null }
  const { coachProfile, ...rest } = user
  return {
    user: {
      ...rest,
      avatarUrl: rest.avatarUrl || coachProfile?.photo || null,
      coachApprovalStatus: coachProfile?.approvalStatus || null,
    },
  }
})
