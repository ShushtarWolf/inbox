import { canAddRole } from '#shared/roles.ts'
import { normalizeCoachCity } from '#shared/iranCityOptions.ts'
import { parseGender } from '#shared/gender.ts'
import { toSessionUser, touchLastLogin } from '../../utils/auth'
import { resolveUserDisplayName, userNameFieldsFromParts } from '../../utils/userNameRecord'

/**
 * Coach password registration (new accounts only). Existing users must use OTP coach
 * registration (`/api/auth/otp/*`) so phone ownership is proven (BUG_TRIAGE S1).
 */
export default defineEventHandler(async (event) => {
  assertCoachProductEnabled(event)
  await enforceRateLimit(event, 'auth:register-coach')
  const body = await readBody<{
    name?: string
    nameFamily?: string
    email?: string
    phone?: string
    password?: string
    locale?: string
    gender?: string
    clubId?: string
    bioFa?: string
    bioEn?: string
    sessionPrice?: number
    sport?: string
    experienceYears?: number
    avatarUrl?: string
    credentialUrls?: string[]
    city?: string
    returnTo?: string
  }>(event)

  const nameParts = userNameFieldsFromParts(body.name, body.nameFamily)
  const displayName = resolveUserDisplayName(nameParts)
  const email = body.email?.trim().toLowerCase()
  const password = body.password ?? ''
  const clubId = body.clubId?.trim() || ''
  const phone = body.phone?.trim() || undefined
  const gender = parseGender(body.gender)

  if (!nameParts.name.trim() || !email || password.length < 6 || !gender) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid input' })
  }
  rejectDemoEmailInProduction(email)

  const club = clubId
    ? await prisma.club.findFirst({ where: { id: clubId, status: 'ACTIVE' } })
    : null
  if (clubId && !club) {
    throw createError({ statusCode: 404, statusMessage: 'Club not found' })
  }

  const existingByEmail = await prisma.user.findUnique({ where: { email } })
  const existingByPhone = phone
    ? await prisma.user.findUnique({ where: { phone } })
    : null
  if (existingByEmail && existingByPhone && existingByEmail.id !== existingByPhone.id) {
    throw createError({ statusCode: 409, statusMessage: 'Email and phone belong to different accounts' })
  }
  const existingUser = existingByEmail || existingByPhone
  if (existingUser && !canAddRole(existingUser, 'COACH')) {
    throw createError({
      statusCode: 409,
      statusMessage: existingByEmail ? 'Email already registered' : 'Phone already registered',
    })
  }
  if (existingUser) {
    const coachExists = await prisma.coach.findUnique({ where: { userId: existingUser.id } })
    if (coachExists) {
      throw createError({ statusCode: 409, statusMessage: 'Coach profile already exists' })
    }
    // S1: password signup cannot merge into an existing login — use OTP coach registration (proves phone).
    throw createError({
      statusCode: 403,
      statusMessage: 'EXISTING_ACCOUNT_USE_OTP',
    })
  }

  const court = club
    ? await prisma.court.findFirst({ where: { clubId: club.id }, include: { sport: true } })
    : null
  const sportSlug = body.sport === 'tennis' ? 'tennis' : 'padel'
  const sport = court?.sport || await prisma.sport.findFirstOrThrow({ where: { slug: sportSlug } })
  const locale = body.locale === 'en' ? 'en' : 'fa'
  const sessionPrice = body.sessionPrice !== undefined ? Math.max(0, Math.round(body.sessionPrice)) : 400000
  const experienceYears = body.experienceYears !== undefined
    ? Math.max(0, Math.min(40, Math.round(body.experienceYears)))
    : 0

  const result = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
          data: {
            name: nameParts.name,
            nameFamily: nameParts.nameFamily,
            nameEn: nameParts.nameEn,
            email,
            role: 'COACH',
            passwordHash: hashSecret(password),
            locale,
            gender,
            phone: phone || null,
            avatarUrl: body.avatarUrl?.trim() || null,
          },
        })

    const coach = await tx.coach.create({
      data: {
        nameFa: displayName,
        nameEn: displayName,
        city: normalizeCoachCity(body.city) ?? normalizeCoachCity(club?.city),
        sportId: sport.id,
        // Coaches are independent — no club affiliation at signup.
        clubId: null,
        userId: user.id,
        bioFa: body.bioFa?.trim() || null,
        bioEn: body.bioEn?.trim() || body.bioFa?.trim() || null,
        sessionPrice,
        experienceYears,
        photo: body.avatarUrl?.trim() || null,
        credentialsJson: body.credentialUrls?.length ? JSON.stringify(body.credentialUrls) : null,
        isBookable: true,
        approvalStatus: 'PENDING',
        appliedAt: new Date(),
      },
    })

    const defaultDays = [1, 2, 3, 4, 5]
    await tx.coachAvailability.createMany({
      data: defaultDays.map((dayOfWeek) => ({
        coachId: coach.id,
        dayOfWeek,
        startTime: '09:00',
        endTime: '17:00',
      })),
    })

    return { user, coach }
  })

  notifyAdminCoachApplication({
    coachName: displayName,
    city: result.coach.city,
    email,
  })

  await setUserSession(event, { user: toSessionUser(result.user) })
  await touchLastLogin(result.user.id)
  return {
    id: result.user.id,
    email: result.user.email,
    name: result.user.name,
    role: result.user.role,
    secondaryRole: result.user.secondaryRole,
    tertiaryRole: result.user.tertiaryRole,
    locale: result.user.locale,
    coachId: result.coach.id,
    redirectTo: '/coach/pending',
  }
})
