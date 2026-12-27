import { describe, expect, it } from 'vitest'
import { cancelWalletCreditAmount } from './owedCancelRefund.ts'

describe('cancel refund excludes gift voucher subsidy', () => {
  it('credits only payment.amount not gift portion', () => {
    const result = cancelWalletCreditAmount({
      method: 'IPG',
      paymentAmount: 300_000,
      metadata: { giftVoucherAmount: 200_000, subtotalBeforeGift: 500_000 },
    })
    expect(result.amount).toBe(300_000)
  })
})