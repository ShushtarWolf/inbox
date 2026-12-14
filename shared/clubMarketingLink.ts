/** Receipt tokens on /r/:token are long base64url strings; marketing codes stay short. */
export const MARKETING_LINK_CODE_MIN_LEN = 6
export const MARKETING_LINK_CODE_MAX_LEN = 12
export const MARKETING_LINK_CODE_RE = /^[a-z0-9]{6,12}$/

/** Shorter than typical signed receipt tokens on /r/:token. */
export const RECEIPT_ROUTE_MIN_LEN = 18

export const MARKETING_VISITOR_COOKIE = 'inbox_vid'
export const MARKETING_REF_COOKIE = 'inbox_mref'
export const MARKETING_REF_STORAGE_KEY = 'inbox_mref'
export const MARKETING_REF_MAX_AGE_SEC = 30 * 24 * 60 * 60

export const LINK_PREVIEW_BOT_UA_RE = new RegExp(
  [
    'facebookexternalhit',
    'Facebot',
    'Instagram',
    'Twitterbot',
    'LinkedInBot',
    'Slackbot',
    'Discordbot',
    'TelegramBot',
    'WhatsApp',
    'Snapchat',
    'Google-Extended',
    'bingpreview',
    'Embedly',
    'Pinterestbot',
    'vkShare',
    'W3C_Validator',
    'curl/',
    'HeadlessChrome',
  ].join('|'),
  'i',
)

export function isMarketingLinkCodeShape(code: string) {
  const trimmed = code.trim()
  if (trimmed.length < MARKETING_LINK_CODE_MIN_LEN || trimmed.length > MARKETING_LINK_CODE_MAX_LEN) {
    return false
  }
  return MARKETING_LINK_CODE_RE.test(trimmed)
}

export function shouldTryMarketingLinkRoute(segment: string) {
  const code = decodeURIComponent(segment).trim()
  if (code.length >= RECEIPT_ROUTE_MIN_LEN) return false
  return isMarketingLinkCodeShape(code)
}

export function isLinkPreviewBotUserAgent(userAgent: string | undefined | null) {
  if (!userAgent?.trim()) return false
  return LINK_PREVIEW_BOT_UA_RE.test(userAgent)
}

export function marketingLinkPublicPath(code: string) {
  return `/r/${encodeURIComponent(code.trim())}`
}

export function generateMarketingLinkCodeCandidate() {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789'
  const len = 8
  let out = ''
  const bytes = new Uint8Array(len)
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes)
    for (let i = 0; i < len; i++) {
      out += alphabet[bytes[i]! % alphabet.length]!
    }
    return out
  }
  for (let i = 0; i < len; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)]!
  }
  return out
}