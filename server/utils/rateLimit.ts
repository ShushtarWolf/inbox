import type { H3Event } from 'h3'
import { checkRateLimitBucket } from '#shared/rateLimitBucket.ts'
import { resolveClientIpForRateLimit } from '#shared/clientIp.ts'

const WINDOW_MS = Number(process.env.RATE_LIMIT_WINDOW_MS) || 60_000
const MAX_REQUESTS = Number(process.env.RATE_LIMIT_MAX) || 15

/** Competition join: per IP and per authenticated user (default 10 / min each). */
const COMPETITION_JOIN_WINDOW_MS = Number(process.env.COMPETITION_JOIN_RATE_LIMIT_WINDOW_MS) || 60_000
const COMPETITION_JOIN_MAX = Number(process.env.COMPETITION_JOIN_RATE_LIMIT_MAX) || 10

type RateLimitKeyConfig = {
  windowMs: number
  max: number
  perUser?: boolean
  statusMessage?: string
}

const DISCOUNT_APP_SUBMIT_WINDOW_MS = Number(process.env.DISCOUNT_APP_SUBMIT_WINDOW_MS) || 10 * 60_000
const DISCOUNT_APP_SUBMIT_MAX = Number(process.env.DISCOUNT_APP_SUBMIT_MAX) || 5

/** Pay-link PIN guess: tighter than default (8-char alphabet still large). */
const PAY_LINK_WINDOW_MS = Number(process.env.PAY_LINK_RATE_LIMIT_WINDOW_MS) || 60_000
const PAY_LINK_MAX = Number(process.env.PAY_LINK_RATE_LIMIT_MAX) || 8

const ADMIN_MONEY_REPAIR_WINDOW_MS = Number(process.env.ADMIN_MONEY_REPAIR_RATE_LIMIT_WINDOW_MS) || 60_000
const ADMIN_MONEY_REPAIR_MAX = Number(process.env.ADMIN_MONEY_REPAIR_RATE_LIMIT_MAX) || 6

const KEY_LIMITS: Record<string, RateLimitKeyConfig> = {
  'admin:money-repair-dry-run': {
    windowMs: ADMIN_MONEY_REPAIR_WINDOW_MS,
    max: ADMIN_MONEY_REPAIR_MAX,
    statusMessage: 'ADMIN_MONEY_REPAIR_RATE_LIMITED',
  },
  'competitions:join': {
    windowMs: COMPETITION_JOIN_WINDOW_MS,
    max: COMPETITION_JOIN_MAX,
    perUser: true,
    statusMessage: 'COMPETITION_JOIN_RATE_LIMITED',
  },
  'discount-applications:submit': {
    windowMs: DISCOUNT_APP_SUBMIT_WINDOW_MS,
    max: DISCOUNT_APP_SUBMIT_MAX,
    perUser: true,
    statusMessage: 'DISCOUNT_APPLICATION_RATE_LIMITED',
  },
  'pay-link': {
    windowMs: PAY_LINK_WINDOW_MS,
    max: PAY_LINK_MAX,
    statusMessage: 'PAY_LINK_RATE_LIMITED',
  },
  'reviews:submit': {
    windowMs: Number(process.env.REVIEW_SUBMIT_WINDOW_MS) || 10 * 60_000,
    max: Number(process.env.REVIEW_SUBMIT_MAX) || 8,
    perUser: true,
    statusMessage: 'REVIEW_SUBMIT_RATE_LIMITED',
  },
  'chat:send': {
    windowMs: Number(process.env.CHAT_SEND_WINDOW_MS) || 60_000,
    max: Number(process.env.CHAT_SEND_MAX) || 30,
    perUser: true,
    statusMessage: 'CHAT_SEND_RATE_LIMITED',
  },
  'gift-vouchers:validate': {
    windowMs: Number(process.env.GIFT_VOUCHER_VALIDATE_WINDOW_MS) || 60_000,
    max: Number(process.env.GIFT_VOUCHER_VALIDATE_MAX) || 20,
    perUser: true,
    statusMessage: 'GIFT_VOUCHER_VALIDATE_RATE_LIMITED',
  },
}

