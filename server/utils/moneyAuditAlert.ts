import type { MoneyAuditSummary } from './moneyAudit'

/** Counters that may trigger the platform money-audit SMS (excludes club–athlete desk cash returns). */
export const MONEY_AUDIT_ALERT_COUNTERS: ReadonlyArray<{
  key: keyof MoneyAuditSummary
  label: string
}> = [
  { key: 'openCashSettlements', label: 'تسویه نقدی باز' },
  { key: 'refundedOpenSettlements', label: 'تسویه مسترد باز' },
  { key: 'manualBankRefundsOwed', label: 'برگشت بانکی دستی' },
  { key: 'manualBankRefundsOwedAged', label: 'برگشت بانکی معوق' },
  { key: 'userWalletsNegative', label: 'کیف کاربر منفی' },
  { key: 'clubWalletsNegative', label: 'کیف باشگاه منفی' },
  { key: 'userBalanceDrift', label: 'اختلاف تراز کاربر' },
  { key: 'clubBalanceDrift', label: 'اختلاف تراز باشگاه' },
  { key: 'paidWithoutSettlement', label: 'پرداخت بدون تسویه' },
  { key: 'paidTopUpWithoutCredit', label: 'شارژ بدون اعتبار' },
  { key: 'paidTopUpOrphanNoUser', label: 'شارژ بی‌کاربر' },
  { key: 'failedMoneyJobs', label: 'صف مالی خطا' },
  { key: 'reversePendingPayments', label: 'بازگشت درگاه معلق' },
  { key: 'reversedStillPaid', label: 'بازگشت درگاه پرداخت‌شده' },
  { key: 'cancelledOnlineWithoutRefundCredit', label: 'لغو آنلاین بدون بازگشت' },
]

const SMS_DETAIL_MAX_LEN = 200

export function sumMoneyAuditAlertCounters(summary: MoneyAuditSummary): number {
  return MONEY_AUDIT_ALERT_COUNTERS.reduce((sum, { key }) => sum + Number(summary[key] || 0), 0)
}

export function computeMoneyAuditAlert(summary: MoneyAuditSummary): boolean {
  return sumMoneyAuditAlertCounters(summary) > 0
}

export function formatMoneyAuditAlertDetail(summary: MoneyAuditSummary): string {
  const parts = MONEY_AUDIT_ALERT_COUNTERS
    .map(({ key, label }) => {
      const n = Number(summary[key] || 0)
      return n > 0 ? `${label} ${n}` : null
    })
    .filter((p): p is string => Boolean(p))
  if (parts.length === 0) {
    return 'ممیزی: بدون جزئیات'
  }
  let detail = parts.join(' | ')
  if (detail.length > SMS_DETAIL_MAX_LEN) {
    detail = `${detail.slice(0, SMS_DETAIL_MAX_LEN - 1)}…`
  }
  return detail
}

export function buildMoneyAuditAlertDedupeKey(summary: MoneyAuditSummary): string {
  const tokens = MONEY_AUDIT_ALERT_COUNTERS
    .filter(({ key }) => Number(summary[key] || 0) > 0)
    .map(({ key }) => `${key}:${summary[key]}`)
  return `money-audit:${tokens.join(':') || 'empty'}`
}

export function moneyAuditAlertSmsPayload(
  summary: MoneyAuditSummary,
): { label: string, detail: string, dedupeKey: string } | null {
  if (!computeMoneyAuditAlert(summary)) {
    return null
  }
  return {
    label: 'هشدار ممیزی مالی',
    detail: formatMoneyAuditAlertDetail(summary),
    dedupeKey: buildMoneyAuditAlertDedupeKey(summary),
  }
}