import { resolveCourtOnlyDeskCharge } from '#shared/courtOnlyDiscount.ts'
import {
  assertDiscountUsable,
  discountPaymentMetadata,
  findDiscountCodeByInput,
  redeemDiscountCode,
  resolveDiscountForBooking,
} from './discountCodes'
import type { Prisma } from '@prisma/client'

export type SeasonSeriesCharge = {
  subtotalBeforeDiscount: number
  chargedTotal: number
  discountAmount: number
  paymentMetadata: Record<string, unknown> | null
  redeemDiscountId: string | null
}

export async function resolveSeasonSeriesCharge(opts: {
  clubId: string
  /** Court rental total for the series (discount base). */
  courtSubtotal: number
  /** Equipment / add-ons billed with the series — never discounted. */
  nonCourtSubtotal?: number
  athleteMode: boolean
  discountCode?: string | null
  deskDiscountPercent?: number | null
  complimentary?: boolean
  userId?: string | null
}): Promise<SeasonSeriesCharge> {
  const courtSubtotal = Math.max(0, Math.round(Number(opts.courtSubtotal) || 0))
  const nonCourtSubtotal = Math.max(0, Math.round(Number(opts.nonCourtSubtotal) || 0))
  const subtotalBeforeDiscount = courtSubtotal + nonCourtSubtotal
  const empty: SeasonSeriesCharge = {
    subtotalBeforeDiscount,
    chargedTotal: subtotalBeforeDiscount,
    discountAmount: 0,
    paymentMetadata: null,
    redeemDiscountId: null,
  }

  if (opts.athleteMode) {
    const discount = await resolveDiscountForBooking({
      code: opts.discountCode,
      clubId: opts.clubId,
      courtSubtotal,
      nonCourtSubtotal,
      userId: opts.userId,
    })
    if (!discount) return empty
    return {
      subtotalBeforeDiscount,
      chargedTotal: discount.total,
      discountAmount: discount.discountAmount,
      paymentMetadata: discountPaymentMetadata(discount),
      redeemDiscountId: discount.kind === 'code' ? discount.id : null,
    }
  }

  if (opts.complimentary) {
    const charge = resolveCourtOnlyDeskCharge({
      courtSubtotal,
      nonCourtSubtotal,
      complimentary: true,
    })
    return {
      subtotalBeforeDiscount,
      chargedTotal: charge.amount,
      discountAmount: charge.discountAmount,
      paymentMetadata: { complimentary: true, discountAmount: charge.discountAmount },
      redeemDiscountId: null,
    }
  }

  if (opts.discountCode) {
    const discountRow = await findDiscountCodeByInput(opts.discountCode)
    if (!discountRow) {
      throw createError({ statusCode: 400, statusMessage: 'Invalid discount code' })
    }
    assertDiscountUsable(discountRow, opts.clubId)
    const charge = resolveCourtOnlyDeskCharge({
      courtSubtotal,
      nonCourtSubtotal,
      percent: discountRow.percent,
    })
    return {
      subtotalBeforeDiscount,
      chargedTotal: charge.amount,
      discountAmount: charge.discountAmount,
      paymentMetadata: {
        discountCode: discountRow.code,
        discountPercent: discountRow.percent,
        discountAmount: charge.discountAmount,
        subtotalBeforeDiscount,
      },
      redeemDiscountId: null,
    }
  }

  const charge = resolveCourtOnlyDeskCharge({
    courtSubtotal,
    nonCourtSubtotal,
    percent: Number(opts.deskDiscountPercent) || 0,
  })
  if (charge.discountAmount <= 0) return empty
  return {
    subtotalBeforeDiscount,
    chargedTotal: charge.amount,
    discountAmount: charge.discountAmount,
    paymentMetadata: {
      deskDiscountPercent: charge.percent,
      discountAmount: charge.discountAmount,
      subtotalBeforeDiscount,
    },
    redeemDiscountId: null,
  }
}

/** Per-session amount when owner pays each line vs one primary checkout. */
export function seasonSessionPaymentAmount(opts: {
  groupedOnPrimary: boolean
  isPrimary: boolean
  /** Full session list price (court + equipment on primary). */
  sessionPrice: number
  courtSessionPrice: number
  nonCourtSessionPrice: number
  chargedSeriesTotal: number
  remainingDiscount: number
}): { amount: number; remainingDiscount: number } {
  if (opts.groupedOnPrimary) {
    return {
      amount: opts.isPrimary ? opts.chargedSeriesTotal : 0,
      remainingDiscount: opts.remainingDiscount,
    }
  }
  const courtPart = Math.max(0, Math.round(Number(opts.courtSessionPrice) || 0))
  const nonCourtPart = Math.max(0, Math.round(Number(opts.nonCourtSessionPrice) || 0))
  const cut = Math.min(courtPart, opts.remainingDiscount)
  const remainingDiscount = opts.remainingDiscount - cut
  return { amount: (courtPart - cut) + nonCourtPart, remainingDiscount }
}

export async function redeemSeasonAthleteDiscount(
  tx: Prisma.TransactionClient,
  discountId: string | null,
) {
  if (!discountId) return
  await redeemDiscountCode(tx, discountId)
}
