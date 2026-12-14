import { clubReviewPublicWhere } from '#shared/clubReview.ts'

export default defineEventHandler(async (event) => {
  const { club } = await requireOwnerClub(event, 'settings')
  const query = getQuery(event)
  const page = Math.max(1, Number(query.page) || 1)
  const pageSize = Math.min(50, Math.max(1, Number(query.pageSize) || 20))
  const skip = (page - 1) * pageSize

  const where = { ...clubReviewPublicWhere(club.id) }
  const [total, reviews] = await Promise.all([
    prisma.review.count({ where }),
    prisma.review.findMany({
      where,
      orderBy: { publishedAt: 'desc' },
      skip,
      take: pageSize,
      select: {
        id: true,
        rating: true,
        body: true,
        title: true,
        authorName: true,
        isVerified: true,
        publishedAt: true,
        ownerReply: true,
        ownerRepliedAt: true,
        hiddenAt: true,
        bookingId: true,
      },
    }),
  ])

  return { reviews, page, pageSize, total, hasMore: skip + reviews.length < total }
})