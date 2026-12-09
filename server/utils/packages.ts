import type { Prisma, PrismaClient } from '@prisma/client'
import {
  ACTIVE_PACKAGE_BOOKING_STATUSES,
  PENDING_PACKAGE_BOOKING_EXPIRY_MINUTES,
  canCancelPackageBooking,
  type PackageConflict,
  type PackageSession,
} from '#shared/packages.ts'
import {
  expandDayTimeRanges,
  parseSeasonTimesJson,
  weekdayNameFromDate,
  type DayTimeRange,
} from '#shared/recurringSessions.ts'
import { canClaimExistingSlotForRecurring } from '#shared/recurringReserve.ts'
import { initialPlatformPaymentFields } from '#shared/bookingPayment.ts'
import {
  packageListSeatPrice,
  packageListSeatPriceWithMembershipDiscount,
  resolveOwnerPackageSeatPayment,
  resolveOwnerPackageSeatPrice,
  resolvePackageSeatKind,
  type OwnerPackagePlayerInput,
} from '#shared/packageSeatPayment.ts'
import { findBestActiveMembership } from './discountMemberships'
import { datesForWeekdaysInRange } from './seasonSlots'
import { formatHour, hourEnd, addMinutes, ensureSlotsForDate } from './slots'
import { hourFromTime } from './seasonSlots'
import { isSlotStartInPast } from '#shared/localDate.ts'
import { prisma } from './prisma'
import { deleteStaleCancelledBooking } from './staleBooking'
import { ensureAthleteUserForOwnerDesk } from './phoneAuth'
import { receiptUrlForPackageBooking } from './receipt'
import { requireOnlinePaymentsForAthlete } from './requireOnlinePayments'
import { cancelPackageBooking } from './cancellations'
import { assertClubAcceptsTransactions } from './listOnlyClubGate'

type DbClient = PrismaClient | Prisma.TransactionClient

export type PackageScheduleInput = {
  startDate: string
  finishDate: string
  days: string[]
  dayTimes?: Record<string, DayTimeRange>
  times?: string[]
  timesJson?: string | null
  daysJson?: string | null
}

function resolveExpandedDayTimes(input: PackageScheduleInput): Record<string, string[]> {
  if (input.dayTimes && Object.keys(input.dayTimes).length) {
    return expandDayTimeRanges(input.dayTimes)
  }
  if (input.timesJson) {
    // Must pass days — parseSeasonTimesJson filters object keys by weekday list.
    // Publish re-expands from stored timesJson only (no live dayTimes); omitting days
    // returned {} and made publish throw PACKAGE_NO_SESSIONS after a clean preview.
    const asRanges = parseSeasonTimesJson(input.timesJson, input.days)
    if (Object.keys(asRanges).length) {
      return expandDayTimeRanges(asRanges)
    }
    try {
      const arr = JSON.parse(input.timesJson) as string[]
      if (Array.isArray(arr) && arr.length && input.days.length) {
        return Object.fromEntries(input.days.map((d) => [d, arr]))
      }
    } catch {
      // ignore
    }
  }
  if (input.times?.length && input.days.length) {
    return Object.fromEntries(input.days.map((d) => [d, input.times!]))
  }
  return {}
}

export function expandPackageSessions(
  input: PackageScheduleInput,
  sessionDurationMinutes = 60,
  /** Injectable clock for tests; production omits and uses wall clock (Tehran via isSlotStartInPast). */
  now: Date = new Date(),
): PackageSession[] {
  const days = input.days.length
    ? input.days
    : (input.daysJson ? (JSON.parse(input.daysJson) as string[]) : [])
  const expanded = resolveExpandedDayTimes({ ...input, days })
  const dates = datesForWeekdaysInRange(input.startDate, input.finishDate, days)
  const sessions: PackageSession[] = []
  for (const date of dates) {
    const weekday = weekdayNameFromDate(date)
    const times = expanded[weekday] || []
    for (const startTime of times) {
      if (isSlotStartInPast(date, startTime, now)) continue
      const hour = hourFromTime(startTime)
      const endTime = sessionDurationMinutes === 60
        ? hourEnd(hour)
        : addMinutes(startTime, sessionDurationMinutes)
      sessions.push({ date, startTime: formatHour(hour) === startTime ? startTime : startTime, endTime })
    }
  }
  return sessions
}

