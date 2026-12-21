import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  packageClassOperatingCost,
  packageClassProfit,
  packageCourtPortionPerSession,
  packageListSeatPrice,
  packageListSeatPricePerSession,
  packageListSeatPriceWithMembershipDiscount,
  resolveOwnerPackageSeatPayment,
  resolveOwnerPackageSeatPrice,
  resolvePackageSeatKind,
} from './packageSeatPayment.ts'

describe('packageListSeatPrice (legacy)', () => {
  it('applies package-wide discount on full class price', () => {
    expect(packageListSeatPrice({ price: 800_000, discount: 100_000 })).toBe(700_000)
  })

  it('floors at zero', () => {
    expect(packageListSeatPrice({ price: 100, discount: 500 })).toBe(0)
  })
})

describe('per-session court + coach fees', () => {
  const pkg = {
    courtFee: 400_000,
    coachFee: 150_000,
    discount: 50_000,
    price: 0,
  }

  it('discount applies only to court portion per session', () => {
    expect(packageCourtPortionPerSession(pkg)).toBe(350_000)
    expect(packageListSeatPricePerSession(pkg)).toBe(500_000)
  })

  it('multiplies by session count for list seat price', () => {
    expect(packageListSeatPrice(pkg, 8)).toBe(4_000_000)
  })

  it('student-card percent applies to court share only', () => {
    expect(packageListSeatPriceWithMembershipDiscount(pkg, 1, 50)).toBe(325_000)
    expect(packageListSeatPriceWithMembershipDiscount(pkg, 8, 50)).toBe(2_600_000)
  })

  it('class profit subtracts full court + coach costs (club funds discount)', () => {
    const revenue = 4_000_000
    expect(packageClassOperatingCost(pkg, 8)).toBe(4_400_000)
    expect(packageClassProfit(revenue, pkg, 8)).toBe(-400_000)
  })
})

describe('fixed club profit on the seat price', () => {
  const pkg = {
    courtFee: 200_000,
    discount: 50_000,
    clubProfit: 250_000,
    coachFee: 100_000,
    price: 0,
  }

  it('adds court after discount, club profit, and coach wage', () => {
    expect(packageListSeatPricePerSession(pkg)).toBe(500_000)
    expect(packageListSeatPrice(pkg, 2)).toBe(1_000_000)
  })

  it('keeps club profit when a student percent reduces only the court share', () => {
    expect(packageListSeatPriceWithMembershipDiscount(pkg, 1, 50)).toBe(425_000)
  })

  it('treats a missing club profit as zero so older packages keep the same price', () => {
    expect(packageListSeatPricePerSession({
      courtFee: 200_000,
      coachFee: 50_000,
      discount: 0,
      price: 0,
    })).toBe(250_000)
  })
})

describe('resolveOwnerPackageSeatPrice', () => {
  const pkg = { courtFee: 200_000, coachFee: 50_000, discount: 0, price: 0 }

  it('defaults to list price with session count', () => {
    expect(resolveOwnerPackageSeatPrice(pkg, {}, 5)).toBe(1_250_000)
  })

  it('allows per-seat override (discounted athlete)', () => {
    expect(resolveOwnerPackageSeatPrice(pkg, { price: 500_000 }, 5)).toBe(500_000)
  })

  it('rejects negative', () => {
    expect(() => resolveOwnerPackageSeatPrice(pkg, { price: -1 }, 1)).toThrow('INVALID_SEAT_PRICE')
  })

  it('treats blank/NaN as list price (not free)', () => {
    expect(resolveOwnerPackageSeatPrice(pkg, { price: '' as unknown as number }, 2)).toBe(500_000)
    expect(resolveOwnerPackageSeatPrice(pkg, { price: Number.NaN }, 2)).toBe(500_000)
  })

  it('allows explicit zero complimentary seat', () => {
    expect(resolveOwnerPackageSeatPrice(pkg, { price: 0 }, 2)).toBe(0)
  })
})

describe('resolveOwnerPackageSeatPayment', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('cash paid now', () => {
    const seat = resolveOwnerPackageSeatPayment(500_000, {
      paymentMethod: 'CASH',
      paymentStatus: 'PAID',
    })
    expect(seat).toMatchObject({
      paymentMethod: 'CASH',
      paymentStatus: 'PAID',
      bookingStatus: 'CONFIRMED',
      payment: { amount: 500_000, method: 'CASH', status: 'PAID' },
    })
  })

  it('cash unpaid at desk', () => {
    const seat = resolveOwnerPackageSeatPayment(800_000, { paymentMethod: 'CASH' })
    expect(seat).toMatchObject({
      paymentMethod: 'CASH',
      paymentStatus: 'PAY_AT_CLUB',
      bookingStatus: 'PENDING',
    })
  })

  it('pay link when online payments on', () => {
    vi.stubEnv('PAYMENTS_MODE', 'test')
    const seat = resolveOwnerPackageSeatPayment(800_000, { paymentMethod: 'IPG' })
    expect(seat).toMatchObject({
      paymentMethod: 'IPG',
      paymentStatus: 'PENDING_ONLINE',
      bookingStatus: 'PENDING',
      payment: { status: 'PENDING_ONLINE', method: 'NOT_PAID' },
    })
  })

  it('pay link falls back to cash unpaid when gateway off', () => {
    vi.stubEnv('PAYMENTS_MODE', 'pay_at_club')
    const seat = resolveOwnerPackageSeatPayment(800_000, { paymentMethod: 'IPG' })
    expect(seat.paymentMethod).toBe('CASH')
    expect(seat.paymentStatus).toBe('PAY_AT_CLUB')
  })
})

describe('resolvePackageSeatKind', () => {
  it('defaults to OPEN (آزاد)', () => {
    expect(resolvePackageSeatKind(undefined)).toBe('OPEN')
    expect(resolvePackageSeatKind('')).toBe('OPEN')
    expect(resolvePackageSeatKind('open')).toBe('OPEN')
  })

  it('accepts STUDENT (دانشجو)', () => {
    expect(resolvePackageSeatKind('STUDENT')).toBe('STUDENT')
    expect(resolvePackageSeatKind('student')).toBe('STUDENT')
  })
})