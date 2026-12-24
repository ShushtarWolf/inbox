import { publicNewsImageUrl } from '#shared/newsImage.ts'
import { collectNewsFeedImages } from './newsFeedImages'
import { prisma } from './prisma'
import { resolveNewsImageUrl } from './newsImageResolve'

const BACKFILL_CONCURRENCY = 4

let backfillLock: Promise<{ updated: number; skipped: number }> | null = null
let lastFinishedAt = 0
const RETRY_MS = 10 * 60 * 1000

async function mapPool<T>(items: T[], concurrency: number, worker: (item: T) => Promise<void>) {
  let index = 0
  async function run() {
    while (index < items.length) {
      const current = items[index]
      index += 1
      if (current !== undefined) await worker(current)
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => run()))
}

/**
 * Fill missing or unusable NewsArticle.imageUrl values.
 * Only writes imageUrl. Rows that already have a usable photo are left alone.
 */
export async function backfillNewsImages(options?: {
  feedImages?: Map<string, string | null>
  limit?: number
}): Promise<{ updated: number; skipped: number }> {
  const take = options?.limit && options.limit > 0 ? options.limit : undefined
  const feedImages = options?.feedImages || await collectNewsFeedImages()
  const pending = await prisma.newsArticle.findMany({
    select: { id: true, sourceUrl: true, imageUrl: true },
    orderBy: { publishedAt: 'desc' },
  })
  const rows = pending
    .filter((row) => !publicNewsImageUrl(row.imageUrl))
    .slice(0, take)

  let updated = 0
  let skipped = 0
  await mapPool(rows, BACKFILL_CONCURRENCY, async (row) => {
    const imageUrl = await resolveNewsImageUrl({
      sourceUrl: row.sourceUrl,
      feedImageUrl: feedImages.get(row.sourceUrl) || null,
    })
    if (!imageUrl) {
      if (row.imageUrl) {
        await prisma.newsArticle.updateMany({
          where: { id: row.id, imageUrl: row.imageUrl },
          data: { imageUrl: null },
        })
      }
      skipped += 1
      return
    }
    const result = await prisma.newsArticle.updateMany({
      where: { id: row.id, imageUrl: row.imageUrl },
      data: { imageUrl },
    })
    if (result.count) updated += 1
    else skipped += 1
  })

  return { updated, skipped }
}

export function runNewsImageBackfill(feedImages?: Map<string, string | null>): Promise<{ updated: number; skipped: number }> {
  if (backfillLock) return backfillLock
  if (!feedImages && lastFinishedAt && Date.now() - lastFinishedAt < RETRY_MS) {
    return Promise.resolve({ updated: 0, skipped: 0 })
  }
  backfillLock = backfillNewsImages({ feedImages })
    .catch((error: unknown) => {
      console.error('[news] image backfill failed', error)
      return { updated: 0, skipped: 0 }
    })
    .finally(() => {
      lastFinishedAt = Date.now()
      backfillLock = null
    })
  return backfillLock
}
