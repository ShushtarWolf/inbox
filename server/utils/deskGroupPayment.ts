import { createError } from 'h3'
import type { Prisma } from '@prisma/client'
import { parseSeriesPaymentMeta } from '#shared/athleteSeason.ts'
import { parsePaymentMetadata } from '#shared/cancelRefund.ts'
import { normalizeIranPhone } from '#shared/phone.ts'
import { isPaidPaymentStatus } from '#shared/bookingPayment.ts'
import { prisma } from './prisma'

type Db = Prisma.TransactionClient | typeof prisma

function mergeMeta(
  raw: string | null | undefined,
  patch: Record<string, unknown>,
): string {
  const base = { ...parsePaymentMetadata(raw), ...patch }
  for (const key of Object.keys(base)) {
    if (base[key] === undefined) delete base[key]
  }
  return JSON.stringify(base)
}

function sessionPriceFromMeta(raw: string | null | undefined, fallback: number) {
  const meta = parseSeriesPaymentMeta(raw)
  if (typeof meta.sessionPrice === 'number' && Number.isFinite(meta.sessionPrice)) {
    return meta.sessionPrice
  }
  return fallback
}

/** First hour of a multi-hour desk reserve on the same court/day. */
export async function initDeskGroupPrimary(
  bookingId: string,
  sessionPrice: number,
  db: Db = prisma,
) {
  const payment = await db.payment.findUnique({ where: { bookingId } })
  if (!payment) return
  await db.payment.update({
    where: { bookingId },
    data: {
      metadataJson: mergeMeta(payment.metadataJson, {
        sessionPrice,
        groupPrimaryBookingId: bookingId,
        groupSiblingBookingIds: [],
      }),
    },
  })
}

export async function assertDeskGroupLinkAllowed(opts: {
  clubId: string
  primaryBookingId: string
  siblingSlot: { date: string; courtId: string }
  guestMobile?: string | null
  combineAmount: boolean
  paymentStatus: string
}) {
  const primaryId = opts.primaryBookingId.trim()
  if (!primaryId) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid desk group link' })
  }
  const primary = await prisma.booking.findFirst({
    where: { id: primaryId, slot: { court: { clubId: opts.clubId } } },
    include: { slot: true, payment: true },
  })
  if (!primary) {
    throw createError({ statusCode: 400, statusMessage: 'Desk group primary not found' })
  }
  if (primary.slot.courtId !== opts.siblingSlot.courtId || primary.slot.date !== opts.siblingSlot.date) {
    throw createError({ statusCode: 400, statusMessage: 'Desk group hours must share court and day' })
  }
  const guest = opts.guestMobile?.trim()
  const primaryGuest = primary.guestMobile?.trim()
  if (guest && primaryGuest) {
    const a = normalizeIranPhone(guest) || guest
    const b = normalizeIranPhone(primaryGuest) || primaryGuest
    if (a !== b) {
      throw createError({ statusCode: 400, statusMessage: 'Desk group guest mobile mismatch' })
    }
  }
  const primaryMeta = parseSeriesPaymentMeta(primary.payment?.metadataJson)
  if (primaryMeta.coveredByBookingId?.trim()) {
    throw createError({ statusCode: 400, statusMessage: 'Desk group primary cannot be a covered sibling' })
  }
  if (opts.combineAmount) {
    const st = primary.payment?.status || primary.paymentStatus
    if (isPaidPaymentStatus(st) || st === 'PENDING_ONLINE') {
      throw createError({ statusCode: 409, statusMessage: 'Unpaid desk group primary is not open for linking' })
    }
    if (opts.paymentStatus === 'PAID') {
      throw createError({ statusCode: 400, statusMessage: 'Cannot combine amounts on a paid desk group hour' })
    }
  }
}

/**
 * Link an additional desk hour to the primary.
 * Unpaid: primary holds combined charge (platform multi-slot pattern); siblings amount 0 + coveredBy.
 * PAID cash: per-hour amounts preserved; metadata-only link for SMS grouping (no coveredBy).
 */
