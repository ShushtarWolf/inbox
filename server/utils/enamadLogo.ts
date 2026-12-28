import { createError } from 'h3'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export const ENAMAD_LOGO_MAX_BYTES = 512 * 1024
const UPSTREAM_TIMEOUT_MS = 3_000
/** Successful logo disk/memory freshness before optional background revalidate. */
export const ENAMAD_CACHE_TTL_MS = 8 * 60 * 60 * 1000
/** After upstream failure, skip new upstream attempts (cold + stale revalidate). */
export const ENAMAD_FAILURE_BACKOFF_MS = 7 * 60 * 1000

export type EnamadLogoSource = 'upstream' | 'cache' | 'bundled'

export type CachedLogo = {
  body: Buffer
  contentType: string
  fetchedAt: number
  source: EnamadLogoSource
}

const memory = new Map<string, CachedLogo>()
const lastFailureAt = new Map<string, number>()
const coldFetchInflight = new Map<string, Promise<CachedLogo>>()
const revalidateInflight = new Map<string, Promise<void>>()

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

function bundledFallbackPath(): string | null {
  const relative = [
    join('public', 'enamad', 'fallback-badge.png'),
    join('.output', 'public', 'enamad', 'fallback-badge.png'),
  ]
  for (const rel of relative) {
    const abs = join(process.cwd(), rel)
    if (existsSync(abs)) return abs
  }
  return null
}

let bundledFallbackMemo: CachedLogo | null | undefined

export function loadBundledEnamadFallback(): CachedLogo | null {
  if (bundledFallbackMemo !== undefined) return bundledFallbackMemo
  const path = bundledFallbackPath()
  if (!path) {
    bundledFallbackMemo = null
    return null
  }
  try {
    const body = readFileSync(path)
    const contentType = sniffImageContentType(body)
    if (!contentType || !body.length) {
      bundledFallbackMemo = null
      return null
    }
    bundledFallbackMemo = { body, contentType, fetchedAt: 0, source: 'bundled' }
    return bundledFallbackMemo
  }
  catch {
    bundledFallbackMemo = null
    return null
  }
}

export function enamadLogoHttpCacheControl(source: EnamadLogoSource): string {
  if (source === 'bundled') {
    return 'public, max-age=300'
  }
  return 'public, max-age=86400, stale-while-revalidate=604800'
}

function cacheEntryIsFresh(entry: CachedLogo): boolean {
  return entry.fetchedAt > 0 && Date.now() - entry.fetchedAt < ENAMAD_CACHE_TTL_MS
}

function isInFailureBackoff(key: string): boolean {
  const failedAt = lastFailureAt.get(key)
  if (!failedAt) return false
  return Date.now() - failedAt < ENAMAD_FAILURE_BACKOFF_MS
}

function recordUpstreamFailure(key: string) {
  lastFailureAt.set(key, Date.now())
}

function clearUpstreamFailure(key: string) {
  lastFailureAt.delete(key)
}

async function readDiskCache(key: string): Promise<CachedLogo | null> {
  try {
    const metaRaw = await readFile(cacheMetaPath(key), 'utf8')
    const meta = JSON.parse(metaRaw) as { contentType: string; fetchedAt: number }
    const body = await readFile(cacheFilePath(key))
    if (!body.length) return null
    return { body, contentType: meta.contentType, fetchedAt: meta.fetchedAt, source: 'cache' }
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
  if (mem && mem.source !== 'bundled') return mem
  const disk = await readDiskCache(key)
  if (disk) memory.set(key, disk)
  return disk
}

async function setCached(key: string, entry: CachedLogo) {
  if (entry.source === 'bundled') return
  memory.set(key, entry)
  await writeDiskCache(key, entry)
}

async function readUpstreamBody(res: Response): Promise<Buffer> {
  const contentLength = res.headers.get('content-length')
  if (contentLength) {
    const declared = Number(contentLength)
    if (Number.isFinite(declared) && declared > ENAMAD_LOGO_MAX_BYTES) {
      throw createError({ statusCode: 502, statusMessage: 'Enamad logo upstream response too large' })
    }
  }

  if (!res.body) {
    const body = Buffer.from(await res.arrayBuffer())
    if (body.length > ENAMAD_LOGO_MAX_BYTES) {
      throw createError({ statusCode: 502, statusMessage: 'Enamad logo upstream response too large' })
    }
    return body
  }

  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > ENAMAD_LOGO_MAX_BYTES) {
        throw createError({ statusCode: 502, statusMessage: 'Enamad logo upstream response too large' })
      }
      chunks.push(value)
    }
  }
  finally {
    try {
      await reader.cancel()
    }
    catch {
      // ignore
    }
  }
  return Buffer.concat(chunks)
}

