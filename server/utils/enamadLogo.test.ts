import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'

const pngPath = join(process.cwd(), 'public/icons/icon-192.png')

describe('fetchEnamadLogo', () => {
  let server: ReturnType<typeof createServer> | null = null

  beforeEach(async () => {
    vi.resetModules()
    await rm(join(process.cwd(), '.cache', 'enamad-logo'), { recursive: true, force: true })
  })

  afterEach(async () => {
    delete process.env.ENAMAD_LOGO_UPSTREAM
    if (server) {
      await new Promise<void>((resolve) => {
        server!.close(() => resolve())
      })
      server = null
    }
  })

  async function startUpstream(delayMs = 0, failAfterFirst = false) {
    const png = readFileSync(pngPath)
    let hits = 0
    await new Promise<void>((resolve) => {
      server = createServer((_req, res) => {
        hits++
        if (failAfterFirst && hits > 1) {
          res.writeHead(503)
          res.end()
          return
        }
        setTimeout(() => {
          res.writeHead(200, { 'Content-Type': 'image/png' })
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

  it('returns cache immediately without waiting on slow upstream (stale-while-revalidate)', async () => {
    await startUpstream(0)
    const { fetchEnamadLogo } = await import('./enamadLogo.ts')
    const first = await fetchEnamadLogo('swr', 'slow')
    expect(first.source).toBe('upstream')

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
})