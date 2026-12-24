import { extractNewsImageFromFeedBlock, publicNewsImageUrl } from './newsImage.ts'

export type NewsFeedItem = {
  title: string
  url: string
  summary: string
  publishedAt: Date | null
  imageUrl: string | null
}

function decodeXml(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
}

export function stripNewsHtml(value: string): string {
  return decodeXml(value)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function tagText(block: string, tag: string): string {
  const match = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i'))
  return match ? stripNewsHtml(match[1] || '') : ''
}

function linkFromBlock(block: string): string {
  const rssLink = tagText(block, 'link')
  if (rssLink.startsWith('http')) return rssLink
  const href = block.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*\/?>/i)
  if (href?.[1]) return decodeXml(href[1]).trim()
  const guid = tagText(block, 'guid')
  return guid.startsWith('http') ? guid : ''
}

function parseDate(raw: string): Date | null {
  if (!raw) return null
  const date = new Date(raw)
  return Number.isNaN(date.getTime()) ? null : date
}

/** Parse RSS 2.0 and Atom item lists without pulling full article HTML into storage. */
export function parseNewsFeed(xml: string): NewsFeedItem[] {
  const blocks = [
    ...xml.matchAll(/<item\b[\s\S]*?<\/item>/gi),
    ...xml.matchAll(/<entry\b[\s\S]*?<\/entry>/gi),
  ].map((match) => match[0])

  const items: NewsFeedItem[] = []
  for (const block of blocks) {
    const title = tagText(block, 'title')
    const url = linkFromBlock(block)
    const summary = tagText(block, 'description')
      || tagText(block, 'summary')
      || tagText(block, 'content')
    const publishedAt = parseDate(
      tagText(block, 'pubDate')
      || tagText(block, 'published')
      || tagText(block, 'updated')
      || tagText(block, 'dc:date'),
    )
    if (!title || !url) continue
    items.push({
      title: title.slice(0, 300),
      url,
      summary: summary.slice(0, 1200),
      publishedAt,
      imageUrl: extractNewsImageFromFeedBlock(block, url),
    })
  }
  return items
}

/** Varzesh3 sport desks return JSON items with a title, short dek, and public URL. */
export function parseVarzesh3News(payload: string): NewsFeedItem[] {
  try {
    const parsed = JSON.parse(payload) as { items?: Array<Record<string, unknown>> }
    const rows = Array.isArray(parsed.items) ? parsed.items : []
    const items: NewsFeedItem[] = []
    for (const row of rows) {
      const title = String(row.title || '').trim()
      const url = String(row.link || '').trim()
      const summary = String(row.shortDescription || title).trim()
      const publishedAt = parseDate(String(row.publishedOn || ''))
      if (!title || !url.startsWith('http')) continue
      items.push({
        title: title.slice(0, 300),
        url,
        summary: summary.slice(0, 1200),
        publishedAt,
        imageUrl: publicNewsImageUrl(String(row.picture || '')),
      })
    }
    return items
  } catch {
    return []
  }
}

export function clipNewsSummary(text: string, max = 420): string {
  const clean = stripNewsHtml(text)
  if (clean.length <= max) return clean
  const sliced = clean.slice(0, max)
  const cut = Math.max(sliced.lastIndexOf(' '), sliced.lastIndexOf('،'), sliced.lastIndexOf('.'))
  return `${(cut > 80 ? sliced.slice(0, cut) : sliced).trim()}…`
}

export function newsSlug(title: string, sourceUrl: string): string {
  const base = title
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72) || 'news'
  let hash = 0
  for (let i = 0; i < sourceUrl.length; i += 1) {
    hash = ((hash << 5) - hash + sourceUrl.charCodeAt(i)) | 0
  }
  return `${base}-${Math.abs(hash).toString(36)}`
}
