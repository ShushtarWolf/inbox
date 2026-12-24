import { prepareNewsItem } from '#shared/newsFilter.ts'
import { toPersianDigits } from '#shared/jalali.ts'
import { clipNewsSummary, parseNewsFeed, parseVarzesh3News } from '#shared/newsRss.ts'
import { mentionsRacketSport, NEWS_SOURCES } from '#shared/newsSources.ts'
import { prisma } from './prisma'
import { resolveNewsImageUrl } from './newsImageResolve'
import { runNewsImageBackfill } from './newsImageBackfill'
import { newsTranslationConfigured, translateNewsToFa } from './newsTranslate'

const STALE_MS = 30 * 60 * 1000
const FEED_TIMEOUT_MS = 8000
const MIN_CATALOG = 150
const MAX_FARSI_NEW_PER_RUN = 800
const MAX_TRANSLATED_NEW_PER_RUN = 40
const VARZESH3_PAGE_SIZE = 50
const VARZESH3_MAX_PAGES = 20

let ingestLock: Promise<void> | null = null

async function fetchFeed(url: string): Promise<string | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FEED_TIMEOUT_MS)
  try {
    const response = await Promise.race([
      fetch(url, {
        signal: controller.signal,
        headers: {
          accept: 'application/json, application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
          'user-agent': 'InboxNewsBot/1.0 (+https://inboxs.ir)',
        },
      }),
      new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error('feed timeout')), FEED_TIMEOUT_MS + 500)
      }),
    ])
    if (!response.ok) return null
    return await response.text()
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

function farsiFallback(title: string, excerpt: string, sourceName: string) {
  const detail = clipNewsSummary(excerpt || '')
  const summary = detail && detail !== title
    ? detail
    : `به گزارش ${sourceName}، ${title}`
  return {
    titleFa: title.slice(0, 220),
    summaryFa: summary.slice(0, 700),
  }
}

/** Varzesh3 desks page with skip/take. The first response is only 12 items. */
async function fetchVarzesh3Pages(feedUrl: string): Promise<string | null> {
  const items: unknown[] = []
  for (let page = 0; page < VARZESH3_MAX_PAGES; page += 1) {
    const skip = page * VARZESH3_PAGE_SIZE
    const joiner = feedUrl.includes('?') ? '&' : '?'
    const body = await fetchFeed(`${feedUrl}${joiner}skip=${skip}&take=${VARZESH3_PAGE_SIZE}`)
    if (!body) break
    try {
      const parsed = JSON.parse(body) as { items?: unknown[]; hasMore?: boolean }
      const rows = Array.isArray(parsed.items) ? parsed.items : []
      items.push(...rows)
      if (!parsed.hasMore || rows.length === 0) break
    } catch {
      break
    }
  }
  if (!items.length) return null
  return JSON.stringify({ items })
}

async function dropOffTopicArticles() {
  const rows = await prisma.newsArticle.findMany({
    select: { id: true, titleFa: true, summaryFa: true, originalTitle: true, sourceName: true },
  })
  const generalDesks = new Set(['تسنیم', 'ایسنا', 'ایرنا', 'مهر'])
  const staleIds = rows
    .filter((row) => {
      const text = `${row.titleFa} ${row.summaryFa} ${row.originalTitle}`
      if (/تنیس روی میز|پینگ[\s\u200c-]?پنگ|table tennis/i.test(text) && !/پدل|padel/i.test(text)) return true
      return generalDesks.has(row.sourceName) && !mentionsRacketSport(text)
    })
    .map((row) => row.id)
  if (staleIds.length) {
    await prisma.newsArticle.deleteMany({ where: { id: { in: staleIds } } })
  }
}

