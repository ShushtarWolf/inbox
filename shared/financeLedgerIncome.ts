import {
  financeBookingLedgerIncome,
  type FinanceLedgerBookingIncomeOpts,
  type FinanceLedgerBookingPeer,
} from './financeSeriesLedgerIncome.ts'

export type FinanceLedgerIncomePayment = {
  amount: number
  method?: string | null
  status?: string | null
  metadataJson?: string | null
}

export type { FinanceLedgerBookingIncomeOpts, FinanceLedgerBookingPeer }

/**
 * Income column for owner finance ledger (list, Excel, detail sheet).
 * Active rows: same as {@link financeIncomeAmount} (receivables + charged checkouts).
 * Cancelled rows: only PAID money that still counts toward collected revenue (kept in-window
 * online cancel). Expired IPG holds, FAILED/REFUNDED, and never-paid cancels show 0 — not
 * checkout intent or slot list price.
 */
export function financeLedgerIncomeAmount(
  bookingStatus: string,
  payment: FinanceLedgerIncomePayment | null | undefined,
  listPrice: number,
  opts?: FinanceLedgerBookingIncomeOpts & { bookingId?: string },
): number {
  if (opts?.bookingId || opts?.peers?.length) {
    return financeBookingLedgerIncome(
      opts.bookingId || '',
      bookingStatus,
      payment,
      listPrice,
      opts,
    )
  }
  return financeBookingLedgerIncome('', bookingStatus, payment, listPrice, opts)
}
