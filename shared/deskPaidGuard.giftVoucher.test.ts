import { describe, expect, it } from 'vitest'
import { shouldExpectSettlementLedgerEntry } from './deskPaidGuard.ts'

describe('shouldExpectSettlementLedgerEntry gift voucher', () => {
  it('expects ledger for PAID zero athlete pay when gift voucher funded', () => {
    expect(shouldExpectSettlementLedgerEntry({
      status: 'PAID',
      method: 'IPG',
      amount: 0,
      metadataJson: JSON.stringify({
        zeroAmountCheckout: true,
        giftVoucherAmount: 250_000,
        giftVoucherId: 'gv-1',
      }),
    })).toBe(true)
  })
})