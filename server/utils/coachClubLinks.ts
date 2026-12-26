import { isListOnlyClub } from '#shared/listOnlyClub.ts'
import { prisma } from './prisma'
import { assertClubAcceptsTransactions } from './listOnlyClubGate'

export const COACH_COURT_SPORT_MISMATCH = 'COACH_COURT_SPORT_MISMATCH'

/** The signed-in coach's own profile, rejected unless the platform admin has accepted them. */
export async function requireApprovedCoach(userId: string) {
  const coach = await prisma.coach.findUnique({ where: { userId } })
  if (!coach) throw createError({ statusCode: 404, statusMessage: 'Coach profile not found' })
  if (coach.approvalStatus !== 'APPROVED') {
    throw createError({ statusCode: 403, statusMessage: 'COACH_NOT_APPROVED' })
  }
  return coach
}

/** Active club for coach court booking — no owner affiliation required. */
export async function requireActiveClub(clubId: string) {
  const club = await prisma.club.findFirst({
    where: { id: clubId, status: 'ACTIVE' },
  })
  if (!club) {
    throw createError({ statusCode: 404, statusMessage: 'Club not found' })
  }
  return club
}

/**
 * Club a coach may book now: listed, accepts online reservations, and has a court
 * of the coach's sport. No owner affiliation required.
 */
export async function requireCoachBookableClub(clubId: string, sportId: string) {
  const club = await prisma.club.findFirst({
    where: { id: clubId, status: 'ACTIVE', isUnlisted: false },
  })
  if (!club) {
    throw createError({ statusCode: 404, statusMessage: 'Club not found' })
  }
  assertClubAcceptsTransactions(club)
  const matchingCourt = await prisma.court.findFirst({
    where: { clubId: club.id, sportId },
    select: { id: true },
  })
  if (!matchingCourt) {
    throw createError({ statusCode: 409, statusMessage: COACH_COURT_SPORT_MISMATCH })
  }
  return club
}

export function assertCoachCourtSport(courtSportId: string, coachSportId: string) {
  if (courtSportId !== coachSportId) {
    throw createError({ statusCode: 409, statusMessage: COACH_COURT_SPORT_MISMATCH })
  }
}

export function isCoachBookableClubListing(club: {
  isUnlisted?: boolean | null
  credentialsJson?: string | null
  courts?: unknown[]
}) {
  if (club.isUnlisted) return false
  if (isListOnlyClub(club)) return false
  return (club.courts?.length ?? 0) > 0
}
