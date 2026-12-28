import { createError } from 'h3'
import { normalizeIranPhone } from '#shared/phone.ts'
import { isPaidPaymentStatus } from '#shared/bookingPayment.ts'
import { parsePaymentMetadata } from '#shared/cancelRefund.ts'
import { prisma } from './prisma'
import type { Prisma } from '@prisma/client'

/**
 * Desk multi-hour notify/pay-link helpers — no silent cross-club access.
 * Unpaid online batches link payments like platform multi-slot (primary holds total).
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

/** Owner desk unpaid pay-link batch (not season / platform season). */
export function deskPayLinkBatchMetaActive(metadataJson: string | null | undefined): boolean {
  const meta = parsePaymentMetadata(metadataJson)
  if (typeof meta.seasonBookingId === 'string' && meta.seasonBookingId.trim()) return false
  if (typeof meta.coveredByBookingId === 'string' && meta.coveredByBookingId.trim()) return true
  const siblings = meta.groupSiblingBookingIds
  return Array.isArray(siblings) && siblings.length > 0
}

export function clearDeskPayLinkBatchMeta(meta: Record<string, unknown>) {
  const out = { ...meta }
  delete out.groupPrimaryBookingId
  delete out.groupSiblingBookingIds
  delete out.coveredByBookingId
  return out
}

type PayDb = Pick<Prisma.TransactionClient, 'payment' | 'booking'>

export async function resolveDeskPayLinkBatchIds(
  db: PayDb,
  bookingId: string,
): Promise<string[]> {
  const payment = await db.payment.findUnique({
    where: { bookingId },
    select: { bookingId: true, metadataJson: true },
  })
  if (!payment) return [bookingId]
  const meta = parsePaymentMetadata(payment.metadataJson)
  if (typeof meta.seasonBookingId === 'string' && meta.seasonBookingId.trim()) {
    return [bookingId]
  }
  const coveredBy = typeof meta.coveredByBookingId === 'string' ? meta.coveredByBookingId.trim() : ''
  if (coveredBy) {
    const primaryPayment = await db.payment.findUnique({
      where: { bookingId: coveredBy },
      select: { metadataJson: true },
    })
    const primaryMeta = parsePaymentMetadata(primaryPayment?.metadataJson)
    const siblings = Array.isArray(primaryMeta.groupSiblingBookingIds)
      ? primaryMeta.groupSiblingBookingIds.filter((id): id is string => typeof id === 'string')
      : []
    return [coveredBy, ...siblings]
  }
  const siblings = Array.isArray(meta.groupSiblingBookingIds)
    ? meta.groupSiblingBookingIds.filter((id): id is string => typeof id === 'string')
    : []
  if (siblings.length) return [bookingId, ...siblings]
  return [bookingId]
}

/**
 * Restore per-hour payment amounts and remove pay-link batch metadata; payment status unchanged.
 */
export async function unsplitDeskPayLinkBatchPayments(
  db: PayDb,
  orderedBookingIds: string[],
) {
  if (orderedBookingIds.length <= 1) return

  const payments = await db.payment.findMany({
    where: { bookingId: { in: orderedBookingIds } },
    select: { id: true, bookingId: true, amount: true, status: true, metadataJson: true },
  })
  if (!payments.some((p) => deskPayLinkBatchMetaActive(p.metadataJson))) return

  for (const row of payments) {
    const meta = parsePaymentMetadata(row.metadataJson)
    const sessionPrice = typeof meta.sessionPrice === 'number' && meta.sessionPrice >= 0
      ? Math.round(meta.sessionPrice)
      : Math.max(0, row.amount || 0)
    const cleanMeta = clearDeskPayLinkBatchMeta(meta)
    await db.payment.update({
      where: { id: row.id },
      data: {
        amount: sessionPrice,
        metadataJson: JSON.stringify(cleanMeta),
      },
    })
  }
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

/**
 * Verify every booking id is an owner-desk row in this club and the same calendar batch.
 */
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

  const linked = ordered.filter((b) => deskPayLinkBatchMetaActive(b.payment?.metadataJson))
  const plain = ordered.filter((b) => !deskPayLinkBatchMetaActive(b.payment?.metadataJson))
  if (linked.length && plain.length) {
    throw createError({ statusCode: 400, statusMessage: 'Desk notify batch mix of linked and unlinked hours' })
  }
  if (linked.length) {
    const canonical = await resolveDeskPayLinkBatchIds(prisma, unique[0]!)
    const canonSet = new Set(canonical)
    if (canonical.length !== unique.length || unique.some((id) => !canonSet.has(id))) {
      throw createError({ statusCode: 400, statusMessage: 'Desk notify ids do not match pay-link batch' })
    }
  }

  return { ordered, primaryBookingId: unique[0]!, bookingIds: unique }
}

/**
 * Online unpaid multi-hour desk: primary payment holds combined total; siblings covered (platform pattern).
 */
export async function linkDeskUnpaidOnlinePayBatch(
  db: Prisma.TransactionClient,
  orderedBookingIds: string[],
) {
  if (orderedBookingIds.length <= 1) return

  const primaryId = orderedBookingIds[0]!
  const siblingIds = orderedBookingIds.slice(1)

  const payments = await db.payment.findMany({
    where: { bookingId: { in: orderedBookingIds } },
    select: { bookingId: true, amount: true, status: true, metadataJson: true },
  })
  const byBooking = new Map(payments.map((p) => [p.bookingId, p]))
  for (const id of orderedBookingIds) {
    const row = byBooking.get(id)
    if (!row) throw createError({ statusCode: 409, statusMessage: 'Desk batch payment missing' })
    if (isPaidPaymentStatus(row.status)) {
      throw createError({ statusCode: 409, statusMessage: 'Desk batch hour already paid' })
    }
    if (deskPayLinkBatchMetaActive(row.metadataJson)) {
      throw createError({ statusCode: 409, statusMessage: 'Desk batch payment already linked' })
    }
    const rowMeta = parsePaymentMetadata(row.metadataJson)
    if (typeof rowMeta.seasonBookingId === 'string' && rowMeta.seasonBookingId.trim()) {
      throw createError({ statusCode: 409, statusMessage: 'Desk batch payment is a season row' })
    }
  }

  const sessionPrices = orderedBookingIds.map((id) => Math.max(0, byBooking.get(id)!.amount || 0))
  const total = sessionPrices.reduce((sum, n) => sum + n, 0)

  const primaryPayment = byBooking.get(primaryId)!
  const primaryMeta = parsePaymentMetadata(primaryPayment.metadataJson)
  await db.payment.update({
    where: { bookingId: primaryId },
    data: {
      amount: total,
      metadataJson: JSON.stringify({
        ...primaryMeta,
        sessionPrice: sessionPrices[0],
        groupPrimaryBookingId: primaryId,
        groupSiblingBookingIds: siblingIds,
      }),
    },
  })

  for (let i = 1; i < orderedBookingIds.length; i++) {
    const siblingId = orderedBookingIds[i]!
    const siblingPayment = byBooking.get(siblingId)!
    const siblingMeta = parsePaymentMetadata(siblingPayment.metadataJson)
    await db.payment.update({
      where: { bookingId: siblingId },
      data: {
        amount: 0,
        metadataJson: JSON.stringify({
          ...siblingMeta,
          sessionPrice: sessionPrices[i],
          coveredByBookingId: primaryId,
        }),
      },
    })
  }
}