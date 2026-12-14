import { describe, expect, it } from 'vitest'
import {
  ownerCalendarSlotIncome,
  seriesActiveSessionCount,
  seriesPaymentKeptAmount,
  seriesSessionIncomeShare,
} from './ownerSlotIncome.ts'
import { parseSeriesPaymentMeta } from './athleteSeason.ts'

/** Radman-style: 2-hour student IPG group, one hour cancelled to wallet. */
const groupMeta = {
  sessionPrice: 600_000,
  discountPercent: 50,
  discountAmount: 600_000,
  subtotalBeforeDiscount: 1_200_000,
  groupPrimaryBookingId: 'primary',
  groupSiblingBookingIds: ['sibling'],
  sessionRefundsTotal: 300_000,
  sessionRefundedBookingIds: ['primary'],
}

describe('seriesPaymentKeptAmount', () => {
  it('nets sessionRefundsTotal off the sheet total', () => {
    expect(seriesPaymentKeptAmount({
      amount: 600_000,
      metadataJson: JSON.stringify(groupMeta),
    })).toBe(300_000)
  })

  it('keeps full amount when no session refunds', () => {
    expect(seriesPaymentKeptAmount({
      amount: 600_000,
      metadataJson: JSON.stringify({
        ...groupMeta,
        sessionRefundsTotal: 0,
        sessionRefundedBookingIds: [],
      }),
    })).toBe(600_000)
  })
})

describe('seriesSessionIncomeShare', () => {
  it('splits kept money across remaining active sessions', () => {
    expect(seriesSessionIncomeShare({
      amount: 600_000,
      metadataJson: JSON.stringify(groupMeta),
    })).toBe(300_000)
    expect(seriesActiveSessionCount(parseSeriesPaymentMeta(JSON.stringify(groupMeta)))).toBe(1)
  })

  it('before any cancel: two student hours share 300k each', () => {
    expect(seriesSessionIncomeShare({
      amount: 600_000,
      metadataJson: JSON.stringify({
        ...groupMeta,
        sessionRefundsTotal: 0,
        sessionRefundedBookingIds: [],
      }),
    })).toBe(300_000)
  })
})

describe('ownerCalendarSlotIncome', () => {
  const listPrice = 600_000
  const primaryPayment = {
    amount: 600_000,
    status: 'PAID',
    method: 'IPG',
    metadataJson: JSON.stringify(groupMeta),
  }
  const siblingPayment = {
    amount: 0,
    status: 'PAID',
    method: 'IPG',
    metadataJson: JSON.stringify({
      sessionPrice: 600_000,
      coveredByBookingId: 'primary',
    }),
  }

  it('never falls back to list price for amount-0 covered siblings', () => {
    expect(ownerCalendarSlotIncome({
      listPrice,
      bookingStatus: 'CONFIRMED',
      payment: siblingPayment,
      coverPayment: primaryPayment,
    })).toBe(300_000)
    expect(ownerCalendarSlotIncome({
      listPrice,
      bookingStatus: 'CONFIRMED',
      payment: siblingPayment,
      coverPayment: null,
    })).toBe(0)
  })

  it('shows per-session share on the charged primary, not the sheet total', () => {
    expect(ownerCalendarSlotIncome({
      listPrice,
      bookingStatus: 'CONFIRMED',
      payment: {
        ...primaryPayment,
        metadataJson: JSON.stringify({
          ...groupMeta,
          sessionRefundsTotal: 0,
          sessionRefundedBookingIds: [],
        }),
      },
    })).toBe(300_000)
  })

  it('single-slot wallet checkout still shows payment.amount', () => {
    expect(ownerCalendarSlotIncome({
      listPrice,
      bookingStatus: 'CONFIRMED',
      payment: {
        amount: 300_000,
        status: 'PAID',
        method: 'PAID',
        metadataJson: JSON.stringify({
          sessionPrice: 600_000,
          discountPercent: 50,
          discountAmount: 300_000,
          walletCheckout: true,
        }),
      },
    })).toBe(300_000)
  })
})