export async function linkDeskGroupSibling(opts: {
  primaryBookingId: string
  siblingBookingId: string
  sessionPrice: number
  combineAmount: boolean
  db?: Db
}) {
  const db = opts.db || prisma
  const primaryId = opts.primaryBookingId.trim()
  const siblingId = opts.siblingBookingId.trim()
  if (!primaryId || !siblingId || primaryId === siblingId) return

  const [primaryPay, siblingPay] = await Promise.all([
    db.payment.findUnique({ where: { bookingId: primaryId } }),
    db.payment.findUnique({ where: { bookingId: siblingId } }),
  ])
  if (!primaryPay || !siblingPay) {
    throw createError({ statusCode: 409, statusMessage: 'Desk group payment rows missing' })
  }

  const primaryMeta = parseSeriesPaymentMeta(primaryPay.metadataJson)
  const siblings = [...new Set([
    ...(primaryMeta.groupSiblingBookingIds || []),
    siblingId,
  ])]

  const siblingData = opts.combineAmount
    ? {
        amount: 0,
        metadataJson: mergeMeta(siblingPay.metadataJson, {
          sessionPrice: opts.sessionPrice,
          coveredByBookingId: primaryId,
        }),
      }
    : {
        metadataJson: mergeMeta(siblingPay.metadataJson, {
          sessionPrice: opts.sessionPrice,
          groupPrimaryBookingId: primaryId,
        }),
      }

  const primaryData = opts.combineAmount
    ? {
        amount: primaryPay.amount + opts.sessionPrice,
        metadataJson: mergeMeta(primaryPay.metadataJson, {
          groupPrimaryBookingId: primaryId,
          groupSiblingBookingIds: siblings,
        }),
      }
    : {
        metadataJson: mergeMeta(primaryPay.metadataJson, {
          groupPrimaryBookingId: primaryId,
          groupSiblingBookingIds: siblings,
        }),
      }

  await db.$transaction([
    db.payment.update({
      where: { bookingId: siblingId },
      data: siblingData,
    }),
    db.payment.update({
      where: { bookingId: primaryId },
      data: primaryData,
    }),
  ])
}

async function loadDeskGroupPayments(primaryBookingId: string, db: Db) {
  const primaryPay = await db.payment.findUnique({ where: { bookingId: primaryBookingId } })
  if (!primaryPay) return null
  const meta = parseSeriesPaymentMeta(primaryPay.metadataJson)
  const ids = [...new Set([primaryBookingId, ...(meta.groupSiblingBookingIds || [])])]
  const payments = await db.payment.findMany({ where: { bookingId: { in: ids } } })
  return { primaryPay, payments, meta }
}

/** Sum unpaid desk group charge from sessionPrice metadata (primary row amount is authoritative when combining). */
export async function recomputeUnpaidDeskPrimaryAmount(primaryBookingId: string, db: Db = prisma) {
  const loaded = await loadDeskGroupPayments(primaryBookingId, db)
  if (!loaded) return 0
  let total = 0
  for (const row of loaded.payments) {
    const rowMeta = parseSeriesPaymentMeta(row.metadataJson)
    if (rowMeta.coveredByBookingId?.trim() === primaryBookingId) {
      total += sessionPriceFromMeta(row.metadataJson, row.amount)
    } else if (row.bookingId === primaryBookingId) {
      total += sessionPriceFromMeta(row.metadataJson, row.amount)
    }
  }
  return total
}

/**
 * When a covered sibling hour is edited or marked paid/unpaid, keep primary combined total in sync.
 */
