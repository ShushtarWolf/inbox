import { gzip } from 'node:zlib'
import { promisify } from 'node:util'

const gzipAsync = promisify(gzip)

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('render:html', (html) => {
    // Load optional chunks only when the user needs them.
    html.head = html.head.map(chunk => chunk.replace(/<link\b[^>]*\brel=["']prefetch["'][^>]*>/gi, ''))
  })

  nitroApp.hooks.hook('beforeResponse', async (event, response) => {
    if (event.method !== 'GET' || event.handled || event.node.res.headersSent) return
    const status = event.node.res.statusCode
    if (status < 200 || status === 204 || status === 206 || status === 304) return
    if (getResponseHeader(event, 'content-encoding')) return
    if (String(getResponseHeader(event, 'cache-control') || '').includes('no-transform')) return

    const accepted = String(getRequestHeader(event, 'accept-encoding') || '')
    const gzipEntry = accepted.split(',').map(part => part.trim().split(';')).find(parts => parts[0]?.trim().toLowerCase() === 'gzip')
    if (!gzipEntry) return
    const quality = gzipEntry.slice(1).map(part => part.trim()).find(part => part.startsWith('q='))
    if (quality && !(Number(quality.slice(2)) > 0)) return

    const body = response.body
    const contentType = String(getResponseHeader(event, 'content-type') || '')
    let text: string
    let type: string
    if (typeof body === 'string') {
      if (contentType && !/text\/html|application\/json|text\/css|javascript|text\/plain/i.test(contentType)) return
      if (!contentType && !/^\s*(?:<!doctype html|<html)/i.test(body)) return
      text = body
      type = contentType || 'text/html;charset=utf-8'
    }
    else if (body && typeof body === 'object'
      && (Array.isArray(body) || Object.getPrototypeOf(body) === Object.prototype || Object.getPrototypeOf(body) === null)
      && (!contentType || /application\/json/i.test(contentType))) {
      try {
        text = JSON.stringify(body)
      } catch {
        return
      }
      type = contentType || 'application/json'
    }
    else return

    if (!text || Buffer.byteLength(text) < 1024) return
    const compressed = await gzipAsync(text, { level: 4 })
    if (compressed.length >= Buffer.byteLength(text)) return

    setResponseHeader(event, 'content-type', type)
    setResponseHeader(event, 'content-encoding', 'gzip')
    setResponseHeader(event, 'content-length', compressed.length)
    const vary = getResponseHeader(event, 'vary')
    if (!vary) setResponseHeader(event, 'vary', 'Accept-Encoding')
    else if (!String(vary).toLowerCase().split(',').some(value => value.trim() === 'accept-encoding' || value.trim() === '*')) {
      setResponseHeader(event, 'vary', `${vary}, Accept-Encoding`)
    }
    response.body = compressed
  })
})
