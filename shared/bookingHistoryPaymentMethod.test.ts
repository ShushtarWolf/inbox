import { describe, expect, it } from 'vitest'
import {
  historyPayMethodLabelKey,
  resolveBookingHistoryPayMethod,
} from './bookingHistoryPaymentMethod.ts'

describe('resolveBookingHistoryPayMethod', () => {
  it('prefers payment.method over booking paymentMethod', () => {
    expect(resolveBookingHistoryPayMethod({
      payment: { method: 'IPG' },
      paymentMethod: 'CASH',
    })).toBe('IPG')
  })

  it('falls back to booking paymentMethod', () => {
    expect(resolveBookingHistoryPayMethod({
      payment: null,
      paymentMethod: 'CASH',
    })).toBe('CASH')
  })

  it('uses bookingPaymentMethod alias field', () => {
    expect(resolveBookingHistoryPayMethod({
      payment: null,
      bookingPaymentMethod: 'PAID',
    })).toBe('PAID')
  })

  it('returns null for NOT_PAID or missing method', () => {
    expect(resolveBookingHistoryPayMethod({
      payment: { method: 'NOT_PAID' },
      paymentMethod: 'CASH',
    })).toBe('CASH')
    expect(resolveBookingHistoryPayMethod({
      payment: { method: 'NOT_PAID' },
      paymentMethod: null,
    })).toBeNull()
    expect(resolveBookingHistoryPayMethod({ payment: null })).toBeNull()
  })
})

describe('historyPayMethodLabelKey', () => {
  it('maps known methods', () => {
    expect(historyPayMethodLabelKey('IPG')).toBe('athlete.paymentMethodIpg')
    expect(historyPayMethodLabelKey('CASH')).toBe('athlete.paymentMethodCash')
    expect(historyPayMethodLabelKey('PAID')).toBe('athlete.paymentMethodWallet')
  })
})