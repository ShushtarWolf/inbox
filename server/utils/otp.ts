import { randomInt } from 'node:crypto'
import { hashSecret, verifySecret } from './password'
import { normalizeIranPhone } from '#shared/phone.ts'
import { resolveSmsProvider, resolveSmsPhase } from '#shared/sms.ts'
import { findUserForAdditionalRole, findUserForPhoneOtp, isPhoneRegistered } from './phoneAuth'
import { enforceOtpSendPhoneLimit } from './rateLimit'
import { sendSms } from './sms/service'
import { renderOtpSms } from './sms/templates'

export type OtpPurpose = 'login' | 'register' | 'password_reset' | 'owner_coach_invite'
export type OtpRole = 'ATHLETE' | 'COACH' | 'CLUB_ADMIN'

const OTP_TTL_MS = 5 * 60 * 1000
const MAX_ATTEMPTS = 5
/** Minimum gap between SMS sends for the same phone/purpose (client resend cooldown). */
export function resolveOtpResendCooldownMs(raw: string | undefined, fallback = 60_000): number {
  if (raw === undefined || raw.trim() === '') return fallback
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 0) return fallback
  return Math.floor(n)
}

export const OTP_RESEND_COOLDOWN_MS = resolveOtpResendCooldownMs(process.env.OTP_RESEND_COOLDOWN_MS)

export class OtpResendCooldownError extends Error {
  retryAfterSec: number
  constructor(retryAfterSec: number) {
    super('OTP_RESEND_COOLDOWN')
    this.retryAfterSec = retryAfterSec
  }
}

export function generateOtpCode(): string {
  return String(randomInt(100000, 999999))
}

export async function createAndSendPhoneOtp(opts: {
  phoneRaw: string
  purpose: OtpPurpose
  role?: OtpRole
  payload?: Record<string, unknown>
}) {
  const phone = normalizeIranPhone(opts.phoneRaw)
  if (!phone) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid phone' })
  }

  await enforceOtpSendPhoneLimit(phone)

  const lastSent = await prisma.phoneOtp.findFirst({
    where: { phone, purpose: opts.purpose },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  })
  if (lastSent) {
    const elapsed = Date.now() - lastSent.createdAt.getTime()
    if (elapsed < OTP_RESEND_COOLDOWN_MS) {
      const retryAfterSec = Math.max(1, Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsed) / 1000))
      throw new OtpResendCooldownError(retryAfterSec)
    }
  }

  const smsMode = resolveSmsProvider()
  const uniformOk = () => ({
    phone,
    expiresIn: Math.floor(OTP_TTL_MS / 1000),
    debugCode: undefined as string | undefined,
    smsMode,
    smsPhase: resolveSmsPhase(),
  })

  // Anti-enumeration: login/reset always look successful; SMS only if phone exists.
  // Ops: when an invited employee gets no SMS, check server logs for this skip —
  // usually the owner never invited them (Workers list ≠ dashboard login).
  if (opts.purpose === 'login') {
    const match = await findUserForPhoneOtp(phone)
    if (!match) {
      throw createError({
        statusCode: 404,
        statusMessage: 'PHONE_NOT_REGISTERED',
        data: { code: 'PHONE_NOT_REGISTERED' },
      })
    }
  } else if (opts.purpose === 'password_reset') {
    const match = await findUserForPhoneOtp(phone)
    if (!match) {
      console.info(`[otp] ${opts.purpose} skip send — phone not registered`)
      return uniformOk()
    }
  } else if (await isPhoneRegistered(phone)) {
    // Same phone may register a second platform role (max 2). Owner still needs admin approval.
    const role = opts.role || 'ATHLETE'
    const eligible = await findUserForAdditionalRole(phone, role)
    if (!eligible) {
      throw createError({
        statusCode: 409,
        statusMessage: 'ALREADY_REGISTERED_USE_LOGIN',
        data: { code: 'ALREADY_REGISTERED_USE_LOGIN' },
      })
    }
  }

  await prisma.phoneOtp.updateMany({
    where: { phone, purpose: opts.purpose, consumedAt: null },
    data: { consumedAt: new Date() },
  })

  const code = generateOtpCode()
  const expiresAt = new Date(Date.now() + OTP_TTL_MS)

  await prisma.phoneOtp.create({
    data: {
      phone,
      codeHash: hashSecret(code),
      purpose: opts.purpose,
      role: opts.role || null,
      payloadJson: opts.payload ? JSON.stringify(opts.payload) : null,
      expiresAt,
    },
  })

  const body = renderOtpSms(code)
  // Never expose OTP codes in production — even when SMS is log/dry-run.
  // CI runs the production build artifact with SMS_PROVIDER=log; allow debugCode there.
  const allowDebugFallback =
    (process.env.NODE_ENV !== 'production' || process.env.CI === 'true')
    && (
      smsMode === 'log'
      || (smsMode !== 'live' && process.env.SMS_OTP_DEBUG_FALLBACK === 'true')
    )
  let debugFallback = false
  try {
    // purpose=otp enables Kavenegar Verify Lookup when KAVENEGAR_TEMPLATE is set
    await sendSms({ to: phone, body, purpose: 'otp' })
  } catch (err) {
    console.error('[otp] SMS send failed', err instanceof Error ? err.message : 'unknown')
    if (allowDebugFallback) {
      debugFallback = true
    } else {
      throw createError({
        statusCode: 502,
        statusMessage: 'SMS delivery failed',
      })
    }
  }

  return {
    phone,
    expiresIn: Math.floor(OTP_TTL_MS / 1000),
    /** Returned only while SMS is log/dry-run, or after a non-prod live SMS failure. Never when live send succeeds. */
    debugCode: allowDebugFallback && (smsMode === 'log' || debugFallback) ? code : undefined,
    /** Client may show soft copy when SMS is dry-run (never claim live delivery). */
    smsMode,
    smsPhase: resolveSmsPhase(),
  }
}

export async function consumePhoneOtp(opts: {
  phoneRaw: string
  code: string
  purpose: OtpPurpose
}) {
  const phone = normalizeIranPhone(opts.phoneRaw)
  const code = opts.code?.trim()
  if (!phone || !code) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid input' })
  }

  const record = await prisma.phoneOtp.findFirst({
    where: {
      phone,
      purpose: opts.purpose,
      consumedAt: null,
      expiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: 'desc' },
  })

  if (!record) {
    throw createError({ statusCode: 400, statusMessage: 'OTP expired or missing' })
  }

  const attemptClaimed = await prisma.phoneOtp.updateMany({
    where: {
      id: record.id,
      consumedAt: null,
      expiresAt: { gt: new Date() },
      attempts: { lt: MAX_ATTEMPTS },
    },
    data: { attempts: { increment: 1 } },
  })
  if (attemptClaimed.count !== 1) {
    throw createError({ statusCode: 429, statusMessage: 'Too many attempts' })
  }

  const ok = verifySecret(code, record.codeHash)
  if (!ok) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid OTP' })
  }

  const claimed = await prisma.phoneOtp.updateMany({
    where: {
      id: record.id,
      consumedAt: null,
      expiresAt: { gt: new Date() },
      attempts: { lte: MAX_ATTEMPTS },
    },
    data: { consumedAt: new Date() },
  })
  if (claimed.count !== 1) {
    throw createError({ statusCode: 400, statusMessage: 'OTP expired or already used' })
  }

  return {
    phone,
    role: (record.role as OtpRole | null) || null,
    payload: record.payloadJson ? JSON.parse(record.payloadJson) as Record<string, unknown> : {},
  }
}
