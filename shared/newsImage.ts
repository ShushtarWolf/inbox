/** Story photo helpers shared by feed parsers, ingest, and the news list UI. */

const PLACEHOLDER_RE = /(?:default[-_]?news|no[-_]?photo|nophoto|placeholder|spacer|pixel\.gif|1x1|blank\.(?:gif|png)|gravatar\.com|logo[-_.]|[-_]logo\.|site-logo|favicon)/i
const AD_OR_CHROME_RE = /(?:adservice|doubleclick|sprite|emoji|wp-includes|yootheme\/cache\/.*logo|pro-player-gear|tennis-express-pro-player|\/ads?\/)/i
const SIZE_IN_NAME_RE = /(?:^|[-_/])(\d{2,4})x(\d{2,4})(?:[-_.]|$)/i

export function decodeNewsUrl(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim()
}

export function absolutizeNewsUrl(raw: string, baseUrl?: string): string | null {
  const decoded = decodeNewsUrl(raw)
  if (!decoded || decoded.startsWith('data:') || decoded.startsWith('blob:')) return null
  try {
    const url = baseUrl ? new URL(decoded, baseUrl) : new URL(decoded)
    if (url.protocol === 'http:') url.protocol = 'https:'
    if (url.protocol !== 'https:') return null
    return url.toString()
  } catch {
    return null
  }
}

export function newsImageDimensionsFromUrl(url: string): { width: number; height: number } | null {
  const match = url.match(SIZE_IN_NAME_RE)
  if (!match) return null
  const width = Number(match[1])
  const height = Number(match[2])
  if (!width || !height) return null
  return { width, height }
}

export function isThinNewsBanner(width?: number | null, height?: number | null, url = ''): boolean {
  const named = newsImageDimensionsFromUrl(url)
  const w = width || named?.width || 0
  const h = height || named?.height || 0
  if (!w || !h) return false
  const ratio = w / h
  return ratio >= 3.1 || h <= 240 && ratio >= 2.4
}

export function isPlaceholderNewsImage(url: string): boolean {
  if (!url) return true
  if (PLACEHOLDER_RE.test(url) || AD_OR_CHROME_RE.test(url)) return true
  if (/static\.varzesh3\.ir\/img\/default\//i.test(url)) return true
  if (/\.svg(\?|$)/i.test(url)) return true
  if (/\/(?:icons?|assets\/icons|static\/img)\//i.test(url)) return true
  if (/_next\/image\?url=.*(?:icon|logo|svg)/i.test(url)) return true
  if (/(?:biz-cdn|communication-cdn)\.varzesh3\.ir/i.test(url)) return true
  if (/\/banners?\//i.test(url)) return true
  return isThinNewsBanner(null, null, url)
}

export function isUsableNewsImageUrl(url: string | null | undefined): url is string {
  if (!url) return false
  const absolute = absolutizeNewsUrl(url)
  if (!absolute) return false
  return !isPlaceholderNewsImage(absolute)
}

export function publicNewsImageUrl(url: string | null | undefined): string | null {
  if (!url) return null
  const absolute = absolutizeNewsUrl(url)
  return absolute && isUsableNewsImageUrl(absolute) ? absolute : null
}

function attr(tag: string, name: string): string {
  const match = tag.match(new RegExp(`\\b${name}=["']([^"']+)["']`, 'i'))
  return match?.[1] ? decodeNewsUrl(match[1]) : ''
}

function metaContent(html: string, key: string): string {
  const byProp = html.match(new RegExp(`<meta\\b[^>]*(?:property|name)=["']${key}["'][^>]*>`, 'i'))
  if (byProp) return attr(byProp[0], 'content')
  const byContent = html.match(new RegExp(`<meta\\b[^>]*content=["'][^"']+["'][^>]*(?:property|name)=["']${key}["'][^>]*>`, 'i'))
  return byContent ? attr(byContent[0], 'content') : ''
}

export function extractNewsImagesFromHtml(html: string, baseUrl?: string): string[] {
  const found: string[] = []
  const push = (raw: string | null | undefined) => {
    const absolute = raw ? absolutizeNewsUrl(raw, baseUrl) : null
    if (absolute && isUsableNewsImageUrl(absolute) && !found.includes(absolute)) found.push(absolute)
  }

  const og = metaContent(html, 'og:image')
  const ogWidth = Number(metaContent(html, 'og:image:width') || 0) || null
  const ogHeight = Number(metaContent(html, 'og:image:height') || 0) || null
  if (og && !isThinNewsBanner(ogWidth, ogHeight, og)) push(og)

  push(metaContent(html, 'twitter:image'))

  const article = html.match(/<article\b[\s\S]*?<\/article>/i)?.[0] || html
  for (const match of article.matchAll(/<img\b[^>]*>/gi)) {
    const tag = match[0]
    const src = attr(tag, 'src') || attr(tag, 'data-src') || attr(tag, 'data-lazy-src')
    const width = Number(attr(tag, 'width') || 0) || null
    const height = Number(attr(tag, 'height') || 0) || null
    if (src && !isThinNewsBanner(width, height, src)) push(src)
  }

  if (og) push(og)
  return found
}

export function pickBestNewsImage(candidates: Array<string | null | undefined>, baseUrl?: string): string | null {
  const usable: string[] = []
  for (const candidate of candidates) {
    const absolute = candidate ? absolutizeNewsUrl(candidate, baseUrl) : null
    if (absolute && isUsableNewsImageUrl(absolute) && !usable.includes(absolute)) usable.push(absolute)
  }
  return usable.find((url) => /news-cdn\.varzesh3\.ir\/pictures\//i.test(url)) || usable[0] || null
}

export function extractNewsImageFromFeedBlock(block: string, baseUrl?: string): string | null {
  const candidates: string[] = []
  const patterns = [
    /<media:content\b[^>]*>/gi,
    /<media:thumbnail\b[^>]*>/gi,
    /<enclosure\b[^>]*>/gi,
    /<itunes:image\b[^>]*>/gi,
  ]
  for (const pattern of patterns) {
    for (const match of block.matchAll(pattern)) {
      const tag = match[0]
      const url = attr(tag, 'url') || attr(tag, 'href')
      const type = attr(tag, 'type') || attr(tag, 'medium')
      if (type && !/image|jpg|jpeg|png|webp|gif/i.test(type) && /audio|video/i.test(type)) continue
      if (url) candidates.push(url)
    }
  }

  const htmlChunks = [
    block.match(/<content:encoded\b[^>]*>([\s\S]*?)<\/content:encoded>/i)?.[1],
    block.match(/<description\b[^>]*>([\s\S]*?)<\/description>/i)?.[1],
    block.match(/<content\b[^>]*>([\s\S]*?)<\/content>/i)?.[1],
    block,
  ]
  for (const chunk of htmlChunks) {
    if (!chunk) continue
    const decoded = decodeNewsUrl(chunk.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1'))
    for (const img of decoded.matchAll(/<img\b[^>]*>/gi)) {
      const src = attr(img[0], 'src') || attr(img[0], 'data-src')
      if (src) candidates.push(src)
    }
  }

  return pickBestNewsImage(candidates, baseUrl)
}
