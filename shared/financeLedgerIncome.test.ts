import { describe, expect, it } from 'vitest'
import { financeLedgerIncomeAmount } from './financeLedgerIncome.ts'

describe('financeLedgerIncomeAmount', () => {
  const listPrice = 870_000

  it('expired online hold: CANCELLED + FAILED shows 0, not checkout intent', () => {
    expect(financeLedgerIncomeAmount('CANCELLED', {
      amount: 870_000,
      status: 'FAILED',
      method: 'NOT_PAID',
    }, listPrice)).toBe(0)
  })

  it('cancelled with no payment row shows 0, not slot list price', () => {
    expect(financeLedgerIncomeAmount('CANCELLED', null, listPrice)).toBe(0)
  })

  it('kept in-window online cancel still shows collected amount', () => {
    expect(financeLedgerIncomeAmount('CANCELLED', {
      amount: 870_000,
      status: 'PAID',
      method: 'IPG',
    }, listPrice)).toBe(870_000)
  })

  it('nets series sessionRefundsTotal on cancelled primary (partial multi-hour cancel)', () => {
    expect(financeLedgerIncomeAmount('CANCELLED', {
      amount: 600_000,
      status: 'PAID',
      method: 'IPG',
      metadataJson: JSON.stringify({
        sessionRefundsTotal: 300_000,
        sessionRefundedBookingIds: ['primary'],
        groupSiblingBookingIds: ['sibling'],
        groupPrimaryBookingId: 'primary',
      }),
    }, listPrice)).toBe(300_000)
  })

  it('cancelled desk cash PAID does not show phantom income (IB-38)', () => {
    expect(financeLedgerIncomeAmount('CANCELLED', {
      amount: 12_000,
      status: 'PAID',
      method: 'CASH',
    }, listPrice)).toBe(0)
  })

  it('open declined hold: PENDING + FAILED shows 0, not checkout intent', () => {
    expect(financeLedgerIncomeAmount('PENDING', {
      amount: 650_000,
      status: 'FAILED',
      method: 'IPG',
    }, listPrice)).toBe(0)
  })

  it('active unpaid still shows receivable via financeIncomeAmount', () => {
    expect(financeLedgerIncomeAmount('CONFIRMED', {
      amount: 870_000,
      status: 'PENDING_ONLINE',
      method: 'NOT_PAID',
    }, listPrice)).toBe(870_000)
  })

  it('desk hold stays 0', () => {
    expect(financeLedgerIncomeAmount('CONFIRMED', null, listPrice, { deskHold: true })).toBe(0)
  })
})