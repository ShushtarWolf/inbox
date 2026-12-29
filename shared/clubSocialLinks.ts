import { whatsappHrefForIranMobile } from '#shared/payPin.ts'

export type ClubSocialKind =
  | 'instagram'
  | 'telegram'
  | 'whatsapp'
  | 'website'
  | 'eitaa'
  | 'rubika'
  | 'bale'

export type ClubSocialInput = Partial<Record<ClubSocialKind, string | null | undefined>>

export type ClubSocialLink = {
  id: ClubSocialKind
  href: string
  labelKey: `clubs.social.${ClubSocialKind}`
}

const TRIM = (raw: string | null | undefined) => String(raw ?? '').trim()

function stripAt(handle: string) {
  return handle.replace(/^@+/, '')
}

function isSafeHttpUrl(url: string, allowedHosts: readonly string[]) {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase()
    return allowedHosts.some((h) => host === h || host.endsWith(`.${h}`))
  }
  catch {
    return false
  }
}

function normalizeWebsite(raw: string | null | undefined): string | null {
  const trimmed = TRIM(raw)
  if (!trimmed) return null
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  try {
    const parsed = new URL(withScheme)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    if (!parsed.hostname) return null
    return parsed.href.replace(/\/$/, '') || parsed.href
  }
  catch {
    return null
  }
}

