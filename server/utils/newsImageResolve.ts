import {
  extractNewsImagesFromHtml,
  pickBestNewsImage,
  publicNewsImageUrl,
} from '#shared/newsImage.ts'
import { hostOf } from '#shared/newsSources.ts'

const PAGE_TIMEOUT_MS = 7000
const PAGE_MAX_BYTES = 1_500_000

function isPrivateHost(host: string): boolean {
  if (!host) return true
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    const [a, b] = host.split('.').map(Number)
    if (a === 10 || a === 127 || a === 0) return true
    if (a === 192 && b === 168) return true
    if (a === 172 && (b ?? 0) >= 16 && (b ?? 0) <= 31) return true
  }
  return host === '::1'
}

async function fetchArticleHtml(url: string): Promise<string | null> {
  const host = hostOf(url)
  if (!url.startsWith('https://') || isPrivateHost(host)) return null
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), PAGE_TIMEOUT_MS)
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        'user-agent': 'InboxNewsBot/1.0 (+https://inboxs.ir)',
      },
    })
    if (!response.ok) return null
    const type = response.headers.get('content-type') || ''
    if (type && !/html|xml|text\/plain/i.test(type)) return null
    const reader = response.body?.getReader()
    if (!reader) return await response.text()
    const chunks: Uint8Array[] = []
    let total = 0
    while (total < PAGE_MAX_BYTES) {
      const { done, value } = await reader.read()
      if (done) break
      if (value) {
        chunks.push(value)
        total += value.byteLength
      }
    }
    try { await reader.cancel() } catch { /* ignore */ }
    return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString('utf8')
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** Resolve a usable https photo for one story. Feed image wins when it is already usable. */
export async function resolveNewsImageUrl(options: {
  sourceUrl: string
  feedImageUrl?: string | null
}): Promise<string | null> {
  const fromFeed = publicNewsImageUrl(options.feedImageUrl)
  if (fromFeed) return fromFeed

  const html = await fetchArticleHtml(options.sourceUrl)
  if (!html) return null
  const candidates = extractNewsImagesFromHtml(html, options.sourceUrl)
  if (/varzesh3\.ir$/i.test(hostOf(options.sourceUrl))) {
    return pickBestNewsImage(
      candidates.filter((url) => /news-cdn\.varzesh3\.ir\/pictures\//i.test(url)),
      options.sourceUrl,
    )
  }
  return pickBestNewsImage(candidates, options.sourceUrl)
}
