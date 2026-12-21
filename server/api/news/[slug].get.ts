import { ensureNewsFresh } from '../../utils/newsIngest'

export default defineEventHandler(async (event) => {
  await ensureNewsFresh()
  const slug = getRouterParam(event, 'slug') || ''
  const item = await prisma.newsArticle.findUnique({
    where: { slug },
    select: {
      slug: true,
      sport: true,
      titleFa: true,
      summaryFa: true,
      sourceName: true,
      sourceUrl: true,
      publishedAt: true,
    },
  })
  if (!item) {
    throw createError({ statusCode: 404, statusMessage: 'News not found' })
  }
  return item
})
