import {
  classifyBlockCandidate,
  classifyUnblockCandidate,
  sortSlotRefsByDateTime,
  type BlockConflictRef,
  type BlockSlotRef,
  type UnblockConflictRef,
} from '#shared/blockWeekly.ts'
import type { SeasonSessionOccurrence } from '#shared/seasonSessions.ts'
import { isSlotStartInPast } from '#shared/localDate.ts'
import { applyBlockSlotIds, applyUnblockSlotIds } from './blockWeekly'
import { hourFromTime } from './seasonSlots'
import { ensureSlotsForDate, formatHour } from './slots'
import { slotActiveBooking } from '#shared/slotActiveBooking.ts'
import { prisma } from './prisma'

export type SeasonBlockPreviewResult = {
  willBlock: BlockSlotRef[]
  willBlockCount: number
  conflicts: BlockConflictRef[]
  skippedCount: number
}

type GuestBlockData = {
  guestName: string | null
  guestFamily: string | null
  guestMobile: string | null
  comments: string | null
}

async function loadCourt(clubId: string, courtId: string) {
  return prisma.court.findFirst({
    where: { id: courtId, clubId },
    include: { club: true },
  })
}

/** Dry-run season-range block for explicit session list. */
export async function previewSeasonBlock(opts: {
  clubId: string
  sessions: SeasonSessionOccurrence[]
}): Promise<SeasonBlockPreviewResult> {
  const courtCache = new Map<string, Awaited<ReturnType<typeof loadCourt>>>()
  const willBlock: BlockSlotRef[] = []
  const conflicts: BlockConflictRef[] = []
  const seen = new Set<string>()

  for (const session of opts.sessions) {
    const key = `${session.courtId}|${session.date}|${session.startTime}`
    if (seen.has(key)) continue
    seen.add(key)

    let court = courtCache.get(session.courtId)
    if (court === undefined) {
      court = await loadCourt(opts.clubId, session.courtId)
      courtCache.set(session.courtId, court)
    }
    const startTime = formatHour(hourFromTime(session.startTime))
    const date = session.date

    if (!court) {
      conflicts.push({ date, startTime, courtId: session.courtId, reason: 'MISSING' })
      continue
    }

    const hour = hourFromTime(startTime)
    const openHour = court.openHour ?? court.club.openHour
    const closeHour = court.closeHour ?? court.club.closeHour
    if (hour < openHour || hour >= closeHour) {
      conflicts.push({ date, startTime, courtId: court.id, reason: 'OUTSIDE_HOURS' })
      continue
    }
    if (isSlotStartInPast(date, startTime)) {
      conflicts.push({ date, startTime, courtId: court.id, reason: 'PAST' })
      continue
    }

    await ensureSlotsForDate(opts.clubId, date)
    const existing = await prisma.slot.findFirst({
      where: { courtId: court.id, date, startTime, displayStatus: { not: 'CANCELLED' } },
      include: { bookings: true },
    })
    if (!existing) {
      conflicts.push({ date, startTime, courtId: court.id, reason: 'MISSING' })
      continue
    }

    const verdict = classifyBlockCandidate({
      displayStatus: existing.displayStatus,
      bookingSource: slotActiveBooking(existing)?.source,
      bookingStatus: slotActiveBooking(existing)?.status,
    })
    if (verdict !== 'BLOCKABLE') {
      conflicts.push({ date, startTime, courtId: court.id, slotId: existing.id, reason: 'OCCUPIED' })
      continue
    }

    willBlock.push({ date, startTime, courtId: court.id, slotId: existing.id })
  }

  return {
    willBlock: sortSlotRefsByDateTime(willBlock),
    willBlockCount: willBlock.length,
    conflicts: sortSlotRefsByDateTime(conflicts),
    skippedCount: conflicts.length,
  }
}

export async function applySeasonBlock(opts: {
  clubId: string
  sessions: SeasonSessionOccurrence[]
  acceptSkips: boolean
  guestData: GuestBlockData
}) {
  const preview = await previewSeasonBlock({
    clubId: opts.clubId,
    sessions: opts.sessions,
  })

  if (preview.willBlockCount === 0) {
    throw createError({
      statusCode: 409,
      statusMessage: 'NO_BLOCKABLE_SLOTS',
      data: {
        willBlockCount: 0,
        skippedCount: preview.skippedCount,
        willBlock: preview.willBlock,
        conflicts: preview.conflicts,
      },
    })
  }

  if (preview.skippedCount > 0 && !opts.acceptSkips) {
    throw createError({
      statusCode: 409,
      statusMessage: 'BLOCK_CONFLICTS_NEED_CONFIRM',
      data: {
        willBlockCount: preview.willBlockCount,
        skippedCount: preview.skippedCount,
        willBlock: preview.willBlock,
        conflicts: preview.conflicts,
      },
    })
  }

  const slotIds = preview.willBlock.map((row) => row.slotId).filter((id): id is string => Boolean(id))
  const result = await applyBlockSlotIds({
    clubId: opts.clubId,
    slotIds,
    guestData: opts.guestData,
  })

  return {
    ok: true as const,
    count: result.count,
    skippedCount: preview.skippedCount,
    conflicts: preview.conflicts,
  }
}

