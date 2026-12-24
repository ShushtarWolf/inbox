import { ensureNewsFresh } from '../../utils/newsIngest'

export default defineEventHandler(async (event) => {
  await ensureNewsFresh()
  const query = getQuery(event)
  const limitRaw = Number(query.limit || 20)
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 1000) : 20
  const sport = typeof query.sport === 'string' ? query.sport : ''

  const items = await prisma.newsArticle.findMany({
    where: sport === 'padel' || sport === 'tennis'
      ? { OR: [{ sport }, { sport: 'both' }] }
      : undefined,
    orderBy: { publishedAt: 'desc' },
    take: limit,
    select: {
      slug: true,
      sport: true,
      titleFa: true,
      summaryFa: true,
      sourceName: true,
      publishedAt: true,
      imageUrl: true,
    },
  })

  return {
    items: items.map((item) => ({
      ...item,
      imageUrl: item.imageUrl || null,
    })),
  }
})
