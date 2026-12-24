import { parseNewsFeed, parseVarzesh3News } from '#shared/newsRss.ts'
import { NEWS_SOURCES } from '#shared/newsSources.ts'

const FEED_TIMEOUT_MS = 8000
const VARZESH3_PAGE_SIZE = 50
const VARZESH3_MAX_PAGES = 20

async function fetchFeed(url: string): Promise<string | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FEED_TIMEOUT_MS)
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        accept: 'application/json, application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
        'user-agent': 'InboxNewsBot/1.0 (+https://inboxs.ir)',
      },
    })
    if (!response.ok) return null
    return await response.text()
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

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

/** Map source article URL → feed photo, used to backfill existing stories. */
export async function collectNewsFeedImages(): Promise<Map<string, string | null>> {
  const feedImages = new Map<string, string | null>()
  const feeds = await Promise.all(NEWS_SOURCES.map(async (source) => ({
    source,
    body: source.format === 'varzesh3'
      ? await fetchVarzesh3Pages(source.feedUrl)
      : await fetchFeed(source.feedUrl),
  })))

  for (const { source, body } of feeds) {
    if (!body) continue
    const parsed = source.format === 'varzesh3' ? parseVarzesh3News(body) : parseNewsFeed(body)
    for (const item of parsed) {
      if (!feedImages.has(item.url)) feedImages.set(item.url, item.imageUrl)
    }
  }
  return feedImages
}