function normalizeInstagram(raw: string | null | undefined): string | null {
  const trimmed = TRIM(raw)
  if (!trimmed) return null
  if (/^https?:\/\//i.test(trimmed)) {
    if (!isSafeHttpUrl(trimmed, ['instagram.com'])) return null
    try {
      const path = new URL(trimmed).pathname.replace(/^\/+|\/+$/g, '')
      const handle = path.split('/')[0]
      if (!handle || !/^[a-zA-Z0-9._]+$/.test(handle)) return null
      return `https://www.instagram.com/${handle}/`
    }
    catch {
      return null
    }
  }
  const handle = stripAt(trimmed).replace(/^instagram\.com\//i, '').split(/[/?#]/)[0]
  if (!handle || !/^[a-zA-Z0-9._]+$/.test(handle)) return null
  return `https://www.instagram.com/${handle}/`
}

function normalizeTelegram(raw: string | null | undefined): string | null {
  const trimmed = TRIM(raw)
  if (!trimmed) return null
  if (/^https?:\/\//i.test(trimmed)) {
    if (!isSafeHttpUrl(trimmed, ['t.me', 'telegram.me'])) return null
    try {
      const path = new URL(trimmed).pathname.replace(/^\/+|\/+$/g, '')
      const slug = path.split('/')[0]
      if (!slug || !/^[a-zA-Z0-9_]+$/.test(slug)) return null
      return `https://t.me/${slug}`
    }
    catch {
      return null
    }
  }
  let slug = stripAt(trimmed)
  slug = (slug.replace(/^(https?:\/\/)?(t\.me|telegram\.me)\//i, '').split(/[/?#]/)[0] ?? '')
  if (!slug || !/^[a-zA-Z0-9_]+$/.test(slug)) return null
  return `https://t.me/${slug}`
}

/** Store Iran mobile digits (98…) or pass through a full wa.me / api.whatsapp.com URL. */
export function normalizeClubWhatsapp(raw: string | null | undefined): string | null {
  const trimmed = TRIM(raw)
  if (!trimmed) return null
  if (/^https?:\/\//i.test(trimmed)) {
    if (!isSafeHttpUrl(trimmed, ['wa.me', 'api.whatsapp.com', 'web.whatsapp.com'])) return null
    return trimmed
  }
  const digits = trimmed.replace(/\D/g, '')
  if (!digits) return null
  if (digits.startsWith('98') && digits.length >= 12) return digits
  if (digits.startsWith('0') && digits.length === 11) return `98${digits.slice(1)}`
  if (/^9\d{9}$/.test(digits)) return `98${digits}`
  return null
}

function normalizeEitaa(raw: string | null | undefined): string | null {
  const trimmed = TRIM(raw)
  if (!trimmed) return null
  if (/^https?:\/\//i.test(trimmed)) {
    if (!isSafeHttpUrl(trimmed, ['eitaa.com', 'eitaa.ir'])) return null
    const base = trimmed.split(/[?#]/)[0] ?? trimmed
    return base.replace(/\/$/, '') || trimmed
  }
  const slug = stripAt(trimmed).replace(/^eitaa\.com\//i, '').split(/[/?#]/)[0] ?? ''
  if (!slug || !/^[a-zA-Z0-9_]+$/.test(slug)) return null
  return `https://eitaa.com/${slug}`
}

function normalizeRubika(raw: string | null | undefined): string | null {
  const trimmed = TRIM(raw)
  if (!trimmed) return null
  if (/^https?:\/\//i.test(trimmed)) {
    if (!isSafeHttpUrl(trimmed, ['rubika.ir', 'm.rubika.ir'])) return null
    const base = trimmed.split(/[?#]/)[0] ?? trimmed
    return base.replace(/\/$/, '') || trimmed
  }
  let code = stripAt(trimmed).replace(/^rubika\.ir\//i, '')
  code = code.replace(/^joinc\//i, '').split(/[/?#]/)[0] ?? ''
  if (!code || !/^[a-zA-Z0-9_-]+$/.test(code)) return null
  return `https://rubika.ir/joinc/${code}`
}

function normalizeBale(raw: string | null | undefined): string | null {
  const trimmed = TRIM(raw)
  if (!trimmed) return null
  if (/^https?:\/\//i.test(trimmed)) {
    if (!isSafeHttpUrl(trimmed, ['ble.ir', 'bale.ai'])) return null
    const base = trimmed.split(/[?#]/)[0] ?? trimmed
    return base.replace(/\/$/, '') || trimmed
  }
  const slug = stripAt(trimmed).replace(/^(ble\.ir|bale\.ai)\//i, '').split(/[/?#]/)[0] ?? ''
  if (!slug || !/^[a-zA-Z0-9_]+$/.test(slug)) return null
  return `https://ble.ir/${slug}`
}

const NORMALIZERS: Record<ClubSocialKind, (raw: string | null | undefined) => string | null> = {
  instagram: normalizeInstagram,
  telegram: normalizeTelegram,
  whatsapp: normalizeClubWhatsapp,
  website: normalizeWebsite,
  eitaa: normalizeEitaa,
  rubika: normalizeRubika,
  bale: normalizeBale,
}

export function normalizeClubSocialField(kind: ClubSocialKind, raw: string | null | undefined): string | null {
  return NORMALIZERS[kind](raw)
}

export function normalizeClubSocialPatch(
  body: ClubSocialInput,
): { data: Partial<Record<ClubSocialKind, string | null>>; errors: Partial<Record<ClubSocialKind, string>> } {
  const data: Partial<Record<ClubSocialKind, string | null>> = {}
  const errors: Partial<Record<ClubSocialKind, string>> = {}
  for (const kind of Object.keys(NORMALIZERS) as ClubSocialKind[]) {
    if (body[kind] === undefined) continue
    const raw = body[kind]
    if (raw == null || !String(raw).trim()) {
      data[kind] = null
      continue
    }
    const normalized = NORMALIZERS[kind](raw)
    if (!normalized) errors[kind] = kind
    else data[kind] = normalized
  }
  return { data, errors }
}

function whatsappPublicHref(stored: string): string {
  if (/^https?:\/\//i.test(stored)) return stored
  return whatsappHrefForIranMobile(stored, '')
}

export function buildClubSocialLinks(input: ClubSocialInput): ClubSocialLink[] {
  const order: ClubSocialKind[] = ['instagram', 'telegram', 'whatsapp', 'website', 'eitaa', 'rubika', 'bale']
  const links: ClubSocialLink[] = []
  for (const id of order) {
    const raw = input[id]
    if (!raw || !String(raw).trim()) continue
    const normalized = NORMALIZERS[id](raw)
    if (!normalized) continue
    const href = id === 'whatsapp' ? whatsappPublicHref(normalized) : normalized
    links.push({ id, href, labelKey: `clubs.social.${id}` })
  }
  return links
}

const IG_RESERVED = new Set(['p', 'reel', 'reels', 'tv', 'stories', 'explore', 'accounts'])

function instagramProfileCaption(href: string): string {
  const segments = new URL(href).pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean)
  if (segments.length !== 1) return ''
  const handle = segments[0]!
  if (IG_RESERVED.has(handle.toLowerCase())) return ''
  if (!/^[a-zA-Z0-9._]+$/.test(handle)) return ''
  return `@${handle}`
}

function telegramProfileCaption(href: string): string {
  const slug = new URL(href).pathname.replace(/^\/+|\/+$/g, '').split('/')[0] ?? ''
  if (!slug || slug.startsWith('+') || slug === 'joinchat' || slug === 'c' || slug === 's') return ''
  if (!/^[a-zA-Z0-9_]+$/.test(slug)) return ''
  return `@${slug}`
}

/** User-visible caption next to the platform label (profile handle or hostname only). */
export function clubSocialLinkCaption(kind: ClubSocialKind, href: string): string {
  try {
    if (kind === 'instagram') return instagramProfileCaption(href)
    if (kind === 'telegram') return telegramProfileCaption(href)
    if (kind === 'whatsapp') return ''
    if (kind === 'website') {
      return new URL(href).hostname.replace(/^www\./, '')
    }
    if (kind === 'eitaa' || kind === 'bale') {
      const segments = new URL(href).pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean)
      if (segments.length !== 1) return ''
      const slug = segments[0]!
      if (!/^[a-zA-Z0-9_]+$/.test(slug)) return ''
      return `@${slug}`
    }
    if (kind === 'rubika') {
      const segments = new URL(href).pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean)
      if (segments[0]?.toLowerCase() === 'joinc') return ''
      if (segments.length !== 1) return ''
      const slug = segments[0]!
      if (!/^[a-zA-Z0-9_-]+$/.test(slug)) return ''
      return `@${slug}`
    }
  }
  catch {
    return ''
  }
  return ''
}