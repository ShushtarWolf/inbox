import { isPastAttendedVisit } from '../../utils/contactSync'
import { enforceRateLimit } from '../../utils/rateLimit'
import { syncClubReviewAggregate } from '../../utils/clubReviewSync'
import {
  normalizeReviewRating,
  normalizeReviewText,
  REVIEW_BODY_MAX,
} from '#shared/clubReview.ts'
import { resolveUserDisplayName } from '#shared/userName.ts'

export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'ATHLETE')
  await enforceRateLimit(event, 'reviews:submit')

  const body = await readBody<{ bookingId?: string; rating?: number; body?: string; title?: string }>(event)
  const bookingId = typeof body.bookingId === 'string' ? body.bookingId.trim() : ''
  const rating = normalizeReviewRating(body.rating)
  const text = normalizeReviewText(body.body, REVIEW_BODY_MAX)
  const title = normalizeReviewText(body.title, 120)

  if (!bookingId || rating == null) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid review input' })
  }

  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: {
      review: { select: { id: true } },
      slot: { include: { court: { include: { club: true } } } },
    },
  })
  if (!booking || booking.userId !== user.id) {
    throw createError({ statusCode: 404, statusMessage: 'Booking not found' })
  }
  if (booking.review?.id) {
    throw createError({ statusCode: 409, statusMessage: 'Review already submitted' })
  }
  if (!isPastAttendedVisit(booking)) {
    throw createError({ statusCode: 400, statusMessage: 'Booking not eligible for review' })
  }

  const club = booking.slot.court.club
  const authorName = resolveUserDisplayName(user) || user.name || 'ورزشکار'

  const review = await prisma.$transaction(async (tx) => {
    const created = await tx.review.create({
      data: {
        targetType: 'CLUB',
        clubId: club.id,
        bookingId: booking.id,
        authorUserId: user.id,
        authorName,
        rating,
        title: title || null,
        body: text,
        isVerified: true,
      },
      select: {
        id: true,
        rating: true,
        body: true,
        title: true,
        publishedAt: true,
        clubId: true,
      },
    })
    await syncClubReviewAggregate(tx, club.id)
    return created
  })

  return { ok: true, review }
})