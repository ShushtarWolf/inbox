import { applyDiscountPercent, clampDiscountPercent } from './discountCode.ts'

export type CourtOnlyChargeParts = {
  courtSubtotal: number
  nonCourtSubtotal: number
}

export function splitCourtAndNonCourtSubtotals(opts: {
  courtPrice: number
  equipmentTotal?: number
  coachPrice?: number
}): CourtOnlyChargeParts {
  const courtSubtotal = Math.max(0, Math.round(Number(opts.courtPrice) || 0))
  const equipment = Math.max(0, Math.round(Number(opts.equipmentTotal) || 0))
  const coach = Math.max(0, Math.round(Number(opts.coachPrice) || 0))
  return { courtSubtotal, nonCourtSubtotal: equipment + coach }
}

export function fullSubtotalFromParts(parts: CourtOnlyChargeParts): number {
  return parts.courtSubtotal + parts.nonCourtSubtotal
}

/** Percent off court rental only; equipment / coach / add-ons stay at list price. */
export function applyPercentDiscountCourtOnly(
  parts: CourtOnlyChargeParts,
  percent: number,
): { discountAmount: number; total: number; subtotalBeforeDiscount: number } {
  const subtotalBeforeDiscount = fullSubtotalFromParts(parts)
  const court = applyDiscountPercent(parts.courtSubtotal, percent)
  return {
    discountAmount: court.discountAmount,
    total: court.total + parts.nonCourtSubtotal,
    subtotalBeforeDiscount,
  }
}

/**
 * Desk / owner confirm: complimentary waives the full basket; percent discounts
 * apply to court price only.
 */
export function resolveCourtOnlyDeskCharge(opts: {
  courtSubtotal: number
  nonCourtSubtotal?: number
  percent?: number
  complimentary?: boolean
}): {
  amount: number
  discountAmount: number
  percent: number
  complimentary: boolean
} {
  const parts: CourtOnlyChargeParts = {
    courtSubtotal: Math.max(0, Math.round(Number(opts.courtSubtotal) || 0)),
    nonCourtSubtotal: Math.max(0, Math.round(Number(opts.nonCourtSubtotal) || 0)),
  }
  const full = fullSubtotalFromParts(parts)
  if (opts.complimentary) {
    return { amount: 0, discountAmount: full, percent: 100, complimentary: true }
  }
  const percent = clampDiscountPercent(Number(opts.percent) || 0)
  const applied = applyPercentDiscountCourtOnly(parts, percent)
  return {
    amount: applied.total,
    discountAmount: applied.discountAmount,
    percent,
    complimentary: false,
  }
}

/** Spread a court-only discount across per-session court lines (primary first). */
export function allocateCourtOnlyDiscountAcrossLines(
  courtLineAmounts: number[],
  totalDiscount: number,
): number[] {
  let remaining = Math.max(0, Math.round(totalDiscount) || 0)
  return courtLineAmounts.map((courtAmount) => {
    const safe = Math.max(0, Math.round(courtAmount) || 0)
    const cut = Math.min(safe, remaining)
    remaining -= cut
    return safe - cut
  })
}