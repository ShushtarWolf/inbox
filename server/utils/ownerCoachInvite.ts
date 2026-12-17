import type { H3Event } from 'h3'
import type { StaffRole } from '@prisma/client'
import {
  affiliationStatus,
  coachInvitedApprovalStatus,
  OWNER_COACH_OTP_PURPOSE,
  parseClubSessionPrice,
} from '#shared/ownerCoachAffiliation.ts'
import { normalizeIranPhone, phoneToSyntheticEmail } from '#shared/phone.ts'
import { assignAddedRole, resolveInviteRoleUpgrade } from '#shared/roles.ts'
import { defaultPermissionsForRole } from '#shared/ownerPermissions.ts'
import { resolveUserDisplayName, userNameFieldsFromParts } from './userNameRecord'
import { createInAppNotification } from './notify'
import { consumePhoneOtp } from './otp'
import { enforceOtpSendPhoneLimit } from './rateLimit'
import { hashSecret } from './password'
import { randomInt } from 'node:crypto'
import { renderOtpSms } from './sms/templates'
import { sendSms } from './sms/service'
import { resolveSmsProvider, resolveSmsPhase } from '#shared/sms.ts'

const COACH_STAFF_ROLE: StaffRole = 'COACH'
const OTP_TTL_MS = 5 * 60 * 1000

async function defaultSportIdForClub(clubId: string) {
  const court = await prisma.court.findFirst({
    where: { clubId },
    include: { sport: true },
  })
  if (court?.sportId) return court.sportId
  const sport = await prisma.sport.findFirst({ where: { slug: 'padel' } })
    || await prisma.sport.findFirstOrThrow()
  return sport.id
}

export async function listOwnerClubCoachAffiliations(clubId: string) {
  const rows = await prisma.staffMembership.findMany({
    where: { clubId, role: COACH_STAFF_ROLE, coachId: { not: null } },
    include: {
      coach: {
        select: {
          id: true,
          nameFa: true,
          nameEn: true,
          sessionPrice: true,
          approvalStatus: true,
          user: { select: { phone: true } },
        },
      },
      user: { select: { phone: true, name: true, nameFamily: true } },
    },
    orderBy: [{ active: 'desc' }, { createdAt: 'desc' }],
  })

  return rows.map((row) => {
    const coach = row.coach!
    const phone = coach.user?.phone || row.user.phone || ''
    return {
      id: row.id,
      coachId: coach.id,
      nameFa: coach.nameFa,
      nameEn: coach.nameEn,
      phone,
      sessionPrice: coach.sessionPrice,
      clubSessionPrice: row.clubSessionPrice,
      status: affiliationStatus(row.active),
      approvalStatus: coach.approvalStatus,
      invitedAt: row.invitedAt?.toISOString() ?? null,
      acceptedAt: row.acceptedAt?.toISOString() ?? null,
    }
  })
}

async function sendOwnerCoachInviteOtp(opts: {
  phone: string
  clubId: string
  name: string
  clubSessionPrice: number | null
  invitedByUserId: string
}) {
  await enforceOtpSendPhoneLimit(opts.phone)

  await prisma.phoneOtp.updateMany({
    where: { phone: opts.phone, purpose: OWNER_COACH_OTP_PURPOSE, consumedAt: null },
    data: { consumedAt: new Date() },
  })

  const code = String(randomInt(100000, 999999))
  const expiresAt = new Date(Date.now() + OTP_TTL_MS)

  await prisma.phoneOtp.create({
    data: {
      phone: opts.phone,
      codeHash: hashSecret(code),
      purpose: OWNER_COACH_OTP_PURPOSE,
      role: 'COACH',
      payloadJson: JSON.stringify({
        clubId: opts.clubId,
        name: opts.name,
        clubSessionPrice: opts.clubSessionPrice,
        invitedByUserId: opts.invitedByUserId,
      }),
      expiresAt,
    },
  })

  const body = renderOtpSms(code)
  const smsMode = resolveSmsProvider()
  const allowDebugFallback =
    (process.env.NODE_ENV !== 'production' || process.env.CI === 'true')
    && (
      smsMode === 'log'
      || (smsMode !== 'live' && process.env.SMS_OTP_DEBUG_FALLBACK === 'true')
    )
  let debugCode: string | undefined
  try {
    await sendSms({ to: opts.phone, body, purpose: 'otp' })
  } catch (err) {
    console.error('[owner-coach-invite] SMS send failed', err instanceof Error ? err.message : 'unknown')
    if (!allowDebugFallback) {
      throw createError({ statusCode: 502, statusMessage: 'SMS delivery failed' })
    }
    debugCode = code
  }
  if (allowDebugFallback && smsMode === 'log') debugCode = code

  return {
    phone: opts.phone,
    expiresIn: Math.floor(OTP_TTL_MS / 1000),
    debugCode,
    smsMode,
    smsPhase: resolveSmsPhase(),
  }
}

