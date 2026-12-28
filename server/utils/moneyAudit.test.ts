import { describe, expect, it } from 'vitest'
import {
  buildMoneyAuditAlertDedupeKey,
  computeMoneyAuditAlert,
  formatMoneyAuditAlertDetail,
  moneyAuditAlertSmsPayload,
} from './moneyAuditAlert'
import type { MoneyAuditSummary } from './moneyAudit'

function baseSummary(overrides: Partial<MoneyAuditSummary> = {}): MoneyAuditSummary {
  return {
    openCashSettlements: 0,
    refundedOpenSettlements: 0,
    manualBankRefundsOwed: 0,
    manualBankRefundsOwedAged: 0,
    deskCashReturnsOwed: 0,
    deskCashReturnsOwedAged: 0,
    userWalletsNegative: 0,
    clubWalletsNegative: 0,
    userBalanceDrift: 0,
    clubBalanceDrift: 0,
    paidWithoutSettlement: 0,
    paidWithoutSettlementExcluded: 0,
    paidTopUpWithoutCredit: 0,
    paidTopUpOrphanNoUser: 0,
    openPlatformCommissionToman: 0,
    pendingMoneyJobs: 0,
    failedMoneyJobs: 0,
    reversePendingPayments: 0,
    reversedStillPaid: 0,
    cancelledOnlineWithoutRefundCredit: 0,
    alert: false,
    ...overrides,
  }
}

describe('money audit alert counters', () => {
  it('does not alert on desk cash returns owed or aged alone', () => {
    const summary = baseSummary({
      deskCashReturnsOwed: 4,
      deskCashReturnsOwedAged: 2,
    })
    expect(computeMoneyAuditAlert(summary)).toBe(false)
    expect(moneyAuditAlertSmsPayload(summary)).toBeNull()
    expect(formatMoneyAuditAlertDetail(summary)).toBe('ممیزی: بدون جزئیات')
  })

  it('alerts on platform money issues and formats non-zero detail', () => {
    const summary = baseSummary({
      userBalanceDrift: 1,
      paidWithoutSettlement: 3,
      failedMoneyJobs: 2,
    })
    expect(computeMoneyAuditAlert(summary)).toBe(true)
    const payload = moneyAuditAlertSmsPayload(summary)
    expect(payload?.detail).toContain('اختلاف تراز کاربر 1')
    expect(payload?.detail).toContain('پرداخت بدون تسویه 3')
    expect(payload?.detail).toContain('صف مالی خطا 2')
    expect(payload?.detail).not.toMatch(/تسویه باز 0|کیف باشگاه منفی 0/)
  })

  it('builds dedupe keys from non-zero alert counters only', () => {
    const a = baseSummary({ paidWithoutSettlement: 1 })
    const b = baseSummary({ paidWithoutSettlement: 2 })
    const c = baseSummary({ paidWithoutSettlement: 1, userBalanceDrift: 1 })
    expect(buildMoneyAuditAlertDedupeKey(a)).not.toBe(buildMoneyAuditAlertDedupeKey(b))
    expect(buildMoneyAuditAlertDedupeKey(a)).not.toBe(buildMoneyAuditAlertDedupeKey(c))
  })

  it('SMS payload lists each non-zero platform counter', () => {
    const summary = baseSummary({
      clubWalletsNegative: 2,
      cancelledOnlineWithoutRefundCredit: 1,
    })
    expect(moneyAuditAlertSmsPayload(summary)).toEqual({
      label: 'هشدار ممیزی مالی',
      detail: 'کیف باشگاه منفی 2 | لغو آنلاین بدون بازگشت 1',
      dedupeKey: 'money-audit:clubWalletsNegative:2:cancelledOnlineWithoutRefundCredit:1',
    })
  })
})