/** OTP send: max requests per phone (default 3 / 10 min). */
const OTP_PHONE_SEND_WINDOW_MS = Number(process.env.OTP_PHONE_SEND_WINDOW_MS) || 10 * 60_000
const OTP_PHONE_SEND_MAX = Number(process.env.OTP_PHONE_SEND_MAX) || 3
/** OTP verify: max attempts per phone (default 10 / 10 min) in addition to per-code attempts. */
const OTP_PHONE_VERIFY_WINDOW_MS = Number(process.env.OTP_PHONE_VERIFY_WINDOW_MS) || 10 * 60_000
const OTP_PHONE_VERIFY_MAX = Number(process.env.OTP_PHONE_VERIFY_MAX) || 10

const bucketChains = new Map<string, Promise<unknown>>()

/** Serialize read/check/write per bucket so parallel requests cannot bypass the cap. */
function withBucketLock<T>(bucketKey: string, work: () => Promise<T>): Promise<T> {
  const prev = bucketChains.get(bucketKey) ?? Promise.resolve()
  const run = prev.then(work, work)
  bucketChains.set(bucketKey, run.then(
    () => undefined,
    () => undefined,
  ))
  return run
}

async function rateLimitStorage() {
  try {
    if (process.env.REDIS_URL) {
      return useStorage('redis')
    }
  } catch {
    // redis storage not configured
  }
  // Single-instance / no Redis: in-memory buckets (restores OTP/login).
  // Prefer REDIS_URL on multi-instance Liara so limits share across replicas.
  if (process.env.NODE_ENV === 'production' && !process.env.REDIS_URL) {
    console.warn('[rateLimit] REDIS_URL unset — using in-memory buckets')
  }
  return useStorage('cache')
}

async function enforceBucket(
  bucketKey: string,
  windowMs: number,
  max: number,
  statusMessage = 'errors.rateLimited',
) {
  await withBucketLock(bucketKey, async () => {
    const storage = await rateLimitStorage()
    const now = Date.now()
    const existing = await storage.getItem<{ count: number; resetAt: number }>(bucketKey)
    const result = checkRateLimitBucket(existing, now, { windowMs, max })

    if (!result.allowed) {
      throw createError({ statusCode: 429, statusMessage })
    }

    const ttlSeconds = Math.max(1, Math.ceil((result.bucket.resetAt - now) / 1000))
    await storage.setItem(bucketKey, result.bucket, { ttl: ttlSeconds })
  })
}

export async function enforceRateLimit(event: H3Event, key: string) {
  const config = KEY_LIMITS[key]
  const windowMs = config?.windowMs ?? WINDOW_MS
  const max = config?.max ?? MAX_REQUESTS
  const statusMessage = config?.statusMessage ?? 'errors.rateLimited'

  const ip = clientIpForRateLimit(event)
  await enforceBucket(`rate:${key}:${ip}`, windowMs, max, statusMessage)

  if (config?.perUser) {
    const session = await readUserSessionSafe(event)
    const userId = session?.user?.id
    if (userId) {
      await enforceBucket(`rate:${key}:user:${userId}`, windowMs, max, statusMessage)
    }
  }
}

/**
 * Prefer platform client-IP headers (Liara/Cloudflare set these from the socket).
 * For X-Forwarded-For, use the rightmost hop (added by the edge), not the leftmost
 * (client-spoofable).
 */
export function clientIpForRateLimit(event: H3Event): string {
  const headers = getRequestHeaders(event)
  return resolveClientIpForRateLimit({
    platformIp: firstHeaderValue(headers['cf-connecting-ip'])
      || firstHeaderValue(headers['x-real-ip'])
      || firstHeaderValue(headers['true-client-ip']),
    xForwardedFor: firstHeaderValue(headers['x-forwarded-for']),
    fallback: getRequestIP(event),
  })
}

function firstHeaderValue(value: string | string[] | undefined) {
  if (!value) return ''
  const raw = Array.isArray(value) ? value[0] : value
  return (raw || '').trim()
}

/** Per-phone OTP send limit (Iranian mobile already normalized to 09…). */
export async function enforceOtpSendPhoneLimit(phone: string) {
  await enforceBucket(`rate:auth:otp-send-phone:${phone}`, OTP_PHONE_SEND_WINDOW_MS, OTP_PHONE_SEND_MAX)
}

/** Per-phone OTP verify limit. */
export async function enforceOtpVerifyPhoneLimit(phone: string) {
  await enforceBucket(`rate:auth:otp-verify-phone:${phone}`, OTP_PHONE_VERIFY_WINDOW_MS, OTP_PHONE_VERIFY_MAX)
}
