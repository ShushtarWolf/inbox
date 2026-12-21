/** MyMemory GET helper. Official q limit is 500 bytes. */

const QUOTA_RE = /MYMEMORY WARNING|QUOTA EXCEEDED|USED ALL AVAILABLE FREE TRANSLATIONS/i

export function myMemoryLang(language: string): string {
  const code = language.trim().toLowerCase()
  if (code.startsWith('es')) return 'es'
  if (code.startsWith('fr')) return 'fr'
  if (code.startsWith('it')) return 'it'
  if (code.startsWith('de')) return 'de'
  if (code.startsWith('pt')) return 'pt'
  if (code.startsWith('ar')) return 'ar'
  return 'en'
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).length
}

export function chunkMyMemoryText(text: string, maxBytes = 450): string[] {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return []
  const chunks: string[] = []
  let current = ''
  for (const word of clean.split(' ')) {
    const next = current ? `${current} ${word}` : word
    if (byteLength(next) <= maxBytes) {
      current = next
      continue
    }
    if (current) chunks.push(current)
    current = byteLength(word) <= maxBytes ? word : word.slice(0, Math.max(1, maxBytes))
  }
  if (current) chunks.push(current)
  return chunks
}

export function readMyMemoryTranslation(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null
  const data = payload as {
    responseStatus?: number | string
    quotaFinished?: boolean | null
    responseDetails?: string
    responseData?: { translatedText?: string }
  }
  const status = Number(data.responseStatus || 0)
  const text = String(data.responseData?.translatedText || '').trim()
  const details = String(data.responseDetails || '')
  if (data.quotaFinished || QUOTA_RE.test(text) || QUOTA_RE.test(details)) return null
  if (status && status !== 200) return null
  if (!text) return null
  return text
}
