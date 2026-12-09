import { describe, expect, it } from 'vitest'
import {
  allocateCourtOnlyDiscountAcrossLines,
  applyPercentDiscountCourtOnly,
  resolveCourtOnlyDeskCharge,
  splitCourtAndNonCourtSubtotals,
} from './courtOnlyDiscount'

describe('applyPercentDiscountCourtOnly', () => {
  it('discounts court only when equipment is present', () => {
    expect(applyPercentDiscountCourtOnly(
      { courtSubtotal: 400_000, nonCourtSubtotal: 80_000 },
      20,
    )).toEqual({
      discountAmount: 80_000,
      total: 400_000,
      subtotalBeforeDiscount: 480_000,
    })
  })

  it('never discounts coach fees', () => {
    expect(applyPercentDiscountCourtOnly(
      { courtSubtotal: 500_000, nonCourtSubtotal: 200_000 },
      50,
    )).toEqual({
      discountAmount: 250_000,
      total: 450_000,
      subtotalBeforeDiscount: 700_000,
    })
  })
})

describe('resolveCourtOnlyDeskCharge', () => {
  it('complimentary still zeros the entire basket', () => {
    expect(resolveCourtOnlyDeskCharge({
      courtSubtotal: 400_000,
      nonCourtSubtotal: 50_000,
      complimentary: true,
    })).toMatchObject({ amount: 0, discountAmount: 450_000, percent: 100, complimentary: true })
  })
})

describe('splitCourtAndNonCourtSubtotals', () => {
  it('sums equipment and coach into non-court', () => {
    expect(splitCourtAndNonCourtSubtotals({
      courtPrice: 100,
      equipmentTotal: 30,
      coachPrice: 20,
    })).toEqual({ courtSubtotal: 100, nonCourtSubtotal: 50 })
  })
})

describe('allocateCourtOnlyDiscountAcrossLines', () => {
  it('consumes discount from earlier sessions first', () => {
    const paid = allocateCourtOnlyDiscountAcrossLines([100_000, 100_000, 100_000], 150_000)
    expect(paid).toEqual([0, 50_000, 100_000])
  })
})