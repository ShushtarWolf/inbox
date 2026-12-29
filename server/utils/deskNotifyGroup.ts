import { createError } from 'h3'
import { normalizeIranPhone } from '#shared/phone.ts'
import { parsePaymentMetadata } from '#shared/cancelRefund.ts'
import { prisma } from './prisma'

/**
 * Desk multi-hour notify helpers only — never mutates payments or metadata.
 */
export async function deskNotifyGroupTotals(bookingIds: string[]) {
  const unique = [...new Set(bookingIds.map((id) => id?.trim()).filter(Boolean))] as string[]
  if (!unique.length) {
    return { payBookingId: '', smsBookingId: '', amount: 0, bookingIds: unique }
  }
  const payments = await prisma.payment.findMany({
    where: { bookingId: { in: unique } },
    select: { bookingId: true, amount: true },
  })
  const amount = payments.reduce((sum, row) => sum + (row.amount || 0), 0)
  const payBookingId = unique[0]!
  return { payBookingId, smsBookingId: payBookingId, amount, bookingIds: unique }
}

export function resolveDeskNotifyGroupIds(bodyIds: string[] | undefined, currentBookingId: string) {
  const ordered = [...new Set((bodyIds || []).map((id) => id?.trim()).filter(Boolean))] as string[]
  if (!ordered.includes(currentBookingId)) ordered.push(currentBookingId)
  return ordered
}

export function hasDeskGroupSeriesMeta(metadataJson: string | null | undefined) {
  if (!metadataJson) return false
  return (
    metadataJson.includes('groupSiblingBookingIds')
    || metadataJson.includes('groupPrimaryBookingId')
    || metadataJson.includes('coveredByBookingId')
    || metadataJson.includes('seasonBookingId')
  )
}

type BatchBookingRow = {
  id: string
  guestMobile: string | null
  userId: string | null
  source: string | null
  paymentStatus: string | null
  slot: {
    date: string
    courtId: string
    court: { clubId: string }
  }
  payment: {
    amount: number
    status: string | null
    metadataJson: string | null
  } | null
  user: { phone: string | null } | null
}

function guestMobileKey(booking: BatchBookingRow) {
  const raw = booking.user?.phone || booking.guestMobile
  if (!raw?.trim()) return ''
  return normalizeIranPhone(raw) || raw.trim()
}

/** Paid multi-hour confirmation SMS: ids must be same club desk batch (read-only). */
export async function assertDeskNotifyBatchAllowed(
  clubId: string,
  orderedBookingIds: string[],
  opts?: { guestMobile?: string | null },
) {
  const unique = [...new Set(orderedBookingIds.map((id) => id?.trim()).filter(Boolean))] as string[]
  if (!unique.length) {
    throw createError({ statusCode: 400, statusMessage: 'deskNotifyBookingIds required' })
  }
  if (unique.length !== orderedBookingIds.length) {
    throw createError({ statusCode: 400, statusMessage: 'Duplicate desk notify booking ids' })
  }

  const bookings = await prisma.booking.findMany({
    where: { id: { in: unique } },
    include: {
      slot: { include: { court: true } },
      payment: true,
      user: { select: { phone: true } },
    },
  }) as BatchBookingRow[]

  if (bookings.length !== unique.length) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid desk notify booking id' })
  }

  const byId = new Map(bookings.map((b) => [b.id, b]))
  const ordered = unique.map((id) => byId.get(id)!)

  const courtId = ordered[0]!.slot.courtId
  const date = ordered[0]!.slot.date
  const guestKey = guestMobileKey(ordered[0]!)
  const requestedGuest = opts?.guestMobile?.trim()
    ? (normalizeIranPhone(opts.guestMobile) || opts.guestMobile.trim())
    : ''
  if (requestedGuest && guestKey && requestedGuest !== guestKey) {
    throw createError({ statusCode: 400, statusMessage: 'Desk batch guest mobile mismatch' })
  }

  for (const b of ordered) {
    if (b.source !== 'CLUB') {
      throw createError({ statusCode: 400, statusMessage: 'Desk notify booking is not a club desk row' })
    }
    if (b.slot.court.clubId !== clubId) {
      throw createError({ statusCode: 403, statusMessage: 'Desk notify booking outside club' })
    }
    if (b.slot.courtId !== courtId || b.slot.date !== date) {
      throw createError({ statusCode: 400, statusMessage: 'Desk notify bookings must share court and date' })
    }
    const rowMeta = parsePaymentMetadata(b.payment?.metadataJson)
    if (typeof rowMeta.seasonBookingId === 'string' && rowMeta.seasonBookingId.trim()) {
      throw createError({ statusCode: 409, statusMessage: 'Desk notify booking is already in a season group' })
    }
    const rowGuest = guestMobileKey(b)
    if (guestKey && rowGuest && rowGuest !== guestKey) {
      throw createError({ statusCode: 400, statusMessage: 'Desk batch guest mobile mismatch' })
    }
  }

  return { ordered, primaryBookingId: unique[0]!, bookingIds: unique }
}

async function deskPaidNotifyTotals(
  clubId: string,
  bodyIds: string[] | undefined,
  currentBookingId: string,
  guestMobile?: string | null,
) {
  const groupIds = resolveDeskNotifyGroupIds(bodyIds, currentBookingId)
  if (groupIds.length > 1) {
    await assertDeskNotifyBatchAllowed(clubId, groupIds, { guestMobile })
  }
  return deskNotifyGroupTotals(groupIds)
}

export { deskPaidNotifyTotals }