export async function applyDeskGroupExistingPaymentWrite(opts: {
  bookingId: string
  clubId: string
  sessionAmount: number
  paymentStatus: string
  previousPayment: {
    amount: number
    status: string
    metadataJson: string | null
  } | null
  becomingPaid: boolean
  becomingUnpaid: boolean
  discountMeta: Record<string, unknown> | null
  db: Prisma.TransactionClient
}): Promise<{ amount: number; metadataJson?: string }> {
  const prevMeta = parseSeriesPaymentMeta(opts.previousPayment?.metadataJson)
  const coveredBy = prevMeta.coveredByBookingId?.trim()
  const prevSession = sessionPriceFromMeta(opts.previousPayment?.metadataJson, opts.previousPayment?.amount || 0)
  const isPrimary = !coveredBy && (prevMeta.groupSiblingBookingIds?.length || 0) > 0

  const baseMeta = {
    ...parsePaymentMetadata(opts.previousPayment?.metadataJson),
    ...(opts.discountMeta || {}),
    sessionPrice: opts.sessionAmount,
  }

  if (coveredBy && opts.paymentStatus !== 'PAID') {
    const primaryPay = await opts.db.payment.findUnique({ where: { bookingId: coveredBy } })
    if (primaryPay && !isPaidPaymentStatus(primaryPay.status)) {
      const delta = opts.sessionAmount - prevSession
      if (delta !== 0) {
        await opts.db.payment.update({
          where: { bookingId: coveredBy },
          data: { amount: Math.max(0, primaryPay.amount + delta) },
        })
      }
    }
    return {
      amount: 0,
      metadataJson: mergeMeta(opts.previousPayment?.metadataJson, {
        ...baseMeta,
        coveredByBookingId: coveredBy,
      }),
    }
  }

  if (coveredBy && opts.becomingPaid) {
    const primaryPay = await opts.db.payment.findUnique({ where: { bookingId: coveredBy } })
    if (primaryPay) {
      const primaryMetaNow = parseSeriesPaymentMeta(primaryPay.metadataJson)
      const sibs = (primaryMetaNow.groupSiblingBookingIds || []).filter((id) => id !== opts.bookingId)
      const nextPrimaryAmount = Math.max(0, primaryPay.amount - prevSession)
      await opts.db.payment.update({
        where: { bookingId: coveredBy },
        data: {
          amount: nextPrimaryAmount,
          metadataJson: mergeMeta(primaryPay.metadataJson, {
            groupSiblingBookingIds: sibs,
          }),
        },
      })
    }
    return {
      amount: opts.sessionAmount,
      metadataJson: mergeMeta(opts.previousPayment?.metadataJson, {
        ...baseMeta,
        coveredByBookingId: undefined,
        groupPrimaryBookingId: coveredBy,
      }),
    }
  }

  if (isPrimary && opts.paymentStatus !== 'PAID') {
    const primaryAmount = await recomputeUnpaidDeskPrimaryAmount(opts.bookingId, opts.db)
    return {
      amount: primaryAmount > 0 ? primaryAmount : opts.sessionAmount,
      metadataJson: mergeMeta(opts.previousPayment?.metadataJson, baseMeta),
    }
  }

  return {
    amount: opts.sessionAmount,
    metadataJson: opts.discountMeta
      ? mergeMeta(opts.previousPayment?.metadataJson, baseMeta)
      : undefined,
  }
}

/** Guest SMS amount for a desk group (sums each booking payment row). */
export async function sumDeskGroupPaymentAmount(primaryBookingId: string) {
  const primaryPay = await prisma.payment.findUnique({ where: { bookingId: primaryBookingId } })
  if (!primaryPay) return 0
  const meta = parseSeriesPaymentMeta(primaryPay.metadataJson)
  const siblingIds = meta.groupSiblingBookingIds || []
  if (!siblingIds.length) return primaryPay.amount || 0
  const ids = [...new Set([primaryBookingId, ...siblingIds])]
  const payments = await prisma.payment.findMany({ where: { bookingId: { in: ids } } })
  return payments.reduce((sum, row) => sum + (row.amount || 0), 0)
}

/** Booking id + combined payment amount for guest SMS / pay pin on a desk group. */
export async function deskGroupNotifyAnchor(primaryBookingId: string) {
  const amount = await sumDeskGroupPaymentAmount(primaryBookingId)
  return { bookingId: primaryBookingId, amount }
}

export function isDeskGroupFirstHour(
  deskGroupSize: number | undefined,
  deskGroupPrimaryBookingId: string | undefined,
) {
  return typeof deskGroupSize === 'number' && deskGroupSize > 1 && !deskGroupPrimaryBookingId?.trim()
}

export function isDeskGroupSiblingHour(deskGroupPrimaryBookingId: string | undefined) {
  return Boolean(deskGroupPrimaryBookingId?.trim())
}