export async function inviteOwnerClubCoach(opts: {
  event: H3Event
  club: { id: string; nameFa: string; city: string }
  invitedByUserId: string
  phoneRaw: string
  name?: string
  clubSessionPrice?: unknown
}) {
  const phone = normalizeIranPhone(opts.phoneRaw)
  if (!phone) throw createError({ statusCode: 400, statusMessage: 'Invalid phone' })

  const nameParts = userNameFieldsFromParts(opts.name, undefined)
  const displayName = resolveUserDisplayName(nameParts) || phone
  if (!displayName.trim()) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid input' })
  }

  const clubSessionPrice = parseClubSessionPrice(opts.clubSessionPrice)
  if (opts.clubSessionPrice !== undefined && opts.clubSessionPrice !== null && opts.clubSessionPrice !== ''
    && clubSessionPrice === null) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid input' })
  }

  const user = await prisma.user.findUnique({
    where: { phone },
    include: { coachProfile: true },
  })

  if (user?.coachProfile) {
    const coach = user.coachProfile
    const existing = await prisma.staffMembership.findUnique({
      where: {
        userId_clubId_role: { userId: user.id, clubId: opts.club.id, role: COACH_STAFF_ROLE },
      },
    })
    if (existing?.active) {
      throw createError({ statusCode: 409, statusMessage: 'COACH_ALREADY_AFFILIATED' })
    }

    const membership = existing
      ? await prisma.staffMembership.update({
          where: { id: existing.id },
          data: {
            coachId: coach.id,
            active: false,
            clubSessionPrice,
            invitedAt: new Date(),
            acceptedAt: null,
          },
        })
      : await prisma.staffMembership.create({
          data: {
            userId: user.id,
            clubId: opts.club.id,
            role: COACH_STAFF_ROLE,
            coachId: coach.id,
            active: false,
            clubSessionPrice,
            invitedAt: new Date(),
            permissionsJson: JSON.stringify(defaultPermissionsForRole('COACH')),
          },
        })

    await createInAppNotification({
      userId: user.id,
      type: 'COACH_CLUB_COLLABORATION',
      title: 'درخواست همکاری باشگاه',
      body: `${opts.club.nameFa} شما را به‌عنوان مربی دعوت کرده است.`,
      metadata: { membershipId: membership.id, clubId: opts.club.id },
    })

    return {
      mode: 'collaboration_request' as const,
      membershipId: membership.id,
      coachId: coach.id,
      status: affiliationStatus(false),
    }
  }

  const otp = await sendOwnerCoachInviteOtp({
    phone,
    clubId: opts.club.id,
    name: displayName,
    clubSessionPrice,
    invitedByUserId: opts.invitedByUserId,
  })

  return {
    mode: 'otp' as const,
    ...otp,
  }
}

async function upsertCoachAffiliation(
  db: typeof prisma,
  opts: {
  clubId: string
  userId: string
  coachId: string
  clubSessionPrice: number | null
  active: boolean
},
) {
  const now = new Date()
  return db.staffMembership.upsert({
    where: {
      userId_clubId_role: {
        userId: opts.userId,
        clubId: opts.clubId,
        role: COACH_STAFF_ROLE,
      },
    },
    create: {
      userId: opts.userId,
      clubId: opts.clubId,
      role: COACH_STAFF_ROLE,
      coachId: opts.coachId,
      active: opts.active,
      clubSessionPrice: opts.clubSessionPrice,
      invitedAt: now,
      acceptedAt: opts.active ? now : null,
      permissionsJson: JSON.stringify(defaultPermissionsForRole('COACH')),
    },
    update: {
      coachId: opts.coachId,
      active: opts.active,
      clubSessionPrice: opts.clubSessionPrice,
      invitedAt: now,
      acceptedAt: opts.active ? now : null,
    },
  })
}

