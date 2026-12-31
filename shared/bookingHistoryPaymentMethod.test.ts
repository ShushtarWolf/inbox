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
})

describe('historyPayMethodLabelKey', () => {
  it('maps known methods', () => {
    expect(historyPayMethodLabelKey('IPG')).toBe('athlete.paymentMethodIpg')
    expect(historyPayMethodLabelKey('CASH')).toBe('athlete.paymentMethodCash')
    expect(historyPayMethodLabelKey('PAID')).toBe('athlete.paymentMethodWallet')
    expect(historyPayMethodLabelKey('NOT_PAID')).toBe('athlete.paymentMethodUnpaid')
  })
})