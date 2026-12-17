import {
  type CoachAvailabilityBulkConflict,
  type CoachAvailabilityBulkInput,
  normalizeCoachAvailabilityBulkInput,
  previewCoachAvailabilityBulk,
  simulateAvailabilityAfterBulk,
  timeIntervalsOverlap,
} from '#shared/coachAvailabilityBulk.ts'

export async function loadCoachAvailabilityBulkContext(coachId: string, input: CoachAvailabilityBulkInput) {
  const coach = await prisma.coach.findUnique({
    where: { id: coachId },
    include: { availability: true },
  })
  if (!coach) throw createError({ statusCode: 404, statusMessage: 'Coach profile not found' })

  const { startDate, finishDate, weekdays } = input
  const weekdaySet = new Set(weekdays)

  const sessions = await prisma.coachSession.findMany({
    where: {
      coachId,
      status: { not: 'CANCELLED' },
      date: { gte: startDate, lte: finishDate },
    },
    select: { id: true, date: true, startTime: true, endTime: true },
  })

  const courtBookings = await prisma.booking.findMany({
    where: {
      coachId,
      status: { not: 'CANCELLED' },
      slot: { date: { gte: startDate, lte: finishDate } },
    },
    select: {
      id: true,
      slot: { select: { date: true, startTime: true, endTime: true } },
    },
  })

  const existing = coach.availability.map((row) => ({
    id: row.id,
    dayOfWeek: row.dayOfWeek,
    startTime: row.startTime,
    endTime: row.endTime,
  }))

  const conflicts = previewCoachAvailabilityBulk({
    existing,
    input,
    sessions: sessions.map((s) => ({
      id: s.id,
      date: s.date,
      startTime: s.startTime,
      endTime: s.endTime,
    })),
    courtBookings: courtBookings.map((b) => ({
      id: b.id,
      date: b.slot.date,
      startTime: b.slot.startTime,
      endTime: b.slot.endTime,
    })),
  })

  return { coach, existing, conflicts, weekdaySet }
}

export function coachAvailabilityBulkConflictsOrThrow(
  conflicts: CoachAvailabilityBulkConflict[],
  confirmOverride: boolean,
) {
  if (!conflicts.length || confirmOverride) return
  throw createError({
    statusCode: 409,
    statusMessage: 'Coach availability conflicts',
    data: { conflicts },
  })
}

export async function applyCoachAvailabilityBulk(coachId: string, raw: Partial<CoachAvailabilityBulkInput>) {
  let input: CoachAvailabilityBulkInput
  try {
    input = normalizeCoachAvailabilityBulkInput(raw)
  } catch {
    throw createError({ statusCode: 400, statusMessage: 'Invalid input' })
  }

  const { existing, conflicts, weekdaySet } = await loadCoachAvailabilityBulkContext(coachId, input)
  coachAvailabilityBulkConflictsOrThrow(conflicts, input.confirmOverride)

  const simulated = simulateAvailabilityAfterBulk(existing, input)
  const toCreate = simulated.filter((row) => row.id.startsWith('new-'))
  const toDeleteIds: string[] = []

  if (input.confirmOverride) {
    for (const row of existing) {
      if (
        weekdaySet.has(row.dayOfWeek)
        && timeIntervalsOverlap(row.startTime, row.endTime, input.startTime, input.endTime)
      ) {
        toDeleteIds.push(row.id)
      }
    }
  }

  const created = await prisma.$transaction(async (tx) => {
    if (toDeleteIds.length) {
      await tx.coachAvailability.deleteMany({
        where: { id: { in: toDeleteIds }, coachId },
      })
    }
    const rows = []
    for (const row of toCreate) {
      const createdRow = await tx.coachAvailability.create({
        data: {
          coachId,
          dayOfWeek: row.dayOfWeek,
          startTime: row.startTime,
          endTime: row.endTime,
        },
      })
      rows.push(createdRow)
    }
    return rows
  })

  return { created: created.length, deleted: toDeleteIds.length, conflicts }
}

export async function previewCoachAvailabilityBulkForCoach(
  coachId: string,
  raw: Partial<CoachAvailabilityBulkInput>,
) {
  let input: CoachAvailabilityBulkInput
  try {
    input = normalizeCoachAvailabilityBulkInput(raw)
  } catch {
    throw createError({ statusCode: 400, statusMessage: 'Invalid input' })
  }

  const { existing, conflicts } = await loadCoachAvailabilityBulkContext(coachId, input)
  const simulated = simulateAvailabilityAfterBulk(existing, input)

  return {
    conflicts,
    willCreate: simulated.filter((row) => row.id.startsWith('new-')).length,
    willReplace: input.confirmOverride
      ? conflicts.filter((c) => c.kind === 'availability_overlap').length
      : 0,
  }
}