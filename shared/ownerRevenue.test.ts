import { describe, expect, it } from 'vitest'
import {
  computePaymentMethodBreakdown,
  countsTowardCollectedRevenue,
  isChargedPaidCheckout,
  paymentRail,
  summarizeCollectedRevenue,
} from './ownerRevenue.ts'

describe('ownerRevenue', () => {
  it('treats athlete wallet (method PAID) as online, not desk cash', () => {
    expect(paymentRail('CASH')).toBe('cash')
    expect(paymentRail('IPG')).toBe('online')
    expect(paymentRail('PAID')).toBe('online')
    expect(paymentRail('NOT_PAID')).toBeNull()
  })

  it('splits rails and drops refunded / unpaid rows', () => {
    const summary = summarizeCollectedRevenue([
      { amount: 300_000, method: 'CASH', status: 'PAID' },
      { amount: 500_000, method: 'IPG', status: 'PAID' },
      { amount: 200_000, method: 'PAID', status: 'PAID' },
      { amount: 400_000, method: 'IPG', status: 'REFUNDED', bookingStatus: 'CANCELLED' },
      { amount: 250_000, method: 'CASH', status: 'PAY_AT_CLUB' },
    ])
    expect(summary).toEqual({ cash: 300_000, online: 700_000, total: 1_000_000, keptOnCancel: 0 })
  })

  it('counts money kept on an in-window cancel, and never list-price fallbacks', () => {
    const summary = summarizeCollectedRevenue([
      { amount: 400_000, method: 'IPG', status: 'PAID', bookingStatus: 'CANCELLED' },
      { amount: 0, method: 'CASH', status: 'PAID' },
    ])
    expect(summary).toEqual({ cash: 0, online: 400_000, total: 400_000, keptOnCancel: 400_000 })
  })

  it('nets sessionRefundsTotal so partial series cancel does not inflate collected (Radman)', () => {
    const summary = summarizeCollectedRevenue([
      {
        amount: 600_000,
        method: 'IPG',
        status: 'PAID',
        bookingStatus: 'CANCELLED',
        metadataJson: JSON.stringify({
          sessionRefundsTotal: 300_000,
          sessionRefundedBookingIds: ['primary'],
          groupSiblingBookingIds: ['sibling'],
        }),
      },
      { amount: 0, method: 'IPG', status: 'PAID', bookingStatus: 'CONFIRMED' },
      { amount: 300_000, method: 'PAID', status: 'PAID', bookingStatus: 'CONFIRMED' },
    ])
    expect(summary).toEqual({ cash: 0, online: 600_000, total: 600_000, keptOnCancel: 300_000 })
  })

  it('excludes cancelled desk cash still marked PAID from collected totals (IB-38)', () => {
    const cancelledCash = {
      amount: 12_000,
      method: 'CASH',
      status: 'PAID',
      bookingStatus: 'CANCELLED',
    }
    expect(countsTowardCollectedRevenue(cancelledCash)).toBe(false)
    expect(summarizeCollectedRevenue([
      cancelledCash,
      { amount: 500_000, method: 'CASH', status: 'PAID', bookingStatus: 'CONFIRMED' },
    ])).toEqual({ cash: 500_000, online: 0, total: 500_000, keptOnCancel: 0 })
  })

  it('excludes cancelled rows flagged deskCashReturn owed even when still PAID', () => {
    const row = {
      amount: 12_000,
      method: 'CASH',
      status: 'PAID',
      bookingStatus: 'CANCELLED',
      metadataJson: JSON.stringify({ deskCashReturn: 'owed' }),
    }
    expect(countsTowardCollectedRevenue(row)).toBe(false)
  })

  it('counts season sibling PAID zeros as one checkout, not N online events', () => {
    // Haerizadeh-style: one charged primary + coveredByBookingId siblings at amount 0.
    const series = [
      { amount: 4_800_000, method: 'IPG', status: 'PAID' },
      { amount: 0, method: 'IPG', status: 'PAID' },
      { amount: 0, method: 'IPG', status: 'PAID' },
      { amount: 0, method: 'IPG', status: 'PAID' },
    ]
    const cashPaid = { amount: 500_000, method: 'CASH', status: 'PAID' }
    const unpaid = { amount: 400_000, method: 'NOT_PAID', status: 'PAY_AT_CLUB' }

    const checkouts = [...series, cashPaid, unpaid].filter((row) =>
      isChargedPaidCheckout(row.amount, row.status),
    )
    expect(checkouts).toHaveLength(2)
    expect(checkouts.map((row) => row.amount)).toEqual([4_800_000, 500_000])

    // Mix %: 1 online + 1 cash (+ unpaid separate) — not 4 online.
    const paidOnline = series.filter((row) =>
      isChargedPaidCheckout(row.amount, row.status) && paymentRail(row.method) === 'online',
    ).length
    const paidCash = isChargedPaidCheckout(cashPaid.amount, cashPaid.status) ? 1 : 0
    expect(paidOnline).toBe(1)
    expect(paidCash).toBe(1)
    // Revenue sum stays on raw amounts (siblings add 0).
    expect(summarizeCollectedRevenue(series).total).toBe(4_800_000)
  })

  it('payment method mix ignores this-month scope pitfalls — all court checkouts count', () => {
    const rows = [
      { amount: 300_000, method: 'CASH', status: 'PAID', bookingStatus: 'CONFIRMED' },
      { amount: 500_000, method: 'IPG', status: 'PAID', bookingStatus: 'CONFIRMED' },
      { amount: 200_000, method: 'PAID', status: 'PAID', bookingStatus: 'CONFIRMED' },
      { amount: 400_000, method: 'CASH', status: 'PAY_AT_CLUB', bookingStatus: 'CONFIRMED' },
      { amount: 0, method: 'IPG', status: 'PAID', bookingStatus: 'CONFIRMED' },
      { amount: 100_000, method: 'IPG', status: 'PAID', bookingStatus: 'CANCELLED' },
    ]
    expect(computePaymentMethodBreakdown(rows)).toMatchObject({
      PAID_CASH: 25,
      PAID_IPG: 50,
      UNPAID: 25,
    })
  })

  it('payment method mix is empty when no charged paid checkouts', () => {
    expect(computePaymentMethodBreakdown([])).toEqual({
      PAID_CASH: 0,
      PAID_IPG: 0,
      UNPAID: 0,
      CASH: 0,
      IPG: 0,
      NOT_PAID: 0,
    })
  })
})
