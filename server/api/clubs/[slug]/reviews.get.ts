import { resolveClubSlugAlias } from '#shared/clubSlugAliases.ts'
import { clubReviewPublicWhere, REVIEW_PAGE_SIZE_DEFAULT, REVIEW_PAGE_SIZE_MAX } from '#shared/clubReview.ts'
import { PUBLIC_REVIEW_SELECT } from '#shared/publicClub.ts'
import { reviewSummary } from '../../../utils/catalog'

export default defineEventHandler(async (event) => {
  const slug = resolveClubSlugAlias(getRouterParam(event, 'slug') || '')
  const query = getQuery(event)
  const page = Math.max(1, Number(query.page) || 1)
  const pageSize = Math.min(
    REVIEW_PAGE_SIZE_MAX,
    Math.max(1, Number(query.pageSize) || REVIEW_PAGE_SIZE_DEFAULT),
  )
  const skip = (page - 1) * pageSize

  const club = await prisma.club.findUnique({
    where: { slug },
    select: { id: true, status: true },
  })
  if (!club || club.status !== 'ACTIVE') {
    throw createError({ statusCode: 404, statusMessage: 'Club not found' })
  }

  const where = clubReviewPublicWhere(club.id)
  const [total, reviews] = await Promise.all([
    prisma.review.count({ where }),
    prisma.review.findMany({
      where,
      orderBy: { publishedAt: 'desc' },
      skip,
      take: pageSize,
      select: PUBLIC_REVIEW_SELECT,
    }),
  ])

  const allForSummary = await prisma.review.findMany({
    where,
    select: { rating: true, isVerified: true },
  })

  return {
    reviewSummary: reviewSummary(allForSummary),
    reviews,
    page,
    pageSize,
    total,
    hasMore: skip + reviews.length < total,
  }
})