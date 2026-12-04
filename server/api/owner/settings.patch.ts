import { clampBookingHorizonDays } from '#shared/bookingHorizon.ts'
import { parseClubImageInput } from '#shared/clubImageUrl.ts'
import { submitClubShebaChange } from '../../utils/shebaChange'
import { parseSessionDurationsJson } from '#shared/courtFacilities.ts'
import { normalizeClubSocialPatch, normalizeClubSocialField } from '#shared/clubSocialLinks.ts'

export default defineEventHandler(async (event) => {
  const { club } = await requireOwnerClub(event, 'settings')
  const body = await readBody<{
    nameFa?: string
    nameEn?: string
    addressFa?: string
    addressEn?: string
    city?: string
    district?: string | null
    lat?: number | null
    lng?: number | null
    openHour?: number
    closeHour?: number
    cancellationWindowHours?: number
    insideWindowRefundBps?: number
    rescheduleWindowHours?: number
    bookingHorizonDays?: number
    waitlistEnabled?: boolean
    allowCashAtClub?: boolean
    phone?: string | null
    receiptPhone?: string | null
    bookingNotifyPhone?: string | null
    whatsapp?: string | null
    instagram?: string | null
    telegram?: string | null
    website?: string | null
    eitaa?: string | null
    rubika?: string | null
    bale?: string | null
    image?: string | null
    amenitiesJson?: string | null
    sessionDurationsJson?: string | null
    defaultSessionDurationMinutes?: number
    descriptionFa?: string | null
    descriptionEn?: string | null
    sheba?: string | null
  }>(event)

  const data: Record<string, unknown> = {}

  if (body.nameFa !== undefined) {
    const value = body.nameFa.trim()
    if (!value) throw createError({ statusCode: 400, statusMessage: 'nameFa is required' })
    data.nameFa = value
  }
  if (body.nameEn !== undefined) {
    const value = body.nameEn.trim()
    if (!value) throw createError({ statusCode: 400, statusMessage: 'nameEn is required' })
    data.nameEn = value
  }
  if (body.addressFa !== undefined) {
    const value = body.addressFa.trim()
    if (!value) throw createError({ statusCode: 400, statusMessage: 'addressFa is required' })
    data.addressFa = value
  }
  if (body.addressEn !== undefined) {
    const value = body.addressEn.trim()
    if (!value) throw createError({ statusCode: 400, statusMessage: 'addressEn is required' })
    data.addressEn = value
  }
  if (body.city !== undefined) {
    const value = body.city.trim()
    if (!value) throw createError({ statusCode: 400, statusMessage: 'city is required' })
    data.city = value
  }
  if (body.district !== undefined) data.district = body.district?.trim() || null
  if (body.lat !== undefined || body.lng !== undefined) {
    if (body.lat === null && body.lng === null) {
      data.lat = null
      data.lng = null
    } else {
      const lat = body.lat
      const lng = body.lng
      if (typeof lat !== 'number' || !Number.isFinite(lat) || lat < -90 || lat > 90) {
        throw createError({ statusCode: 400, statusMessage: 'lat must be between -90 and 90' })
      }
      if (typeof lng !== 'number' || !Number.isFinite(lng) || lng < -180 || lng > 180) {
        throw createError({ statusCode: 400, statusMessage: 'lng must be between -180 and 180' })
      }
      data.lat = lat
      data.lng = lng
    }
  }
  if (body.phone !== undefined) data.phone = body.phone?.trim() || null
  if (body.receiptPhone !== undefined) data.receiptPhone = body.receiptPhone?.trim() || null
  if (body.bookingNotifyPhone !== undefined) data.bookingNotifyPhone = body.bookingNotifyPhone?.trim() || null
  if (body.whatsapp !== undefined) {
    const raw = body.whatsapp?.trim() || null
    if (!raw) data.whatsapp = null
    else {
      const normalized = normalizeClubSocialField('whatsapp', raw)
      if (!normalized) throw createError({ statusCode: 400, statusMessage: 'whatsapp is invalid' })
      data.whatsapp = normalized
    }
  }
  {
    const { data: socialData, errors } = normalizeClubSocialPatch({
      instagram: body.instagram,
      telegram: body.telegram,
      website: body.website,
      eitaa: body.eitaa,
      rubika: body.rubika,
      bale: body.bale,
    })
    if (Object.keys(errors).length) {
      throw createError({ statusCode: 400, statusMessage: 'One or more social links are invalid' })
    }
    Object.assign(data, socialData)
  }
  if (body.image !== undefined) {
    const parsed = parseClubImageInput(body.image)
    if (!parsed.ok) {
      throw createError({ statusCode: 400, statusMessage: 'image must be a valid URL' })
    }
    data.image = parsed.value
  }
  if (body.waitlistEnabled !== undefined) data.waitlistEnabled = Boolean(body.waitlistEnabled)
  if (body.allowCashAtClub !== undefined) data.allowCashAtClub = Boolean(body.allowCashAtClub)
  if (body.amenitiesJson !== undefined) data.amenitiesJson = body.amenitiesJson
  if (body.sessionDurationsJson !== undefined) {
    data.sessionDurationsJson = body.sessionDurationsJson
    const durations = parseSessionDurationsJson(body.sessionDurationsJson)
    data.defaultSessionDurationMinutes = durations[0] || 60
  }
  if (body.descriptionFa !== undefined) data.descriptionFa = body.descriptionFa?.trim() || null
  if (body.descriptionEn !== undefined) data.descriptionEn = body.descriptionEn?.trim() || null
  if (body.defaultSessionDurationMinutes !== undefined && body.sessionDurationsJson === undefined) {
    const value = Number(body.defaultSessionDurationMinutes)
    if (!Number.isFinite(value) || value <= 0) {
      throw createError({ statusCode: 400, statusMessage: 'defaultSessionDurationMinutes must be positive' })
    }
    data.defaultSessionDurationMinutes = value
  }

  for (const key of ['openHour', 'closeHour', 'cancellationWindowHours', 'rescheduleWindowHours'] as const) {
    if (body[key] !== undefined) {
      const value = Number(body[key])
      if (!Number.isFinite(value) || value < 0) {
        throw createError({ statusCode: 400, statusMessage: `${key} must be a non-negative number` })
      }
      data[key] = value
    }
  }

  if (body.insideWindowRefundBps !== undefined) {
    const value = Math.floor(Number(body.insideWindowRefundBps))
    if (!Number.isFinite(value) || value < 0 || value > 10_000) {
      throw createError({ statusCode: 400, statusMessage: 'insideWindowRefundBps must be 0–10000' })
    }
    data.insideWindowRefundBps = value
  }

  if (body.bookingHorizonDays !== undefined) {
    data.bookingHorizonDays = clampBookingHorizonDays(body.bookingHorizonDays)
  }

  if (data.openHour !== undefined && data.closeHour !== undefined && Number(data.openHour) >= Number(data.closeHour)) {
    throw createError({ statusCode: 400, statusMessage: 'openHour must be before closeHour' })
  }

  let shebaSideEffect: Awaited<ReturnType<typeof submitClubShebaChange>> | null = null
  if (body.sheba !== undefined) {
    shebaSideEffect = await submitClubShebaChange(club.id, body.sheba)
  }

  const updated = await prisma.club.update({
    where: { id: club.id },
    data,
  })

  return {
    id: updated.id,
    slug: updated.slug,
    nameFa: updated.nameFa,
    nameEn: updated.nameEn,
    city: updated.city,
    district: updated.district,
    addressFa: updated.addressFa,
    addressEn: updated.addressEn,
    lat: updated.lat,
    lng: updated.lng,
    phone: updated.phone,
    receiptPhone: updated.receiptPhone,
    bookingNotifyPhone: updated.bookingNotifyPhone,
    whatsapp: updated.whatsapp,
    instagram: updated.instagram,
    telegram: updated.telegram,
    website: updated.website,
    eitaa: updated.eitaa,
    rubika: updated.rubika,
    bale: updated.bale,
    image: updated.image,
    openHour: updated.openHour,
    closeHour: updated.closeHour,
    defaultSessionDurationMinutes: updated.defaultSessionDurationMinutes,
    sessionDurationsJson: updated.sessionDurationsJson,
    amenitiesJson: updated.amenitiesJson,
    descriptionFa: updated.descriptionFa,
    descriptionEn: updated.descriptionEn,
    cancellationWindowHours: updated.cancellationWindowHours,
    insideWindowRefundBps: updated.insideWindowRefundBps,
    rescheduleWindowHours: updated.rescheduleWindowHours,
    bookingHorizonDays: updated.bookingHorizonDays,
    waitlistEnabled: updated.waitlistEnabled,
    allowCashAtClub: updated.allowCashAtClub,
    sheba: shebaSideEffect?.sheba ?? updated.sheba,
  }
})
