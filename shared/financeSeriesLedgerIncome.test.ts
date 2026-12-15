import { describe, expect, it } from 'vitest'
import { financeBookingLedgerIncome, financeCalendarDetailIncome } from './financeSeriesLedgerIncome.ts'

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

/** IB-101: multi-slot checkout — covered sibling ledger income stays 0; calendar detail shows primary collected. */
describe.each([
  { viewport: 'desktop' },
  { viewport: 'mobile' },
])('financeCalendarDetailIncome (covered sibling display) — $viewport', () => {
  const primaryId = 'cmxnd758x0014kf4egh6lmz64'
  const siblingId = 'cmxnd75bp001dkf4e5lz25hov'
  const collected = 145_000
  const primaryMeta = JSON.stringify({
    groupPrimaryBookingId: primaryId,
    groupSiblingBookingIds: [siblingId],
    sessionPrice: collected,
    subtotalBeforeDiscount: 150_000,
    discountPercent: 50,
  })
  const siblingMeta = JSON.stringify({
    sessionPrice: 5000,
    coveredByBookingId: primaryId,
  })
  const peers = [
    {
      id: primaryId,
      status: 'CONFIRMED',
      payment: { amount: collected, status: 'PAID', method: 'IPG', metadataJson: primaryMeta },
    },
    {
      id: siblingId,
      status: 'CONFIRMED',
      payment: { amount: 0, status: 'PAID', method: 'IPG', metadataJson: siblingMeta },
    },
  ]

  it('ledger income keeps sibling at 0 (no double-count in finance lists)', () => {
    expect(financeBookingLedgerIncome(
      siblingId,
      'CONFIRMED',
      peers[1]!.payment,
      5000,
      { peers },
    )).toBe(0)
  })

  it('calendar detail on covered sibling shows primary net collected', () => {
    expect(financeCalendarDetailIncome(
      siblingId,
      'CONFIRMED',
      peers[1]!.payment,
      5000,
      { peers },
    )).toBe(collected)
  })

  it('calendar detail on primary unchanged', () => {
    expect(financeCalendarDetailIncome(
      primaryId,
      'CONFIRMED',
      peers[0]!.payment,
      5000,
      { peers },
    )).toBe(collected)
  })
})