export function countPackageSessionsForDraft(
  pkg: {
    startDate?: string | null
    finishDate?: string | null
    daysJson?: string | null
    timesJson?: string | null
  },
  sessionDurationMinutes = 60,
  now?: Date,
): number {
  if (!pkg.startDate || !pkg.finishDate) return 1
  const days = pkg.daysJson ? (JSON.parse(pkg.daysJson) as string[]) : []
  const sessions = expandPackageSessions(
    {
      startDate: pkg.startDate,
      finishDate: pkg.finishDate,
      days,
      timesJson: pkg.timesJson,
      daysJson: pkg.daysJson,
    },
    sessionDurationMinutes,
    now,
  )
  return Math.max(1, sessions.length)
}

function packageSessionCountForPricing(
  pkg: {
    startDate?: string | null
    finishDate?: string | null
    daysJson?: string | null
    timesJson?: string | null
    club?: { defaultSessionDurationMinutes?: number | null } | null
  },
): number {
  const duration = pkg.club?.defaultSessionDurationMinutes || 60
  return countPackageSessionsForDraft(pkg, duration)
}

export async function lockPackageRow(tx: Prisma.TransactionClient, packageId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "PackageDraft" WHERE id = ${packageId} FOR UPDATE
  `
  if (rows.length === 0) {
    throw createError({ statusCode: 404, statusMessage: 'Package not found' })
  }
}

export async function countActivePackageSeats(
  packageId: string,
  client: DbClient = prisma,
): Promise<number> {
  const [bookings, players] = await Promise.all([
    client.packageBooking.count({
      where: {
        packageId,
        status: { in: [...ACTIVE_PACKAGE_BOOKING_STATUSES] },
      },
    }),
    client.packagePlayer.count({ where: { packageId } }),
  ])
  return bookings + players
}

export async function findPackageConflicts(opts: {
  clubId: string
  courtId: string
  coachId?: string | null
  sessions: PackageSession[]
  excludePackageId?: string
}): Promise<PackageConflict[]> {
  const conflicts: PackageConflict[] = []
  if (!opts.sessions.length) return conflicts

  const dates = [...new Set(opts.sessions.map((s) => s.date))]
  for (const date of dates) {
    await ensureSlotsForDate(opts.clubId, date)
  }

  const slots = await prisma.slot.findMany({
    where: {
      courtId: opts.courtId,
      date: { in: dates },
      displayStatus: { not: 'CANCELLED' },
    },
    include: { booking: true },
  })
  const slotByKey = new Map(slots.map((s) => [`${s.date}|${s.startTime}`, s]))

  for (const session of opts.sessions) {
    const existing = slotByKey.get(`${session.date}|${session.startTime}`) || null
    const bookingRow = existing?.booking as
      | { status: string; packageDraftId?: string | null }
      | null
      | undefined
    const claimable = canClaimExistingSlotForRecurring(
      existing
        ? {
            displayStatus: existing.displayStatus,
            booking: bookingRow
              ? { status: bookingRow.status }
              : null,
          }
        : null,
    )
    if (!claimable) {
      const ownHold = bookingRow?.packageDraftId
        && opts.excludePackageId
        && bookingRow.packageDraftId === opts.excludePackageId
        && bookingRow.status !== 'CANCELLED'
      if (!ownHold) {
        conflicts.push({
          kind: 'court_slot',
          date: session.date,
          startTime: session.startTime,
          slotId: existing?.id,
          label: existing?.displayStatus || 'TAKEN',
        })
      }
    }
  }

  const otherOpen = await prisma.packageDraft.findMany({
    where: {
      clubId: opts.clubId,
      status: 'OPEN',
      ...(opts.excludePackageId ? { id: { not: opts.excludePackageId } } : {}),
      OR: [
        { courtId: opts.courtId },
        ...(opts.coachId ? [{ coachId: opts.coachId }] : []),
      ],
    },
  })

  const sessionKeys = new Set(opts.sessions.map((s) => `${s.date}|${s.startTime}`))
  for (const pkg of otherOpen) {
    if (!pkg.startDate || !pkg.finishDate) continue
    const days = pkg.daysJson ? (JSON.parse(pkg.daysJson) as string[]) : []
    const otherSessions = expandPackageSessions({
      startDate: pkg.startDate,
      finishDate: pkg.finishDate,
      days,
      timesJson: pkg.timesJson,
      daysJson: pkg.daysJson,
    })
    for (const s of otherSessions) {
      const key = `${s.date}|${s.startTime}`
      if (!sessionKeys.has(key)) continue
      if (pkg.courtId === opts.courtId) {
        conflicts.push({
          kind: 'package_court',
          date: s.date,
          startTime: s.startTime,
          packageId: pkg.id,
          label: pkg.title,
        })
      }
      if (opts.coachId && pkg.coachId === opts.coachId) {
        conflicts.push({
          kind: 'package_coach',
          date: s.date,
          startTime: s.startTime,
          packageId: pkg.id,
          label: pkg.title,
        })
      }
    }
  }

  if (opts.coachId) {
    const coachSessions = await prisma.coachSession.findMany({
      where: {
        coachId: opts.coachId,
        status: { not: 'CANCELLED' },
        date: { in: dates },
      },
    })
    for (const cs of coachSessions) {
      if (sessionKeys.has(`${cs.date}|${cs.startTime}`)) {
        conflicts.push({
          kind: 'coach_session',
          date: cs.date,
          startTime: cs.startTime,
          coachSessionId: cs.id,
        })
      }
    }
  }

  return conflicts
}

export async function claimPackageCourtHolds(opts: {
  tx: Prisma.TransactionClient
  packageId: string
  clubId: string
  courtId: string
  coachId?: string | null
  title: string
  sessions: PackageSession[]
}) {
  const court = await opts.tx.court.findFirst({
    where: { id: opts.courtId, clubId: opts.clubId },
    include: { club: true },
  })
  if (!court) throw createError({ statusCode: 404, statusMessage: 'Court not found' })

  for (const session of opts.sessions) {
    await ensureSlotsForDate(opts.clubId, session.date)
    const existing = await opts.tx.slot.findFirst({
      where: {
        courtId: opts.courtId,
        date: session.date,
        startTime: session.startTime,
        displayStatus: { not: 'CANCELLED' },
      },
      include: { booking: true },
    })

    const bookingRow = existing?.booking as
      | { id: string; status: string; packageDraftId?: string | null }
      | null
      | undefined
    const ownHold = bookingRow?.packageDraftId === opts.packageId
      && bookingRow.status !== 'CANCELLED'
    if (!ownHold && !canClaimExistingSlotForRecurring(
      existing
        ? { displayStatus: existing.displayStatus, booking: bookingRow ? { status: bookingRow.status } : null }
        : null,
    )) {
      throw createError({
        statusCode: 409,
        statusMessage: 'PACKAGE_CONFLICT',
        data: {
          conflicts: [{
            kind: 'court_slot',
            date: session.date,
            startTime: session.startTime,
            slotId: existing?.id,
          }],
        },
      })
    }

    let slotId: string
    if (existing) {
      await opts.tx.slot.update({
        where: { id: existing.id },
        data: { displayStatus: 'TEAM' },
      })
      slotId = existing.id
      if (ownHold) continue
      if (bookingRow?.status === 'CANCELLED') {
        await deleteStaleCancelledBooking(opts.tx, bookingRow.id)
      }
    } else {
      const slot = await opts.tx.slot.create({
        data: {
          courtId: opts.courtId,
          date: session.date,
          startTime: session.startTime,
          endTime: session.endTime,
          price: court.price,
          displayStatus: 'TEAM',
        },
      })
      slotId = slot.id
    }

    const booking = await opts.tx.booking.create({
      data: {
        slotId,
        guestName: opts.title,
        coachId: opts.coachId || null,
        packageDraftId: opts.packageId,
        paymentMethod: 'CASH',
        paymentStatus: 'PAY_AT_CLUB',
        status: 'CONFIRMED',
        source: 'CLUB',
      },
    })
    await opts.tx.reservationEvent.create({
      data: {
        bookingId: booking.id,
        type: 'CREATED',
        metadataJson: JSON.stringify({ source: 'class-package', packageId: opts.packageId }),
      },
    })
  }
}

export async function releasePackageCourtHolds(
  packageId: string,
  client: DbClient = prisma,
) {
  const holds = await client.booking.findMany({
    where: {
      packageDraftId: packageId,
      status: { not: 'CANCELLED' },
    },
    select: { id: true, slotId: true },
  })
  for (const hold of holds) {
    await client.booking.update({
      where: { id: hold.id },
      data: { status: 'CANCELLED', cancelledAt: new Date(), cancellationReason: 'package-cancelled' },
    })
    await client.slot.update({
      where: { id: hold.slotId },
      data: { displayStatus: 'FREE' },
    })
  }
  return holds.length
}

export async function publishPackageDraft(opts: {
  packageId: string
  clubId: string
  actorUserId: string
}) {
  return prisma.$transaction(async (tx) => {
    await lockPackageRow(tx, opts.packageId)
    const pkg = await tx.packageDraft.findFirst({
      where: { id: opts.packageId, clubId: opts.clubId },
      include: { club: true, court: true },
    })
    if (!pkg) throw createError({ statusCode: 404, statusMessage: 'Package not found' })
    if (pkg.status === 'CANCELLED') {
      throw createError({ statusCode: 409, statusMessage: 'PACKAGE_CANCELLED' })
    }
    if (!pkg.courtId || !pkg.startDate || !pkg.finishDate) {
      throw createError({ statusCode: 400, statusMessage: 'PACKAGE_SCHEDULE_INCOMPLETE' })
    }
    const days = pkg.daysJson ? (JSON.parse(pkg.daysJson) as string[]) : []
    if (!days.length) {
      throw createError({ statusCode: 400, statusMessage: 'PACKAGE_SCHEDULE_INCOMPLETE' })
    }

    const duration = pkg.club.defaultSessionDurationMinutes || 60
    const sessions = expandPackageSessions({
      startDate: pkg.startDate,
      finishDate: pkg.finishDate,
      days,
      timesJson: pkg.timesJson,
      daysJson: pkg.daysJson,
    }, duration)

    if (!sessions.length) {
      throw createError({ statusCode: 400, statusMessage: 'PACKAGE_NO_SESSIONS' })
    }

    const conflicts = await findPackageConflicts({
      clubId: opts.clubId,
      courtId: pkg.courtId,
      coachId: pkg.coachId,
      sessions,
      excludePackageId: pkg.id,
    })
    if (conflicts.length) {
      throw createError({
        statusCode: 409,
        statusMessage: 'PACKAGE_CONFLICT',
        data: { conflicts },
      })
    }

    // Release prior holds if re-publishing
    await releasePackageCourtHolds(pkg.id, tx)

    await claimPackageCourtHolds({
      tx,
      packageId: pkg.id,
      clubId: opts.clubId,
      courtId: pkg.courtId,
      coachId: pkg.coachId,
      title: pkg.title,
      sessions,
    })

    return tx.packageDraft.update({
      where: { id: pkg.id },
      data: {
        status: 'OPEN',
        publishedAt: new Date(),
      },
      include: {
        coach: true,
        court: true,
        _count: {
          select: {
            bookings: { where: { status: { not: 'CANCELLED' } } },
            players: true,
          },
        },
      },
    })
  })
}

export async function cancelPackageDraft(opts: {
  packageId: string
  clubId: string
  actorUserId?: string
}) {
  const pkg = await prisma.packageDraft.findFirst({
    where: { id: opts.packageId, clubId: opts.clubId },
  })
  if (!pkg) throw createError({ statusCode: 404, statusMessage: 'Package not found' })
  if (pkg.status === 'CANCELLED') return pkg

  // cancelPackageBooking opens its own tx + syncPaymentToParent — do not nest it.
  const seats = await prisma.packageBooking.findMany({
    where: {
      packageId: pkg.id,
      status: { not: 'CANCELLED' },
    },
    include: {
      payment: { select: { id: true, userId: true } },
    },
    orderBy: { createdAt: 'asc' },
  })

  for (const seat of seats) {
    const userId = seat.athleteId || seat.payment?.userId || null
    if (!userId) {
      await prisma.packageBooking.update({
        where: { id: seat.id },
        data: { status: 'CANCELLED', cancelledAt: new Date() },
      })
      continue
    }
    await cancelPackageBooking({
      packageBookingId: seat.id,
      paymentId: seat.payment?.id || null,
      userId,
      actorUserId: opts.actorUserId,
      reason: 'owner_package_cancel',
      moneyOutcome: 'full_wallet_refund',
    })
  }

  return prisma.$transaction(async (tx) => {
    await lockPackageRow(tx, opts.packageId)
    const fresh = await tx.packageDraft.findFirst({
      where: { id: opts.packageId, clubId: opts.clubId },
    })
    if (!fresh) throw createError({ statusCode: 404, statusMessage: 'Package not found' })
    if (fresh.status === 'CANCELLED') return fresh
    await releasePackageCourtHolds(fresh.id, tx)
    return tx.packageDraft.update({
      where: { id: fresh.id },
      data: { status: 'CANCELLED' },
    })
  })
}

export async function bookPackageSeat(opts: {
  packageId: string
  athleteId: string
  days?: string[]
  times?: string[]
}) {
  requireOnlinePaymentsForAthlete()
  return prisma.$transaction(async (tx) => {
    await lockPackageRow(tx, opts.packageId)
    const pkg = await tx.packageDraft.findUnique({
      where: { id: opts.packageId },
      include: { club: true },
    })
    if (!pkg || pkg.club.status !== 'ACTIVE' || pkg.status !== 'OPEN') {
      throw createError({ statusCode: 404, statusMessage: 'Package not found' })
    }
    assertClubAcceptsTransactions(pkg.club)

    const existing = await tx.packageBooking.findFirst({
      where: {
        packageId: pkg.id,
        athleteId: opts.athleteId,
        status: { in: [...ACTIVE_PACKAGE_BOOKING_STATUSES] },
      },
    })
    if (existing) {
      throw createError({ statusCode: 409, statusMessage: 'PACKAGE_ALREADY_BOOKED' })
    }

    const seats = await countActivePackageSeats(pkg.id, tx)
    if (seats >= pkg.capacity) {
      throw createError({ statusCode: 409, statusMessage: 'Package is full' })
    }

    const sessionCount = packageSessionCountForPricing(pkg)
    const membership = await findBestActiveMembership({
      clubId: pkg.clubId,
      userId: opts.athleteId,
    })
    const price = packageListSeatPriceWithMembershipDiscount(
      pkg,
      sessionCount,
      membership?.percent || 0,
    )
    const paymentFields = initialPlatformPaymentFields(price)
    const booking = await tx.packageBooking.create({
      data: {
        packageId: pkg.id,
        athleteId: opts.athleteId,
        price,
        status: 'PENDING',
        paymentStatus: paymentFields.paymentStatus,
        daysJson: opts.days?.length ? JSON.stringify(opts.days) : pkg.daysJson,
        timesJson: opts.times?.length ? JSON.stringify(opts.times) : null,
      },
    })
    await tx.payment.create({
      data: {
        packageBookingId: booking.id,
        ...paymentFields.payment,
      },
    })
    return booking
  })
}

export type OwnerPackageSeatResult = {
  packageBookingId: string
  guestName: string
  guestMobile: string | null
  price: number
  paymentMethod: string
  paymentStatus: string
  seatKind: 'OPEN' | 'STUDENT'
  payUrl: string | null
}

/**
 * Owner desk: add named seats with per-person price + CASH/IPG payment.
 * Each seat is a PackageBooking (counts toward capacity) — not a free PackagePlayer row.
 */
export async function createOwnerPackageSeats(opts: {
  packageId: string
  clubId: string
  players: OwnerPackagePlayerInput[]
  tx?: Prisma.TransactionClient
}): Promise<OwnerPackageSeatResult[]> {
  type Prepared = {
    guestName: string
    guestMobile: string
    athleteId: string
    price: number
    seatPay: ReturnType<typeof resolveOwnerPackageSeatPayment>
  }

  const prepared: Prepared[] = []
  for (const raw of opts.players) {
    const guestName = String(raw.guestName || '').trim()
    if (!guestName) {
      throw createError({ statusCode: 400, statusMessage: 'guestName required' })
    }
    const guestMobile = String(raw.guestMobile || '').trim()
    if (!guestMobile) {
      throw createError({
        statusCode: 400,
        statusMessage: 'guestMobile required for package seat payment',
      })
    }
    const athlete = await ensureAthleteUserForOwnerDesk(guestMobile, { name: guestName })
    if (!athlete) {
      throw createError({ statusCode: 400, statusMessage: 'guestMobile invalid' })
    }
    prepared.push({
      guestName,
      guestMobile,
      athleteId: athlete.id,
      price: 0,
      seatPay: resolveOwnerPackageSeatPayment(0, raw),
    })
  }

  // Dedupe athlete within the same request.
  const seen = new Set<string>()
  for (const row of prepared) {
    if (seen.has(row.athleteId)) {
      throw createError({ statusCode: 409, statusMessage: 'PACKAGE_ALREADY_BOOKED' })
    }
    seen.add(row.athleteId)
  }

  const run = async (tx: Prisma.TransactionClient) => {
    await lockPackageRow(tx, opts.packageId)
    const pkg = await tx.packageDraft.findFirst({
      where: { id: opts.packageId, clubId: opts.clubId },
      include: { club: { select: { defaultSessionDurationMinutes: true } } },
    })
    if (!pkg) throw createError({ statusCode: 404, statusMessage: 'Package not found' })
    const sessionCount = packageSessionCountForPricing(pkg)
    if (pkg.status === 'CANCELLED') {
      throw createError({ statusCode: 409, statusMessage: 'PACKAGE_CANCELLED' })
    }

    const seatsUsed = await countActivePackageSeats(pkg.id, tx)
    if (seatsUsed + prepared.length > pkg.capacity) {
      throw createError({ statusCode: 409, statusMessage: 'Package is full' })
    }

    const results: OwnerPackageSeatResult[] = []
    for (let i = 0; i < prepared.length; i++) {
      const row = prepared[i]!
      const raw = opts.players[i]!
      const seatKind = resolvePackageSeatKind(raw.seatKind)
      let membershipPercent = 0
      const rawPrice = raw.price
      const priceOmitted = rawPrice === null
        || rawPrice === undefined
        || rawPrice === ('' as unknown as number)
        || (typeof rawPrice === 'number' && !Number.isFinite(rawPrice))
      if (priceOmitted && seatKind === 'STUDENT') {
        const membership = await findBestActiveMembership({
          clubId: opts.clubId,
          userId: row.athleteId,
        })
        membershipPercent = membership?.percent || 0
      }
      let price: number
      try {
        price = resolveOwnerPackageSeatPrice(pkg, raw, sessionCount, membershipPercent)
      }
      catch {
        throw createError({ statusCode: 400, statusMessage: 'INVALID_SEAT_PRICE' })
      }
      const seatPay = resolveOwnerPackageSeatPayment(price, raw)

      const existing = await tx.packageBooking.findFirst({
        where: {
          packageId: pkg.id,
          athleteId: row.athleteId,
          status: { in: [...ACTIVE_PACKAGE_BOOKING_STATUSES] },
        },
      })
      if (existing) {
        throw createError({ statusCode: 409, statusMessage: 'PACKAGE_ALREADY_BOOKED' })
      }

      const booking = await tx.packageBooking.create({
        data: {
          packageId: pkg.id,
          athleteId: row.athleteId,
          price,
          seatKind,
          status: seatPay.bookingStatus,
          paymentStatus: seatPay.paymentStatus,
          daysJson: pkg.daysJson,
          timesJson: pkg.timesJson,
        },
      })
      await tx.payment.create({
        data: {
          packageBookingId: booking.id,
          userId: row.athleteId,
          ...seatPay.payment,
        },
      })

      const payUrl = seatPay.paymentMethod === 'IPG' && seatPay.paymentStatus !== 'PAID'
        ? receiptUrlForPackageBooking(booking.id)
        : null

      results.push({
        packageBookingId: booking.id,
        guestName: row.guestName,
        guestMobile: row.guestMobile,
        price,
        paymentMethod: seatPay.paymentMethod,
        paymentStatus: seatPay.paymentStatus,
        seatKind,
        payUrl,
      })
    }
    return results
  }

  if (opts.tx) return run(opts.tx)
  return prisma.$transaction((tx) => run(tx))
}

export async function confirmPackageBookingFromPayment(paymentId: string) {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: { packageBooking: true },
  })
  if (!payment?.packageBookingId || !payment.packageBooking) return
  if (payment.status !== 'PAID') return
  if (payment.packageBooking.status === 'CONFIRMED') return
  if (payment.packageBooking.status === 'CANCELLED') return
  await prisma.packageBooking.update({
    where: { id: payment.packageBookingId },
    data: { status: 'CONFIRMED', paymentStatus: 'PAID' },
  })
}

/** Resolve first session time for package cancel money/permission checks. */
export function packageFirstSessionTime(pkg: {
  startDate?: string | null
  timesJson?: string | null
  daysJson?: string | null
}): string {
  if (!pkg.startDate) return '00:00'
  let firstTime = '00:00'
  if (pkg.timesJson) {
    const expanded = resolveExpandedDayTimes({
      startDate: pkg.startDate,
      finishDate: pkg.startDate,
      days: pkg.daysJson ? (JSON.parse(pkg.daysJson) as string[]) : [],
      timesJson: pkg.timesJson,
    })
    const first = Object.values(expanded).find((t) => t.length)?.[0]
    if (first) firstTime = first
  }
  return firstTime
}

/**
 * Athlete may cancel until the first session starts.
 * Refund eligibility uses canCancelPackageBooking (club window) separately.
 */
export function assertPackageCancelAllowed(pkg: {
  startDate?: string | null
  timesJson?: string | null
  daysJson?: string | null
  club: { cancellationWindowHours: number }
}) {
  if (!pkg.startDate) return
  const firstTime = packageFirstSessionTime(pkg)
  if (isSlotStartInPast(pkg.startDate, firstTime)) {
    throw createError({ statusCode: 409, statusMessage: 'Slot already started' })
  }
  if (!canCancelPackageBooking(pkg.startDate, firstTime, pkg.club.cancellationWindowHours)) {
    throw createError({ statusCode: 409, statusMessage: 'Cancellation window has passed' })
  }
}

export async function expireStalePendingPackageBookings(now = new Date()) {
  const cutoff = new Date(now.getTime() - PENDING_PACKAGE_BOOKING_EXPIRY_MINUTES * 60 * 1000)
  const stale = await prisma.packageBooking.findMany({
    where: {
      status: 'PENDING',
      createdAt: { lt: cutoff },
      paymentStatus: { in: ['PENDING_ONLINE', 'FAILED'] },
    },
    include: { payment: true },
  })

  // Pay-at-club seats stay until desk collects or package starts — only online holds expire.
  let expired = 0
  for (const booking of stale) {
    const claimed = await prisma.$transaction(async (tx) => {
      const seat = await tx.packageBooking.updateMany({
        where: {
          id: booking.id,
          status: 'PENDING',
          paymentStatus: { in: ['PENDING_ONLINE', 'FAILED'] },
        },
        data: { status: 'CANCELLED', cancelledAt: now, paymentStatus: 'FAILED' },
      })
      if (seat.count !== 1) return false

      if (booking.payment && ['PENDING_ONLINE', 'FAILED'].includes(booking.payment.status)) {
        await tx.payment.updateMany({
          where: {
            id: booking.payment.id,
            status: { in: ['PENDING_ONLINE', 'FAILED'] },
          },
          data: { status: 'FAILED' },
        })
      }
      return true
    })
    if (claimed) expired += 1
  }
  return { expired, scanned: stale.length }
}

export { canCancelPackageBooking }