async function fetchUpstream(id: string, code: string): Promise<CachedLogo> {
  const upstream = upstreamLogoUrl(id, code)
  const res = await fetch(upstream, {
    headers: {
      'User-Agent': 'Inbox-Enamad-Proxy/1.0',
      Referer: 'https://inboxs.ir/',
    },
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  })
  if (!res.ok) {
    throw createError({ statusCode: 502, statusMessage: `Enamad logo upstream ${res.status}` })
  }
  const body = await readUpstreamBody(res)
  const contentType = normalizeImageContentType(res.headers.get('content-type'), body)
  if (!contentType) {
    throw createError({ statusCode: 502, statusMessage: 'Enamad logo upstream is not an image' })
  }
  return { body, contentType, fetchedAt: Date.now(), source: 'upstream' }
}

async function fetchFreshAndCache(id: string, code: string, key: string): Promise<CachedLogo> {
  const entry = await fetchUpstream(id, code)
  await setCached(key, entry)
  return entry
}

function scheduleStaleRevalidate(id: string, code: string, key: string) {
  if (isInFailureBackoff(key)) return
  if (revalidateInflight.has(key)) return

  const job = fetchFreshAndCache(id, code, key)
    .then(() => {
      clearUpstreamFailure(key)
    })
    .catch(() => {
      recordUpstreamFailure(key)
    })
    .finally(() => {
      revalidateInflight.delete(key)
    })
  revalidateInflight.set(key, job)
}

function resolveFallbackOrThrow(cached: CachedLogo | null): CachedLogo {
  if (cached) return { ...cached, source: 'cache' }
  const bundled = loadBundledEnamadFallback()
  if (bundled) return bundled
  throw createError({ statusCode: 502, statusMessage: 'Enamad logo fetch failed' })
}

async function fetchColdWithSingleFlight(id: string, code: string, key: string): Promise<CachedLogo> {
  const inflight = coldFetchInflight.get(key)
  if (inflight) return inflight

  const job = (async () => {
    try {
      const entry = await fetchFreshAndCache(id, code, key)
      clearUpstreamFailure(key)
      return entry
    }
    catch {
      recordUpstreamFailure(key)
      const cached = await getCached(key)
      return resolveFallbackOrThrow(cached)
    }
    finally {
      coldFetchInflight.delete(key)
    }
  })()

  coldFetchInflight.set(key, job)
  return job
}

/**
 * Serve cached logo when fresh; revalidate only after TTL. Cold misses dedupe upstream fetches; failures back off.
 */
export async function fetchEnamadLogo(id: string, code: string): Promise<CachedLogo> {
  const key = cacheKey(id, code)
  const cached = await getCached(key)
  if (cached) {
    if (!cacheEntryIsFresh(cached)) {
      scheduleStaleRevalidate(id, code, key)
    }
    return { ...cached, source: 'cache' }
  }

  if (isInFailureBackoff(key)) {
    return resolveFallbackOrThrow(null)
  }

  return fetchColdWithSingleFlight(id, code, key)
}