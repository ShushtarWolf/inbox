import {
  createAndSendPhoneOtp,
  OTP_RESEND_COOLDOWN_MS,
  OtpResendCooldownError,
  type OtpPurpose,
  type OtpRole,
} from '../../../utils/otp'
import { parseGender } from '#shared/gender.ts'
import { canOtpLogin } from '#shared/roles.ts'
import { findUserForPhoneOtp } from '../../../utils/phoneAuth'

export default defineEventHandler(async (event) => {
  await enforceRateLimit(event, 'auth:otp-request')
  const body = await readBody<{
    phone?: string
    purpose?: OtpPurpose
    role?: OtpRole
    name?: string
    nameFamily?: string
    gender?: string
    clubNameFa?: string
    city?: string
    addressFa?: string
    sport?: string
    courtCount?: number | string
    sessionPrice?: number
    experienceYears?: number
    credentialUrls?: string[]
    returnTo?: string
  }>(event)

  const purpose = body.purpose === 'login' ? 'login' : 'register'
  const role = body.role === 'COACH' || body.role === 'CLUB_ADMIN' ? body.role : 'ATHLETE'

  if (purpose === 'register' && role === 'COACH') {
    assertCoachProductEnabled(event)
  }

  // Staff with a password use password login only (XOR — not OTP as well).
  if (purpose === 'login') {
    const match = await findUserForPhoneOtp(body.phone || '')
    if (match && !canOtpLogin(match.user)) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Use password sign-in for this account',
      })
    }
  }

  let gender: 'MALE' | 'FEMALE' | undefined
  if (purpose === 'register') {
    const name = body.name?.trim()
    if (!name) {
      throw createError({ statusCode: 400, statusMessage: 'Name required' })
    }
    const parsedGender = parseGender(body.gender)
    if (!parsedGender) {
      throw createError({ statusCode: 400, statusMessage: 'Gender required' })
    }
    gender = parsedGender
    if (role === 'CLUB_ADMIN' && !body.clubNameFa?.trim()) {
      throw createError({ statusCode: 400, statusMessage: 'Club name required' })
    }
  }

  try {
    const result = await createAndSendPhoneOtp({
      phoneRaw: body.phone || '',
      purpose,
      role: purpose === 'register' ? role : undefined,
      payload: purpose === 'register'
        ? {
            name: body.name?.trim(),
            nameFamily: body.nameFamily?.trim() || '',
            gender,
            clubNameFa: body.clubNameFa?.trim(),
            city: role === 'COACH'
              ? (body.city?.trim() || undefined)
              : (body.city?.trim() || 'تهران'),
            addressFa: body.addressFa?.trim(),
            sport: body.sport,
            courtCount: body.courtCount,
            sessionPrice: typeof body.sessionPrice === 'number' ? body.sessionPrice : undefined,
            experienceYears: typeof body.experienceYears === 'number' ? body.experienceYears : undefined,
            credentialUrls: Array.isArray(body.credentialUrls) ? body.credentialUrls.filter(Boolean) : undefined,
          }
        : undefined,
    })

    return {
      ok: true,
      phone: result.phone,
      expiresIn: result.expiresIn,
      resendAfterSec: Math.floor(OTP_RESEND_COOLDOWN_MS / 1000),
      debugCode: result.debugCode,
      smsMode: result.smsMode,
      smsPhase: result.smsPhase,
    }
  }
  catch (err) {
    if (err instanceof OtpResendCooldownError) {
      throw createError({
        statusCode: 429,
        statusMessage: 'OTP_RESEND_COOLDOWN',
        data: { retryAfterSec: err.retryAfterSec },
      })
    }
    throw err
  }
})
