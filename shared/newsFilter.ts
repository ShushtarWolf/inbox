import {
  detectNewsSport,
  otherNewsSport,
  OTHER_RACKET_SPORT_RE,
  isBlockedNewsUrl,
  looksPersian,
  mentionsRacketSport,
  type NewsSource,
  type NewsSport,
} from './newsSources.ts'
import { clipNewsSummary, newsSlug, type NewsFeedItem } from './newsRss.ts'

export type PreparedNewsItem = {
  slug: string
  sport: NewsSport
  sourceName: string
  sourceUrl: string
  sourceLanguage: string
  originalTitle: string
  excerpt: string
  publishedAt: Date
  needsTranslation: boolean
  imageUrl: string | null
}

const BOOKING_CTA_RE = /رزرو آنلاین زمین|book a court online|prenota un campo|réserver un court/i

export function prepareNewsItem(source: NewsSource, item: NewsFeedItem, now = new Date()): PreparedNewsItem | null {
  if (isBlockedNewsUrl(item.url) || isBlockedNewsUrl(source.feedUrl)) return null
  const haystack = `${item.title} ${item.summary}`
  if (BOOKING_CTA_RE.test(haystack)) return null
  const titleOther = otherNewsSport(item.title)
  if ((titleOther && !/پدل|padel|تنیس|tennis/i.test(item.title.replace(OTHER_RACKET_SPORT_RE, ' ')))
    || (otherNewsSport(haystack) && !/پدل|padel/i.test(haystack))) return null
  if (source.requireKeyword && !mentionsRacketSport(haystack)) return null
  if (!source.requireKeyword && source.sportHint !== 'both' && !mentionsRacketSport(haystack) && !mentionsRacketSport(source.name)) {
    // Dedicated feeds can omit the sport word in a headline; keep them unless the item is clearly unrelated.
    if (/football|soccer|فوتبال|بسکتبال|basket/i.test(haystack) && !mentionsRacketSport(haystack)) return null
  }

  const publishedAt = item.publishedAt && item.publishedAt.getTime() <= now.getTime() + 86_400_000
    ? item.publishedAt
    : now

  return {
    slug: newsSlug(item.title, item.url),
    sport: detectNewsSport(haystack, source.sportHint),
    sourceName: source.name,
    sourceUrl: item.url,
    sourceLanguage: source.language,
    originalTitle: item.title,
    excerpt: clipNewsSummary(item.summary || item.title),
    publishedAt,
    needsTranslation: !looksPersian(`${item.title} ${item.summary}`),
    imageUrl: item.imageUrl || null,
  }
}