export type SeasonUnblockPreviewResult = {
  willUnblock: BlockSlotRef[]
  willUnblockCount: number
  conflicts: UnblockConflictRef[]
  skippedCount: number
}

/** Dry-run season-range unblock (same schedule shape as season block). */
export async function previewSeasonUnblock(opts: {
  clubId: string
  sessions: SeasonSessionOccurrence[]
}): Promise<SeasonUnblockPreviewResult> {
  const courtCache = new Map<string, Awaited<ReturnType<typeof loadCourt>>>()
  const willUnblock: BlockSlotRef[] = []
  const conflicts: UnblockConflictRef[] = []
  const seen = new Set<string>()

  for (const session of opts.sessions) {
    const key = `${session.courtId}|${session.date}|${session.startTime}`
    if (seen.has(key)) continue
    seen.add(key)

    let court = courtCache.get(session.courtId)
    if (court === undefined) {
      court = await loadCourt(opts.clubId, session.courtId)
      courtCache.set(session.courtId, court)
    }
    const startTime = formatHour(hourFromTime(session.startTime))
    const date = session.date

    if (!court) {
      conflicts.push({ date, startTime, courtId: session.courtId, reason: 'MISSING' })
      continue
    }

    // Match weekly unblock: past occurrences are silently skipped (not conflicts).
    if (isSlotStartInPast(date, startTime)) {
      continue
    }

    await ensureSlotsForDate(opts.clubId, date)
    const existing = await prisma.slot.findFirst({
      where: { courtId: court.id, date, startTime, displayStatus: { not: 'CANCELLED' } },
      include: { bookings: true },
    })
    if (!existing) {
      conflicts.push({ date, startTime, courtId: court.id, reason: 'MISSING' })
      continue
    }

    const verdict = classifyUnblockCandidate({
      displayStatus: existing.displayStatus,
      bookingSource: slotActiveBooking(existing)?.source,
      bookingStatus: slotActiveBooking(existing)?.status,
    })
    if (verdict === 'UNBLOCKABLE') {
      willUnblock.push({ date, startTime, courtId: court.id, slotId: existing.id })
      continue
    }
    conflicts.push({
      date,
      startTime,
      courtId: court.id,
      slotId: existing.id,
      reason: verdict === 'NOT_CLUB' ? 'NOT_CLUB' : 'NOT_BLOCKED',
    })
  }

  return {
    willUnblock: sortSlotRefsByDateTime(willUnblock),
    willUnblockCount: willUnblock.length,
    conflicts: sortSlotRefsByDateTime(conflicts),
    skippedCount: conflicts.length,
  }
}

export async function applySeasonUnblock(opts: {
  clubId: string
  sessions: SeasonSessionOccurrence[]
  acceptSkips: boolean
}) {
  const preview = await previewSeasonUnblock({
    clubId: opts.clubId,
    sessions: opts.sessions,
  })

  if (preview.willUnblockCount === 0) {
    throw createError({
      statusCode: 409,
      statusMessage: 'NO_UNBLOCKABLE_SLOTS',
      data: {
        willUnblockCount: 0,
        skippedCount: preview.skippedCount,
        willUnblock: preview.willUnblock,
        conflicts: preview.conflicts,
      },
    })
  }

  if (preview.skippedCount > 0 && !opts.acceptSkips) {
    throw createError({
      statusCode: 409,
      statusMessage: 'UNBLOCK_CONFLICTS_NEED_CONFIRM',
      data: {
        willUnblockCount: preview.willUnblockCount,
        skippedCount: preview.skippedCount,
        willUnblock: preview.willUnblock,
        conflicts: preview.conflicts,
      },
    })
  }

  const slotIds = preview.willUnblock.map((row) => row.slotId).filter((id): id is string => Boolean(id))
  const result = await applyUnblockSlotIds({
    clubId: opts.clubId,
    slotIds,
  })

  return {
    ok: true as const,
    count: result.count,
    skippedCount: preview.skippedCount,
    conflicts: preview.conflicts,
  }
}
