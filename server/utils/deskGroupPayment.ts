import { parseSeriesPaymentMeta } from '#shared/athleteSeason.ts'
import { parsePaymentMetadata } from '#shared/cancelRefund.ts'
import { prisma } from './prisma'

function mergeMeta(
  raw: string | null | undefined,
  patch: Record<string, unknown>,
): string {
  return JSON.stringify({ ...parsePaymentMetadata(raw), ...patch })
}

/** First hour of a multi-hour desk reserve on the same court/day. */
export async function initDeskGroupPrimary(bookingId: string, sessionPrice: number) {
  const payment = await prisma.payment.findUnique({ where: { bookingId } })
  if (!payment) return
  await prisma.payment.update({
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

/**
 * Link an additional desk hour to the primary: sibling amount 0, primary holds combined total.
 * Money: only increments primary Payment.amount (never wallet).
 */
export async function linkDeskGroupSibling(opts: {
  primaryBookingId: string
  siblingBookingId: string
  sessionPrice: number
  /** Unpaid desk groups: one pay link on the primary (sibling amount 0). PAID cash keeps per-hour amounts. */
  combineAmount: boolean
}) {
  const primaryId = opts.primaryBookingId.trim()
  const siblingId = opts.siblingBookingId.trim()
  if (!primaryId || !siblingId || primaryId === siblingId) return

  const [primaryPay, siblingPay] = await Promise.all([
    prisma.payment.findUnique({ where: { bookingId: primaryId } }),
    prisma.payment.findUnique({ where: { bookingId: siblingId } }),
  ])
  if (!primaryPay || !siblingPay) return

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
          coveredByBookingId: primaryId,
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

  await prisma.$transaction([
    prisma.payment.update({
      where: { bookingId: siblingId },
      data: siblingData,
    }),
    prisma.payment.update({
      where: { bookingId: primaryId },
      data: primaryData,
    }),
  ])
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