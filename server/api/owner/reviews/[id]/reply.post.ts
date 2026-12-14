import { normalizeReviewText, REVIEW_OWNER_REPLY_MAX } from '#shared/clubReview.ts'

export default defineEventHandler(async (event) => {
  const { club } = await requireOwnerClub(event, 'settings')
  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Missing review id' })

  const body = await readBody<{ reply?: string }>(event)
  const reply = normalizeReviewText(body?.reply, REVIEW_OWNER_REPLY_MAX)
  if (!reply) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid reply' })
  }

  const review = await prisma.review.findFirst({
    where: { id, clubId: club.id, targetType: 'CLUB', hiddenAt: null },
    select: { id: true, ownerReply: true },
  })
  if (!review) throw createError({ statusCode: 404, statusMessage: 'Review not found' })
  if (review.ownerReply) {
    throw createError({ statusCode: 409, statusMessage: 'Reply already posted' })
  }

  const updated = await prisma.review.update({
    where: { id: review.id },
    data: { ownerReply: reply, ownerRepliedAt: new Date() },
    select: {
      id: true,
      ownerReply: true,
      ownerRepliedAt: true,
    },
  })
  return { ok: true, review: updated }
})