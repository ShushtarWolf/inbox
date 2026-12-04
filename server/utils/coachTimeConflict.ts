import type { Prisma } from '@prisma/client'
import { addOneHour } from './reservations'

type Db = Pick<Prisma.TransactionClient, 'coachSession' | 'booking' | '$queryRaw'>

export type CoachTimeConflict =
  | { kind: 'coach_session'; sessionId: string }
  | { kind: 'court_booking'; bookingId: string }

/** HH:MM half-open interval overlap (lexicographic compare is safe for zero-padded times). */
export function findCoachAvailabilityForSession(
  availability: Array<{ dayOfWeek: number; startTime: string; endTime: string }>,
  dayOfWeek: number,
  sessionStart: string,
  sessionEnd: string,
) {
  return availability.find((item) =>
    item.dayOfWeek === dayOfWeek
    && item.startTime <= sessionStart
    && item.endTime >= sessionEnd,
  )
}

export function coachTimeIntervalsOverlap(
  existingStart: string,
  existingEnd: string,
  requestedStart: string,
  requestedEnd: string,
): boolean {
  return existingStart < requestedEnd && existingEnd > requestedStart
}

async function lockCoachRow(coachId: string, db: Db) {
  if ('$queryRaw' in db && typeof db.$queryRaw === 'function') {
    await db.$queryRaw`SELECT id FROM "Coach" WHERE id = ${coachId} FOR UPDATE`
  }
}

/** Active coach commitment overlapping an interval (marketplace session or court-tagged booking). */
export async function findCoachTimeConflict(
  coachId: string,
  date: string,
  startTime: string,
  endTime: string = addOneHour(startTime),
  db: Db = prisma,
): Promise<CoachTimeConflict | null> {
  const session = await db.coachSession.findFirst({
    where: {
      coachId,
      date,
      status: { not: 'CANCELLED' },
      startTime: { lt: endTime },
      endTime: { gt: startTime },
    },
    select: { id: true },
  })
  if (session) return { kind: 'coach_session', sessionId: session.id }

  const courtTagged = await db.booking.findFirst({
    where: {
      coachId,
      status: { not: 'CANCELLED' },
      slot: {
        date,
        startTime: { lt: endTime },
        endTime: { gt: startTime },
      },
    },
    select: { id: true },
  })
  if (courtTagged) return { kind: 'court_booking', bookingId: courtTagged.id }

  return null
}

export async function assertCoachTimeAvailable(
  coachId: string,
  date: string,
  startTime: string,
  db: Db = prisma,
  endTime: string = addOneHour(startTime),
) {
  await lockCoachRow(coachId, db)
  const conflict = await findCoachTimeConflict(coachId, date, startTime, endTime, db)
  if (conflict) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Coach is already committed at this time',
    })
  }
}