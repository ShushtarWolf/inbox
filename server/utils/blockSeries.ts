import { bookedGuestKey } from '#shared/courtSlotSelection.ts'
import { classifyUnblockCandidate } from '#shared/blockWeekly.ts'
import { isClubDeskHoldBooking } from '#shared/deskHoldBooking.ts'
import { isSlotStartInPast } from '#shared/localDate.ts'
import { applyUnblockSlotIds } from './blockWeekly'
import { prisma } from './prisma'
import { activeSlotBooking } from './reservations'

export type BlockSeriesSlotRef = {
  slotId: string
  date: string
  startTime: string
  courtId: string
}

function isUnblockableClubBlock(slot: {
  displayStatus: string
  booking?: {
    status: string
    source?: string | null
    payment?: { id?: string } | null
    packageDraftId?: string | null
    coachId?: string | null
    guestName?: string | null
    guestFamily?: string | null
    guestMobile?: string | null
  } | null
}) {
  const booking = activeSlotBooking(slot.booking)
  if (!booking) return false
  if (!isClubDeskHoldBooking({
    source: booking.source,
    payment: booking.payment,
    packageDraftId: booking.packageDraftId,
    coachId: booking.coachId,
  })) return false
  return classifyUnblockCandidate({
    displayStatus: slot.displayStatus,
    bookingSource: booking.source,
    bookingStatus: booking.status,
  }) === 'UNBLOCKABLE'
}

function seriesIdentityKey(slot: {
  courtId: string
  startTime: string
  booking?: Parameters<typeof bookedGuestKey>[0]
}) {
  const guestKey = bookedGuestKey(slot.booking)
  if (guestKey) return `${slot.courtId}|${slot.startTime}|${guestKey}`
  return `${slot.courtId}|${slot.startTime}|__anonymous__`
}

/** Live club block series matching court + hour + guest identity (no DB series id). */
export async function loadBlockSeriesSlotRefs(
  clubId: string,
  anchorSlotId: string,
): Promise<{ anchorSlotId: string; anchorDate: string; slots: BlockSeriesSlotRef[] }> {
  const anchor = await prisma.slot.findFirst({
    where: { id: anchorSlotId, court: { clubId } },
    include: {
      booking: { include: { payment: { select: { id: true } } } },
    },
  })
  if (!anchor || !isUnblockableClubBlock(anchor)) {
    return { anchorSlotId: anchorSlotId, anchorDate: '', slots: [] }
  }

  const identity = seriesIdentityKey({
    courtId: anchor.courtId,
    startTime: anchor.startTime,
    booking: anchor.booking,
  })

  const candidates = await prisma.slot.findMany({
    where: {
      court: { clubId, id: anchor.courtId },
      startTime: anchor.startTime,
      displayStatus: 'BLOCKED',
      booking: {
        status: { not: 'CANCELLED' },
        source: 'CLUB',
        packageDraftId: null,
        coachId: null,
        payment: null,
      },
    },
    include: {
      booking: {
        select: {
          status: true,
          source: true,
          packageDraftId: true,
          coachId: true,
          guestName: true,
          guestFamily: true,
          guestMobile: true,
          payment: { select: { id: true } },
        },
      },
    },
    orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
  })

  const slots = candidates
    .filter((row) =>
      isUnblockableClubBlock(row)
      && seriesIdentityKey({
        courtId: row.courtId,
        startTime: row.startTime,
        booking: row.booking,
      }) === identity,
    )
    .map((row) => ({
      slotId: row.id,
      date: row.date || '',
      startTime: row.startTime,
      courtId: row.courtId,
    }))
    .filter((row) => row.date)

  return {
    anchorSlotId: anchor.id,
    anchorDate: anchor.date || '',
    slots,
  }
}

function futureUnblockableIds(
  series: BlockSeriesSlotRef[],
  anchorDate: string,
) {
  return series
    .filter((row) => {
      if (!row.date || row.date < anchorDate) return false
      if (isSlotStartInPast(row.date, row.startTime)) return false
      return true
    })
    .map((row) => row.slotId)
}

export async function applyBlockSeriesUnblock(opts: {
  clubId: string
  anchorSlotId: string
  scope: 'series' | 'future'
}) {
  const loaded = await loadBlockSeriesSlotRefs(opts.clubId, opts.anchorSlotId)
  if (!loaded.slots.length) {
    throw createError({ statusCode: 404, statusMessage: 'BLOCK_SERIES_NOT_FOUND' })
  }
  const ids = opts.scope === 'future'
    ? futureUnblockableIds(loaded.slots, loaded.anchorDate)
    : loaded.slots
        .filter((row) => !isSlotStartInPast(row.date, row.startTime))
        .map((row) => row.slotId)
  if (!ids.length) {
    throw createError({ statusCode: 409, statusMessage: 'NO_UNBLOCKABLE_SLOTS' })
  }
  return await applyUnblockSlotIds({ clubId: opts.clubId, slotIds: ids })
}