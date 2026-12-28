import { enamadLogoHttpCacheControl, fetchEnamadLogo } from '../../utils/enamadLogo.ts'

/**
 * Same-origin proxy for the official Enamad badge image (trustseal.enamad.ir).
 * Keeps a server-side copy so brief upstream outages still serve the last good image.
 */
export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig()
  const id = String(config.public.enamadId || '').trim()
  const code = String(config.public.enamadCode || '').trim()
  if (!id || !code) {
    throw createError({ statusCode: 404, statusMessage: 'Enamad not configured' })
  }

  const { body, contentType, fetchedAt, source } = await fetchEnamadLogo(id, code)
  const ageSec = fetchedAt > 0 ? Math.max(0, Math.floor((Date.now() - fetchedAt) / 1000)) : 0
  setHeader(event, 'Content-Type', contentType)
  setHeader(event, 'Cache-Control', enamadLogoHttpCacheControl(source))
  setHeader(event, 'Age', String(ageSec))
  setHeader(event, 'X-Enamad-Logo-Source', source)
  return body
})