export async function ingestNewsFeeds(): Promise<{ published: number; skipped: number; held: number }> {
  let published = 0
  let translatedPublished = 0
  let skipped = 0
  let held = 0
  const aiReady = await newsTranslationConfigured()

  await dropOffTopicArticles()

  const feeds = await Promise.all(NEWS_SOURCES.map(async (source) => ({
    source,
    body: source.format === 'varzesh3'
      ? await fetchVarzesh3Pages(source.feedUrl)
      : await fetchFeed(source.feedUrl),
  })))

  const feedImages = new Map<string, string | null>()
  for (const { source, body } of feeds) {
    if (!body) continue
    const parsed = source.format === 'varzesh3' ? parseVarzesh3News(body) : parseNewsFeed(body)
    for (const item of parsed) {
      if (!feedImages.has(item.url)) feedImages.set(item.url, item.imageUrl)
    }
  }

  for (const { source, body } of feeds) {
    if (!body) {
      skipped += 1
      continue
    }
    const parsed = source.format === 'varzesh3' ? parseVarzesh3News(body) : parseNewsFeed(body)
    for (const item of parsed) {
      const prepared = prepareNewsItem(source, item)
      if (!prepared) {
        skipped += 1
        continue
      }
      if (prepared.needsTranslation && translatedPublished >= MAX_TRANSLATED_NEW_PER_RUN) {
        held += 1
        continue
      }
      if (!prepared.needsTranslation && published - translatedPublished >= MAX_FARSI_NEW_PER_RUN) continue

      const existing = await prisma.newsArticle.findUnique({ where: { sourceUrl: prepared.sourceUrl } })
      if (existing) continue

      let copy = prepared.needsTranslation
        ? null
        : farsiFallback(prepared.originalTitle, prepared.excerpt, prepared.sourceName)

      if (prepared.needsTranslation) {
        if (!aiReady) {
          held += 1
          continue
        }
        const translated = await translateNewsToFa({
          title: prepared.originalTitle,
          excerpt: prepared.excerpt,
          language: prepared.sourceLanguage,
          sourceName: prepared.sourceName,
        })
        if (translated) copy = translated
        else {
          held += 1
          continue
        }
      }

      if (!copy) {
        held += 1
        continue
      }

      try {
        const imageUrl = await resolveNewsImageUrl({
          sourceUrl: prepared.sourceUrl,
          feedImageUrl: prepared.imageUrl,
        })
        await prisma.newsArticle.create({
          data: {
            slug: prepared.slug,
            sport: prepared.sport,
            titleFa: toPersianDigits(copy.titleFa),
            summaryFa: toPersianDigits(copy.summaryFa),
            sourceName: prepared.sourceName,
            sourceUrl: prepared.sourceUrl,
            sourceLanguage: prepared.sourceLanguage,
            originalTitle: prepared.originalTitle,
            imageUrl,
            publishedAt: prepared.publishedAt,
          },
        })
        published += 1
        if (prepared.needsTranslation) translatedPublished += 1
      } catch {
        skipped += 1
      }
    }
  }

  await prisma.newsSyncState.upsert({
    where: { id: 'default' },
    create: { id: 'default', lastFinishedAt: new Date(), lastError: null },
    update: { lastFinishedAt: new Date(), lastError: null },
  })

  void runNewsImageBackfill(feedImages)

  return { published, skipped, held }
}

function runIngest(): Promise<void> {
  if (ingestLock) return ingestLock
  ingestLock = ingestNewsFeeds()
    .then(() => undefined)
    .catch(async (error: unknown) => {
      const message = error instanceof Error ? error.message : 'news ingest failed'
      await prisma.newsSyncState.upsert({
        where: { id: 'default' },
        create: { id: 'default', lastError: message.slice(0, 300) },
        update: { lastError: message.slice(0, 300) },
      })
    })
    .finally(() => {
      ingestLock = null
    })
  return ingestLock
}

export async function ensureNewsFresh(): Promise<void> {
  const state = await prisma.newsSyncState.findUnique({ where: { id: 'default' } })
  const fresh = state?.lastFinishedAt && Date.now() - state.lastFinishedAt.getTime() < STALE_MS
  const count = await prisma.newsArticle.count()
  if (fresh && count >= MIN_CATALOG) {
    void ensureNewsImages()
    return
  }
  if (count >= MIN_CATALOG) {
    void runIngest()
    return
  }
  await runIngest()
}

async function ensureNewsImages() {
  const missing = await prisma.newsArticle.count({ where: { imageUrl: null } })
  if (!missing) return
  void runNewsImageBackfill()
}
