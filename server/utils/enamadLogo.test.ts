import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const pngPath = join(process.cwd(), 'public/icons/icon-192.png')

describe('fetchEnamadLogo', () => {
  let server: ReturnType<typeof createServer> | null = null
  let upstreamUrl = ''

  beforeEach(async () => {
    vi.resetModules()
    const png = readFileSync(pngPath)
    await new Promise<void>((resolve) => {
      server = createServer((_req, res) => {
        res.writeHead(200, { 'Content-Type': 'image/png' })
        res.end(png)
      })
      server.listen(0, '127.0.0.1', () => resolve())
    })
    const addr = server!.address()
    if (!addr || typeof addr === 'string') throw new Error('no port')
    upstreamUrl = `http://127.0.0.1:${addr.port}/logo.aspx?id={id}&Code={Code}`
    process.env.ENAMAD_LOGO_UPSTREAM = upstreamUrl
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

  it('caches a valid image and serves stale on upstream failure', async () => {
    const { fetchEnamadLogo } = await import('./enamadLogo.ts')
    const first = await fetchEnamadLogo('1', 'abc')
    expect(first.contentType).toBe('image/png')
    expect(first.body.length).toBeGreaterThan(100)

    await new Promise<void>((resolve) => {
      server!.close(() => resolve())
    })
    server = null

    const second = await fetchEnamadLogo('1', 'abc')
    expect(second.body.equals(first.body)).toBe(true)
  })
})