import { resolveClubSlugAlias } from '#shared/clubSlugAliases.ts'
import {
  type ClubReviewEligibilityCode,
  clubReviewPublicWhere,
  isBookingEligibleForClubReview,
} from '#shared/clubReview.ts'
import { isPastAttendedVisit } from '../../../utils/contactSync'

export default defineEventHandler(async (event) => {
  const slug = resolveClubSlugAlias(getRouterParam(event, 'slug') || '')
  const query = getQuery(event)
  const bookingId = typeof query.bookingId === 'string' ? query.bookingId.trim() : ''

  const club = await prisma.club.findUnique({
    where: { slug },
    select: { id: true, status: true },
  })
  if (!club || club.status !== 'ACTIVE') {
    throw createError({ statusCode: 404, statusMessage: 'Club not found' })
  }

  let code: ClubReviewEligibilityCode = 'not_athlete'
  let eligibleBookingId: string | null = null

  const session = await readUserSessionSafe(event)
  const userId = session?.user?.id

  if (userId) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, disabledAt: true },
    })
    if (!user || user.disabledAt || user.role !== 'ATHLETE') {
      code = 'not_athlete'
    }
    else if (bookingId) {
      const booking = await prisma.booking.findUnique({
        where: { id: bookingId },
        include: {
          review: { select: { id: true } },
          slot: { select: { date: true, startTime: true, court: { select: { clubId: true } } } },
        },
      })
      if (!booking || booking.userId !== user.id) {
        code = 'booking_not_eligible'
      }
      else if (booking.slot.court.clubId !== club.id) {
        code = 'wrong_club'
      }
      else if (booking.review?.id) {
        code = 'already_reviewed'
      }
      else if (!isPastAttendedVisit(booking)) {
        code = 'booking_not_eligible'
      }
      else {
        code = 'eligible'
        eligibleBookingId = booking.id
      }
    }
    else {
      const candidates = await prisma.booking.findMany({
        where: {
          userId: user.id,
          status: { not: 'CANCELLED' },
          slot: { court: { clubId: club.id } },
        },
        include: {
          review: { select: { id: true } },
          slot: { select: { date: true, startTime: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 40,
      })
      const match = candidates.find((row) => isBookingEligibleForClubReview(row))
      if (match) {
        code = 'eligible'
        eligibleBookingId = match.id
      }
      else if (candidates.some((row) => row.review?.id)) {
        code = 'already_reviewed'
      }
      else {
        const anyPast = candidates.some((row) => isPastAttendedVisit(row))
        code = anyPast ? 'already_reviewed' : 'no_past_visit'
      }
    }
  }

  const visibleCount = await prisma.review.count({
    where: clubReviewPublicWhere(club.id),
  })

  return {
    code,
    eligibleBookingId,
    reviewCount: visibleCount,
  }
})