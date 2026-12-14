import { financeIncomeAmount } from './bookingPayment.ts'
import { countsTowardCollectedRevenue } from './ownerRevenue.ts'
import { seriesPaymentKeptAmount } from './ownerSlotIncome.ts'

export type FinanceLedgerIncomePayment = {
  amount: number
  method?: string | null
  status?: string | null
  metadataJson?: string | null
}

/**
 * Income column for owner finance ledger (list, Excel, detail sheet).
 * Active rows: same as {@link financeIncomeAmount} (receivables + charged checkouts).
 * Cancelled rows: only PAID money that still counts toward collected revenue (kept in-window
 * online cancel), net of series sessionRefundsTotal. Expired IPG holds, FAILED/REFUNDED, and
 * never-paid cancels show 0 — not checkout intent or slot list price.
 *
 * Covered siblings stay amount 0 here (sheet total lives on the primary) so Excel / list sums
 * do not double-count. Calendar slot detail uses {@link ownerCalendarSlotIncome} instead.
 */
export function financeLedgerIncomeAmount(
  bookingStatus: string,
  payment: FinanceLedgerIncomePayment | null | undefined,
  listPrice: number,
  opts?: { deskHold?: boolean; clubDeskHold?: boolean },
): number {
  if (bookingStatus === 'CANCELLED') {
    if (!payment || payment.status !== 'PAID') return 0
    if (!countsTowardCollectedRevenue({
      amount: payment.amount,
      method: payment.method,
      status: payment.status,
      bookingStatus: 'CANCELLED',
      metadataJson: payment.metadataJson,
    })) {
      return 0
    }
    return seriesPaymentKeptAmount(payment)
  }
  // A declined gateway row still stores the checkout intent. That is not income,
  // including while the 15-minute seat hold is still open.
  if (payment?.status === 'FAILED') return 0
  return financeIncomeAmount(payment, listPrice, opts)
}
