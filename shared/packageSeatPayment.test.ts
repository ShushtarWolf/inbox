import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  packageListSeatPrice,
  resolveOwnerPackageSeatPayment,
  resolveOwnerPackageSeatPrice,
  resolvePackageSeatKind,
} from './packageSeatPayment.ts'

describe('packageListSeatPrice', () => {
  it('applies package-wide discount', () => {
    expect(packageListSeatPrice({ price: 800_000, discount: 100_000 })).toBe(700_000)
  })

  it('floors at zero', () => {
    expect(packageListSeatPrice({ price: 100, discount: 500 })).toBe(0)
  })
})

describe('resolveOwnerPackageSeatPrice', () => {
  const pkg = { price: 800_000, discount: 0 }

  it('defaults to list price', () => {
    expect(resolveOwnerPackageSeatPrice(pkg, {})).toBe(800_000)
  })

  it('allows per-seat override (discounted athlete)', () => {
    expect(resolveOwnerPackageSeatPrice(pkg, { price: 500_000 })).toBe(500_000)
  })

  it('rejects negative', () => {
    expect(() => resolveOwnerPackageSeatPrice(pkg, { price: -1 })).toThrow('INVALID_SEAT_PRICE')
  })

  it('treats blank/NaN as list price (not free)', () => {
    expect(resolveOwnerPackageSeatPrice(pkg, { price: '' as unknown as number })).toBe(800_000)
    expect(resolveOwnerPackageSeatPrice(pkg, { price: Number.NaN })).toBe(800_000)
  })

  it('allows explicit zero complimentary seat', () => {
    expect(resolveOwnerPackageSeatPrice(pkg, { price: 0 })).toBe(0)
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
