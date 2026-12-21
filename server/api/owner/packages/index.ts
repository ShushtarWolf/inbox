import type { OwnerPackagePlayerInput } from '#shared/packageSeatPayment.ts'
import {
  packageListSeatPrice,
  packageUsesPerSessionFees,
} from '#shared/packageSeatPayment.ts'
import { assertPackagesEnabled, packagesEnabledForEvent } from '../../../utils/packagesGate'
import { assertDateNotInPast } from '../../../utils/reservations'
import {
  cancelPackageDraft,
  countPackageSessionsForDraft,
  createOwnerPackageSeats,
  publishPackageDraft,
} from '../../../utils/packages'
import { findOwnerPackageCoach } from '../../../utils/ownerPackageCoach'

export default defineEventHandler(async (event) => {
  const { club, user } = await requireOwnerClub(event, 'calendar')

  if (event.method === 'GET') {
    if (!packagesEnabledForEvent(event)) return []
    const sessionDuration = club.defaultSessionDurationMinutes || 60
    const rows = await prisma.packageDraft.findMany({
      where: { clubId: club.id, status: { not: 'CANCELLED' } },
      include: {
        coach: true,
        court: true,
        bookings: {
          where: { status: { not: 'CANCELLED' } },
          include: {
            athlete: { select: { id: true, name: true, nameFamily: true, phone: true } },
            payment: { select: { id: true, amount: true, method: true, status: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
        _count: {
          select: {
            bookings: { where: { status: { not: 'CANCELLED' } } },
            players: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    })
    return rows.map((row) => {
      const sessionCount = countPackageSessionsForDraft(row, sessionDuration)
      return {
        ...row,
        sessionCount,
        listSeatPrice: packageListSeatPrice(row, sessionCount),
      }
    })
  }

  assertPackagesEnabled(event)
  const body = await readBody<{
    title?: string
    capacity?: number
    price?: number
    discount?: number
    courtFee?: number
    coachFee?: number
    clubProfit?: number
    level?: number
    startDate?: string
    finishDate?: string
    coachId?: string | null
    courtId?: string
    comment?: string
    daysJson?: string
    timesJson?: string
    days?: string[]
    dayTimes?: Record<string, { start: string; end: string }>
    players?: OwnerPackagePlayerInput[]
    publish?: boolean
  }>(event)

  if (!body.courtId) {
    throw createError({ statusCode: 400, statusMessage: 'courtId required' })
  }
  const court = await prisma.court.findFirst({
    where: { id: body.courtId, clubId: club.id },
  })
  if (!court) throw createError({ statusCode: 404, statusMessage: 'Court not found' })

  if (body.coachId) {
    const coach = await findOwnerPackageCoach(club.id, body.coachId)
    if (!coach) throw createError({ statusCode: 404, statusMessage: 'Coach not found' })
  }

  if (body.startDate) assertDateNotInPast(body.startDate)
  if (body.startDate && body.finishDate && body.finishDate < body.startDate) {
    throw createError({ statusCode: 400, statusMessage: 'Finish date must be on or after start date' })
  }

  const capacity = Math.max(1, Math.round(Number(body.capacity) || 8))
  const players = Array.isArray(body.players) ? body.players : []
  if (players.length > capacity) {
    throw createError({ statusCode: 409, statusMessage: 'Package is full' })
  }

  const coachFeeRaw = Math.round(Number(body.coachFee) || 0)
  const coachFee = body.coachId ? Math.max(0, coachFeeRaw) : 0
  const clubProfit = Math.max(0, Math.round(Number(body.clubProfit) || 0))
  const courtFee = Math.max(0, Math.round(Number(body.courtFee) || 0))
  const discount = Math.max(0, Math.round(Number(body.discount) || 0))
  if (courtFee > 0 && discount > courtFee) {
    throw createError({ statusCode: 400, statusMessage: 'DISCOUNT_EXCEEDS_COURT_FEE' })
  }
  const legacyPrice = Math.max(0, Math.round(Number(body.price) || 0))
  if (courtFee <= 0 && legacyPrice <= 0) {
    throw createError({ statusCode: 400, statusMessage: 'courtFee or price required' })
  }
  const storedPrice = courtFee > 0 ? 0 : legacyPrice

  const daysJson = body.daysJson
    || (body.days?.length ? JSON.stringify(body.days) : null)
  const timesJson = body.timesJson
    || (body.dayTimes ? JSON.stringify(body.dayTimes) : null)

  const draft = await prisma.packageDraft.create({
    data: {
      clubId: club.id,
      courtId: body.courtId,
      title: body.title?.trim() || 'پکیج جدید',
      capacity,
      price: storedPrice,
      discount,
      courtFee,
      coachFee,
      clubProfit,
      level: body.level ?? null,
      startDate: body.startDate,
      finishDate: body.finishDate,
      daysJson,
      timesJson,
      coachId: body.coachId || null,
      comment: body.comment,
      createdByUserId: user.id,
      status: 'DRAFT',
    },
  })

  const countSelect = {
    bookings: { where: { status: { not: 'CANCELLED' as const } } },
    players: true,
  }

  // Publish before seats so a conflict 409 never leaves paid seats on a DRAFT.
  if (body.publish) {
    const published = await publishPackageDraft({
      packageId: draft.id,
      clubId: club.id,
      actorUserId: user.id,
    })
    let seats: Awaited<ReturnType<typeof createOwnerPackageSeats>> = []
    if (players.length) {
      try {
        seats = await createOwnerPackageSeats({
          packageId: draft.id,
          clubId: club.id,
          players,
        })
      }
      catch (err) {
        await cancelPackageDraft({
          packageId: draft.id,
          clubId: club.id,
          actorUserId: user.id,
        })
        throw err
      }
    }
    return { ...published, seats }
  }

  let seats: Awaited<ReturnType<typeof createOwnerPackageSeats>> = []
  if (players.length) {
    seats = await createOwnerPackageSeats({
      packageId: draft.id,
      clubId: club.id,
      players,
    })
  }

  const full = await prisma.packageDraft.findUniqueOrThrow({
    where: { id: draft.id },
    include: {
      coach: true,
      court: true,
      _count: { select: countSelect },
    },
  })
  return { ...full, seats }
})
