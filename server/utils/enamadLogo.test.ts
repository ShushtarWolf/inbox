import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'

const pngPath = join(process.cwd(), 'public/icons/icon-192.png')

describe('fetchEnamadLogo', () => {
  let server: ReturnType<typeof createServer> | null = null
  let upstreamHits = 0

  beforeEach(async () => {
    vi.resetModules()
    upstreamHits = 0
    await rm(join(process.cwd(), '.cache', 'enamad-logo'), { recursive: true, force: true })
  })

  afterEach(async () => {
    vi.useRealTimers()
    delete process.env.ENAMAD_LOGO_UPSTREAM
    if (server) {
      await new Promise<void>((resolve) => {
        server!.close(() => resolve())
      })
      server = null
    }
  })

  async function startUpstream(options: {
    delayMs?: number
    statusCode?: number
    contentLength?: number
    streamOversized?: boolean
  } = {}) {
    const png = readFileSync(pngPath)
    const { delayMs = 0, statusCode = 200, contentLength, streamOversized = false } = options
    await new Promise<void>((resolve) => {
      server = createServer((_req, res) => {
        upstreamHits++
        if (statusCode !== 200) {
          res.writeHead(statusCode)
          res.end()
          return
        }
        if (streamOversized) {
          res.writeHead(200, { 'Content-Type': 'image/png' })
          const chunk = Buffer.alloc(64 * 1024, 0xff)
          let sent = 0
          const pump = () => {
            while (sent <= 512 * 1024) {
              const ok = res.write(chunk)
              sent += chunk.length
              if (!ok) {
                res.once('drain', pump)
                return
              }
            }
            res.end()
          }
          pump()
          return
        }
        setTimeout(() => {
          const headers: Record<string, string> = { 'Content-Type': 'image/png' }
          if (contentLength !== undefined) {
            headers['Content-Length'] = String(contentLength)
          }
          res.writeHead(200, headers)
          res.end(png)
        }, delayMs)
      })
      server.listen(0, '127.0.0.1', () => resolve())
    })
    const addr = server!.address()
    if (!addr || typeof addr === 'string') throw new Error('no port')
    process.env.ENAMAD_LOGO_UPSTREAM = `http://127.0.0.1:${addr.port}/logo.aspx?id={id}&Code={Code}`
  }

  it('caches a valid image and serves stale on upstream failure', async () => {
    await startUpstream()
    const { fetchEnamadLogo } = await import('./enamadLogo.ts')
    const first = await fetchEnamadLogo('1', 'abc')
    expect(first.contentType).toBe('image/png')
    expect(first.source).toBe('upstream')
    expect(first.body.length).toBeGreaterThan(100)

    await new Promise<void>((resolve) => {
      server!.close(() => resolve())
    })
    server = null

    const second = await fetchEnamadLogo('1', 'abc')
    expect(second.body.equals(first.body)).toBe(true)
    expect(second.source).toBe('cache')
  })

  it('does not hit upstream on fresh cache hits', async () => {
    await startUpstream()
    const { fetchEnamadLogo } = await import('./enamadLogo.ts')
    await fetchEnamadLogo('fresh-hit', 'a')
    expect(upstreamHits).toBe(1)
    await fetchEnamadLogo('fresh-hit', 'a')
    expect(upstreamHits).toBe(1)
  })

  it('returns cache immediately without waiting on slow upstream when cache is fresh', async () => {
    await startUpstream(0)
    const { fetchEnamadLogo } = await import('./enamadLogo.ts')
    const first = await fetchEnamadLogo('swr', 'slow')
    expect(first.source).toBe('upstream')
    expect(upstreamHits).toBe(1)

    await new Promise<void>((resolve) => {
      server!.close(() => resolve())
    })
    server = null
    await startUpstream(10_000)

    const started = Date.now()
    const stale = await fetchEnamadLogo('swr', 'slow')
    expect(Date.now() - started).toBeLessThan(500)
    expect(stale.body.equals(first.body)).toBe(true)
    expect(stale.source).toBe('cache')
    expect(upstreamHits).toBe(1)
  })

  it('rejects oversized upstream Content-Length and falls back to bundled asset', async () => {
    await startUpstream({ contentLength: 512 * 1024 + 1 })
    const { fetchEnamadLogo, ENAMAD_LOGO_MAX_BYTES } = await import('./enamadLogo.ts')
    expect(ENAMAD_LOGO_MAX_BYTES).toBe(512 * 1024)
    const out = await fetchEnamadLogo('oversized-cl', 'x')
    expect(out.source).toBe('bundled')
    expect(upstreamHits).toBe(1)
  })

  it('rejects oversized upstream body while streaming and falls back to bundled asset', async () => {
    await startUpstream({ streamOversized: true })
    const { fetchEnamadLogo } = await import('./enamadLogo.ts')
    const out = await fetchEnamadLogo('oversized-stream', 'x')
    expect(out.source).toBe('bundled')
    expect(upstreamHits).toBe(1)
  })

  it('dedupes concurrent cold-cache fetches to one upstream attempt', async () => {
    await startUpstream({ statusCode: 503 })
    const { fetchEnamadLogo } = await import('./enamadLogo.ts')
    const results = await Promise.all([
      fetchEnamadLogo('cold-dedupe', 'z'),
      fetchEnamadLogo('cold-dedupe', 'z'),
      fetchEnamadLogo('cold-dedupe', 'z'),
    ])
    expect(upstreamHits).toBe(1)
    for (const r of results) {
      expect(r.source).toBe('bundled')
    }
  })

  it('applies failure backoff so immediate cold retries do not stampede upstream', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    await startUpstream({ statusCode: 503 })
    const { fetchEnamadLogo, ENAMAD_FAILURE_BACKOFF_MS } = await import('./enamadLogo.ts')

    await fetchEnamadLogo('backoff', 'k')
    expect(upstreamHits).toBe(1)

    await fetchEnamadLogo('backoff', 'k')
    expect(upstreamHits).toBe(1)

    await vi.advanceTimersByTimeAsync(ENAMAD_FAILURE_BACKOFF_MS + 1)
    await fetchEnamadLogo('backoff', 'k')
    expect(upstreamHits).toBe(2)
  })

  it('serves bundled fallback when upstream is down and no cache', async () => {
    await startUpstream()
    const { fetchEnamadLogo } = await import('./enamadLogo.ts')
    await new Promise<void>((resolve) => {
      server!.close(() => resolve())
    })
    server = null

    const out = await fetchEnamadLogo('fresh-miss', 'no-up')
    expect(out.source).toBe('bundled')
    expect(out.contentType).toBe('image/png')
    expect(out.body.length).toBeGreaterThan(10)
  })

  it('uses shorter Cache-Control for bundled fallback responses', async () => {
    const { enamadLogoHttpCacheControl } = await import('./enamadLogo.ts')
    expect(enamadLogoHttpCacheControl('bundled')).toBe('public, max-age=300')
    expect(enamadLogoHttpCacheControl('upstream')).toContain('max-age=86400')
    expect(enamadLogoHttpCacheControl('cache')).toContain('stale-while-revalidate')
  })
})