export async function verifyOwnerClubCoachOtp(opts: {
  clubId: string
  phoneRaw: string
  code: string
  name?: string
}) {
  const consumed = await consumePhoneOtp({
    phoneRaw: opts.phoneRaw,
    code: opts.code,
    purpose: 'owner_coach_invite',
  })

  const payload = consumed.payload
  if (payload.clubId !== opts.clubId) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid OTP context' })
  }

  const phone = consumed.phone
  const nameFromPayload = typeof payload.name === 'string' ? payload.name : ''
  const nameParts = userNameFieldsFromParts(opts.name || nameFromPayload, undefined)
  const displayName = resolveUserDisplayName(nameParts) || phone
  const clubSessionPrice = parseClubSessionPrice(payload.clubSessionPrice)

  const sportId = await defaultSportIdForClub(opts.clubId)

  const result = await prisma.$transaction(async (tx) => {
    let user = await tx.user.findUnique({ where: { phone } })
    let createdUser = false

    if (!user) {
      user = await tx.user.create({
        data: {
          email: phoneToSyntheticEmail(phone),
          phone,
          name: nameParts.name || displayName,
          nameFamily: nameParts.nameFamily,
          nameEn: nameParts.nameEn || displayName,
          role: 'COACH',
          locale: 'fa',
        },
      })
      createdUser = true
    }
    else {
      if (user.disabledAt) {
        throw createError({ statusCode: 403, statusMessage: 'Account disabled' })
      }
      const upgrade = resolveInviteRoleUpgrade(user, 'COACH')
      if (upgrade === 'slot_full') {
        throw createError({ statusCode: 409, statusMessage: 'USER_ROLE_SLOT_FULL' })
      }
      if (upgrade !== 'already_has') {
        user = await tx.user.update({
          where: { id: user.id },
          data: {
            role: upgrade.role,
            secondaryRole: upgrade.secondaryRole,
            tertiaryRole: upgrade.tertiaryRole,
          },
        })
      }
    }

    let coach = await tx.coach.findUnique({ where: { userId: user.id } })
    let createdCoach = false
    if (!coach) {
      coach = await tx.coach.create({
        data: {
          nameFa: displayName,
          nameEn: displayName,
          sportId,
          userId: user.id,
          clubId: null,
          sessionPrice: clubSessionPrice ?? 400_000,
          approvalStatus: coachInvitedApprovalStatus(),
          appliedAt: new Date(),
          isBookable: false,
        },
      })
      createdCoach = true
    }

    const membership = await upsertCoachAffiliation(tx, {
      clubId: opts.clubId,
      userId: user.id,
      coachId: coach.id,
      clubSessionPrice,
      active: true,
    })

    return { user, coach, membership, createdUser, createdCoach }
  })

  return {
    mode: 'affiliated' as const,
    membershipId: result.membership.id,
    coachId: result.coach.id,
    status: affiliationStatus(true),
    createdUser: result.createdUser,
    createdCoach: result.createdCoach,
  }
}

export async function acceptCoachClubAffiliation(opts: {
  membershipId: string
  coachUserId: string
}) {
  const row = await prisma.staffMembership.findFirst({
    where: {
      id: opts.membershipId,
      role: COACH_STAFF_ROLE,
      coach: { userId: opts.coachUserId },
    },
    include: { club: { select: { nameFa: true } } },
  })
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  if (row.active) {
    return { id: row.id, status: affiliationStatus(true) }
  }

  const updated = await prisma.staffMembership.update({
    where: { id: row.id },
    data: { active: true, acceptedAt: new Date() },
  })

  return { id: updated.id, status: affiliationStatus(true), clubNameFa: row.club.nameFa }
}

export async function listCoachClubAffiliationInvites(coachUserId: string) {
  const coach = await prisma.coach.findUnique({ where: { userId: coachUserId } })
  if (!coach) return []

  const rows = await prisma.staffMembership.findMany({
    where: {
      coachId: coach.id,
      role: COACH_STAFF_ROLE,
      active: false,
    },
    include: {
      club: { select: { id: true, nameFa: true, nameEn: true, slug: true } },
    },
    orderBy: { invitedAt: 'desc' },
  })

  return rows.map((row) => ({
    id: row.id,
    clubSessionPrice: row.clubSessionPrice,
    invitedAt: row.invitedAt?.toISOString() ?? null,
    club: row.club,
  }))
}