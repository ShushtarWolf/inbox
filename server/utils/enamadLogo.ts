import { createError } from 'h3'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

type CachedLogo = {
  body: Buffer
  contentType: string
  fetchedAt: number
}

const memory = new Map<string, CachedLogo>()

function cacheKey(id: string, code: string) {
  return createHash('sha256').update(`${id}\0${code}`).digest('hex')
}

function cacheDir() {
  return join(process.cwd(), '.cache', 'enamad-logo')
}

function cacheFilePath(key: string) {
  return join(cacheDir(), `${key}.bin`)
}

function cacheMetaPath(key: string) {
  return join(cacheDir(), `${key}.json`)
}

function upstreamLogoUrl(id: string, code: string) {
  const override = process.env.ENAMAD_LOGO_UPSTREAM?.trim()
  if (override) {
    return override
      .replaceAll('{id}', encodeURIComponent(id))
      .replaceAll('{code}', encodeURIComponent(code))
      .replaceAll('{Code}', encodeURIComponent(code))
  }
  return `https://trustseal.enamad.ir/logo.aspx?id=${encodeURIComponent(id)}&Code=${encodeURIComponent(code)}`
}

function sniffImageContentType(body: Buffer): string | null {
  if (body.length < 12) return null
  if (body[0] === 0x89 && body[1] === 0x50 && body[2] === 0x4E && body[3] === 0x47) return 'image/png'
  if (body[0] === 0xFF && body[1] === 0xD8 && body[2] === 0xFF) return 'image/jpeg'
  if (body[0] === 0x47 && body[1] === 0x49 && body[2] === 0x46) return 'image/gif'
  if (body[0] === 0x52 && body[1] === 0x49 && body[2] === 0x46 && body[8] === 0x57 && body[9] === 0x45) return 'image/webp'
  return null
}

function normalizeImageContentType(headerValue: string | null, body: Buffer): string | null {
  const sniffed = sniffImageContentType(body)
  if (!sniffed) return null
  const header = String(headerValue || '').split(';')[0]?.trim().toLowerCase()
  if (header && header.startsWith('image/') && header !== sniffed) {
    return sniffed
  }
  return sniffed
}

async function readDiskCache(key: string): Promise<CachedLogo | null> {
  try {
    const metaRaw = await readFile(cacheMetaPath(key), 'utf8')
    const meta = JSON.parse(metaRaw) as { contentType: string; fetchedAt: number }
    const body = await readFile(cacheFilePath(key))
    if (!body.length) return null
    return { body, contentType: meta.contentType, fetchedAt: meta.fetchedAt }
  }
  catch {
    return null
  }
}

async function writeDiskCache(key: string, entry: CachedLogo) {
  try {
    await mkdir(cacheDir(), { recursive: true })
    await writeFile(cacheFilePath(key), entry.body)
    await writeFile(cacheMetaPath(key), JSON.stringify({ contentType: entry.contentType, fetchedAt: entry.fetchedAt }))
  }
  catch {
    // disk cache is best-effort
  }
}

async function getCached(key: string): Promise<CachedLogo | null> {
  const mem = memory.get(key)
  if (mem) return mem
  const disk = await readDiskCache(key)
  if (disk) memory.set(key, disk)
  return disk
}

async function setCached(key: string, entry: CachedLogo) {
  memory.set(key, entry)
  await writeDiskCache(key, entry)
}

export async function fetchEnamadLogo(id: string, code: string): Promise<CachedLogo> {
  const key = cacheKey(id, code)
  const cached = await getCached(key)
  const upstream = upstreamLogoUrl(id, code)

  try {
    const res = await fetch(upstream, {
      headers: {
        'User-Agent': 'Inbox-Enamad-Proxy/1.0',
        Referer: 'https://inboxs.ir/',
      },
      signal: AbortSignal.timeout(12_000),
    })
    if (!res.ok) {
      throw createError({ statusCode: 502, statusMessage: `Enamad logo upstream ${res.status}` })
    }
    const body = Buffer.from(await res.arrayBuffer())
    const contentType = normalizeImageContentType(res.headers.get('content-type'), body)
    if (!contentType) {
      throw createError({ statusCode: 502, statusMessage: 'Enamad logo upstream is not an image' })
    }
    const entry: CachedLogo = { body, contentType, fetchedAt: Date.now() }
    await setCached(key, entry)
    return entry
  }
  catch (err) {
    if (cached) return cached
    if (err && typeof err === 'object' && 'statusCode' in err) throw err
    throw createError({ statusCode: 502, statusMessage: 'Enamad logo fetch failed' })
  }
}