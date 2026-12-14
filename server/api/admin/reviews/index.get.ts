import { requireAdminSecret } from '../../../utils/adminAuth'

export default defineEventHandler(async (event) => {
  requireAdminSecret(event)
  const query = getQuery(event)
  const page = Math.max(1, Number(query.page) || 1)
  const pageSize = Math.min(50, Math.max(1, Number(query.pageSize) || 25))
  const skip = (page - 1) * pageSize
  const clubSlug = typeof query.clubSlug === 'string' ? query.clubSlug.trim() : ''
  const hiddenOnly = query.hidden === '1' || query.hidden === 'true'

  const where: {
    targetType: 'CLUB'
    hiddenAt?: { not: null }
    club?: { slug: string }
  } = { targetType: 'CLUB' }
  if (hiddenOnly) where.hiddenAt = { not: null }
  if (clubSlug) where.club = { slug: clubSlug }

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
        authorName: true,
        publishedAt: true,
        hiddenAt: true,
        ownerReply: true,
        club: { select: { id: true, slug: true, nameFa: true } },
      },
    }),
  ])

  return { reviews, page, pageSize, total, hasMore: skip + reviews.length < total }
})