/**
 * Same-origin proxy for the official Enamad badge image (trustseal.enamad.ir).
 * Direct browser loads can fail intermittently (referrer, geo, or CDN); Liara can cache a good copy.
 */
export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig()
  const id = String(config.public.enamadId || '').trim()
  const code = String(config.public.enamadCode || '').trim()
  if (!id || !code) {
    throw createError({ statusCode: 404, statusMessage: 'Enamad not configured' })
  }

  const upstream = `https://trustseal.enamad.ir/logo.aspx?id=${encodeURIComponent(id)}&Code=${encodeURIComponent(code)}`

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
    const body = await res.arrayBuffer()
    const contentType = res.headers.get('content-type') || 'image/png'
    setHeader(event, 'Content-Type', contentType)
    setHeader(event, 'Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400')
    return Buffer.from(body)
  }
  catch (err) {
    if (err && typeof err === 'object' && 'statusCode' in err) throw err
    throw createError({ statusCode: 502, statusMessage: 'Enamad logo fetch failed' })
  }
})