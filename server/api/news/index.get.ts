import { ensureNewsFresh } from '../../utils/newsIngest'
import { publicNewsSport } from '#shared/newsSources.ts'

export default defineEventHandler(async (event) => {
  await ensureNewsFresh()
  const query = getQuery(event)
  const limitRaw = Number(query.limit || 20)
  const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(Math.floor(limitRaw), 1000)) : 20
  const sport = typeof query.sport === 'string' ? query.sport : ''
  const filtered = sport === 'padel' || sport === 'tennis'

  const select = {
    slug: true,
    sport: true,
    titleFa: true,
    summaryFa: true,
    sourceName: true,
    publishedAt: true,
    imageUrl: true,
  } as const

  const result: Array<{
    slug: string
    sport: string
    titleFa: string
    summaryFa: string
    sourceName: string
    publishedAt: Date
    imageUrl: string | null
  }> = []
  const seen = new Set<string>()
  const batchSize = Math.max(limit, 20)
  for (let skip = 0; result.length < limit; skip += batchSize) {
    const items = await prisma.newsArticle.findMany({
      orderBy: [{ publishedAt: 'desc' }, { slug: 'asc' }],
      skip,
      take: batchSize,
      select,
    })
    for (const item of items) {
      const corrected = publicNewsSport(item)
      if (filtered && corrected !== sport && corrected !== 'both') continue
      const key = item.titleFa.replace(/[\s\u200c]+/g, ' ').trim()
      if (seen.has(key)) continue
      seen.add(key)
      result.push({ ...item, sport: corrected, imageUrl: item.imageUrl || null })
      if (result.length >= limit) break
    }
    if (items.length < batchSize) break
  }

  return { items: result }
})
