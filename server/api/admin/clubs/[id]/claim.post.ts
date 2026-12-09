import { assignAddedRole, hasRole } from '#shared/roles.ts'
import { randomBytes } from 'node:crypto'
import { ALL_OWNER_PERMISSIONS } from '#shared/ownerPermissions.ts'
import { PILOT_COURT_PRICE } from '#shared/pilotClub.ts'
import { toFaDigits } from '#shared/courtBulk.ts'
import { hashSecret } from '../../../../utils/password'
import { assertClubIsListOnlyForClaim } from '../../../../utils/clubListingImport'

export default defineEventHandler(async (event) => {
  requireAdminSecret(event)
  const id = getRouterParam(event, 'id')
  const body = await readBody<{ ownerEmail?: string; ownerPhone?: string }>(event)
  const ownerEmail = body.ownerEmail?.trim().toLowerCase()
  if (!id || !ownerEmail) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid input' })
  }

  const club = await prisma.club.findUnique({
    where: { id },
    select: {
      id: true,
      slug: true,
      nameFa: true,
      credentialsJson: true,
      ownerId: true,
      _count: { select: { courts: true } },
    },
  })
  if (!club) {
    throw createError({ statusCode: 404, statusMessage: 'Club not found' })
  }

  const listing = assertClubIsListOnlyForClaim(club)
  if (club._count.courts > 0) {
    throw createError({ statusCode: 409, statusMessage: 'Club already has courts' })
  }

  const sport = await prisma.sport.findFirst({
    where: { slug: listing.sportSlug },
  })
  if (!sport) {
    throw createError({ statusCode: 503, statusMessage: 'Sport catalog not seeded' })
  }

  let user = await prisma.user.findUnique({ where: { email: ownerEmail } })
  const tempPassword = randomBytes(12).toString('base64url')
  const isNewUser = !user

  const result = await prisma.$transaction(async (tx) => {
    if (!user) {
      user = await tx.user.create({
        data: {
          email: ownerEmail,
          name: club.nameFa.slice(0, 40),
          nameFamily: '',
          role: 'CLUB_ADMIN',
          passwordHash: hashSecret(tempPassword),
          locale: 'fa',
        },
      })
    } else if (!hasRole(user, 'CLUB_ADMIN')) {
      const assigned = assignAddedRole(user, 'CLUB_ADMIN')
      if (!assigned) {
        throw createError({ statusCode: 409, statusMessage: 'USER_ROLE_SLOT_FULL' })
      }
      user = await tx.user.update({
        where: { id: user.id },
        data: {
          role: assigned.role,
          secondaryRole: assigned.secondaryRole,
          tertiaryRole: assigned.tertiaryRole,
        },
      })
    }

    await tx.court.create({
      data: {
        nameFa: `زمین ${toFaDigits(1)}`,
        nameEn: 'Court 1',
        price: PILOT_COURT_PRICE,
        clubId: club.id,
        sportId: sport.id,
      },
    })

    const updated = await tx.club.update({
      where: { id: club.id },
      data: {
        ownerId: user.id,
        credentialsJson: null,
        priceFrom: PILOT_COURT_PRICE,
        waitlistEnabled: true,
      },
      select: { id: true, slug: true, nameFa: true },
    })

    await tx.staffMembership.create({
      data: {
        userId: user!.id,
        clubId: club.id,
        role: 'OWNER',
        permissionsJson: JSON.stringify(ALL_OWNER_PERMISSIONS),
        active: true,
        isPrimary: true,
      },
    })

    return { club: updated, user, isNewUser }
  })

  return {
    clubId: result.club.id,
    clubSlug: result.club.slug,
    ownerEmail: result.user.email,
    temporaryPassword: result.isNewUser ? tempPassword : undefined,
    claimed: true,
  }
})