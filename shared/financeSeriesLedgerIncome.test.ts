import { describe, expect, it } from 'vitest'
import { financeBookingLedgerIncome } from './financeSeriesLedgerIncome.ts'

/** IB-95: 2-slot student checkout 300k, club cancels first hour → wallet 150k, finance shows net once. */
describe.each([
  { viewport: 'desktop' },
  { viewport: 'mobile' },
])('financeBookingLedgerIncome (series partial cancel) — $viewport', () => {
  const listPrice = 300_000
  const primaryId = 'b-primary'
  const siblingId = 'b-sibling'
  const primaryMeta = JSON.stringify({
    groupPrimaryBookingId: primaryId,
    groupSiblingBookingIds: [siblingId],
    sessionPrice: listPrice,
    sessionRefundsTotal: 150_000,
    sessionRefundedBookingIds: [primaryId],
  })
  const siblingMeta = JSON.stringify({
    coveredByBookingId: primaryId,
    sessionPrice: listPrice,
  })

  const peers = [
    {
      id: primaryId,
      status: 'CANCELLED',
      payment: { amount: 300_000, status: 'PAID', method: 'IPG', metadataJson: primaryMeta },
    },
    {
      id: siblingId,
      status: 'CONFIRMED',
      payment: { amount: 0, status: 'PAID', method: 'IPG', metadataJson: siblingMeta },
    },
  ]

  it('cancelled primary after session refund shows 0 income, not full checkout', () => {
    expect(financeBookingLedgerIncome(
      primaryId,
      'CANCELLED',
      peers[0]!.payment,
      listPrice,
      { peers },
    )).toBe(0)
  })

  it('active covered sibling shows net collected once (150k)', () => {
    expect(financeBookingLedgerIncome(
      siblingId,
      'CONFIRMED',
      peers[1]!.payment,
      listPrice,
      { peers },
    )).toBe(150_000)
  })

  it('active primary with partial refund shows net on primary when still confirmed', () => {
    const activePrimaryPeers = [
      { ...peers[0]!, status: 'CONFIRMED' },
      peers[1]!,
    ]
    expect(financeBookingLedgerIncome(
      primaryId,
      'CONFIRMED',
      peers[0]!.payment,
      listPrice,
      { peers: activePrimaryPeers },
    )).toBe(150_000)
    expect(financeBookingLedgerIncome(
      siblingId,
      'CONFIRMED',
      peers[1]!.payment,
      listPrice,
      { peers: activePrimaryPeers },
    )).toBe(0)
  })

  it('wallet rebook is independent — full amount on single booking without series peers', () => {
    const walletPaid = { amount: 150_000, status: 'PAID', method: 'PAID' as const, metadataJson: null }
    expect(financeBookingLedgerIncome(
      'b-rebook',
      'CONFIRMED',
      walletPaid,
      listPrice,
    )).toBe(150_000)
  })
})

describe.each([
  { viewport: 'desktop' },
  { viewport: 'mobile' },
])('financeBookingLedgerIncome (combined checkout) — $viewport', () => {
  const primaryId = 'cmxnd758x0014kf4egh6lmz64'
  const siblingId = 'cmxnd75bp001dkf4e5lz25hov'
  const collected = 145_000
  const listPerSession = 5000
  const peers = [
    {
      id: primaryId,
      status: 'CONFIRMED',
      payment: {
        amount: collected,
        status: 'PAID',
        method: 'IPG',
        metadataJson: JSON.stringify({
          groupPrimaryBookingId: primaryId,
          groupSiblingBookingIds: [siblingId],
          sessionPrice: collected,
        }),
      },
    },
    {
      id: siblingId,
      status: 'CONFIRMED',
      payment: {
        amount: 0,
        status: 'PAID',
        method: 'IPG',
        metadataJson: JSON.stringify({
          sessionPrice: listPerSession,
          coveredByBookingId: primaryId,
        }),
      },
    },
  ]

  it('ledger income keeps sibling at 0 (no double-count in finance lists)', () => {
    expect(financeBookingLedgerIncome(
      siblingId,
      'CONFIRMED',
      peers[1]!.payment,
      listPerSession,
      { peers },
    )).toBe(0)
  })

  it('ledger income on primary shows full net collected', () => {
    expect(financeBookingLedgerIncome(
      primaryId,
      'CONFIRMED',
      peers[0]!.payment,
      listPerSession,
      { peers },
    )).toBe(collected)
  })
})