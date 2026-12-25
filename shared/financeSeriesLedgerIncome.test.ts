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

/** IB-113: multi-slot checkout — calendar detail shows per-session income, not checkout total. */
describe.each([
  { viewport: 'desktop' },
  { viewport: 'mobile' },
])('financeCalendarDetailIncome (per-session display) — $viewport', () => {
  const primaryId = 'cmxnd758x0014kf4egh6lmz64'
  const siblingId = 'cmxnd75bp001dkf4e5lz25hov'
  const collected = 145_000
  const listPerSession = 5000
  const primaryMeta = JSON.stringify({
    groupPrimaryBookingId: primaryId,
    groupSiblingBookingIds: [siblingId],
    sessionPrice: collected,
    subtotalBeforeDiscount: 150_000,
    discountPercent: 50,
  })
  const siblingMeta = JSON.stringify({
    sessionPrice: listPerSession,
    coveredByBookingId: primaryId,
  })
  const peers = [
    {
      id: primaryId,
      status: 'CONFIRMED',
      listPrice: listPerSession,
      payment: { amount: collected, status: 'PAID', method: 'IPG', metadataJson: primaryMeta },
    },
    {
      id: siblingId,
      status: 'CONFIRMED',
      listPrice: listPerSession,
      payment: { amount: 0, status: 'PAID', method: 'IPG', metadataJson: siblingMeta },
    },
  ]
  const perSessionCollected = 72_500

  it('ledger income keeps sibling at 0 (no double-count in finance lists)', () => {
    expect(financeBookingLedgerIncome(
      siblingId,
      'CONFIRMED',
      peers[1]!.payment,
      listPerSession,
      { peers },
    )).toBe(0)
  })

  it('calendar detail on covered sibling shows its session share', () => {
    expect(financeCalendarDetailIncome(
      siblingId,
      'CONFIRMED',
      peers[1]!.payment,
      listPerSession,
      { peers },
    )).toBe(perSessionCollected)
  })

  it('calendar detail on primary shows its session share (not full checkout)', () => {
    expect(financeCalendarDetailIncome(
      primaryId,
      'CONFIRMED',
      peers[0]!.payment,
      listPerSession,
      { peers },
    )).toBe(perSessionCollected)
  })

  it('IB-113: equal 600k slots with 15% discount — 510k per session', () => {
    const behPrimary = 'b-beh-primary'
    const behSibling = 'b-beh-sibling'
    const slotList = 600_000
    const checkoutTotal = 1_020_000
    const behPeers = [
      {
        id: behPrimary,
        status: 'CONFIRMED',
        listPrice: slotList,
        payment: {
          amount: checkoutTotal,
          status: 'PAID',
          method: 'IPG',
          metadataJson: JSON.stringify({
            groupPrimaryBookingId: behPrimary,
            groupSiblingBookingIds: [behSibling],
            sessionPrice: slotList,
            discountPercent: 15,
          }),
        },
      },
      {
        id: behSibling,
        status: 'CONFIRMED',
        listPrice: slotList,
        payment: {
          amount: 0,
          status: 'PAID',
          method: 'IPG',
          metadataJson: JSON.stringify({
            coveredByBookingId: behPrimary,
            sessionPrice: slotList,
          }),
        },
      },
    ]
    const perSession = 510_000
    expect(financeCalendarDetailIncome(
      behPrimary,
      'CONFIRMED',
      behPeers[0]!.payment,
      slotList,
      { peers: behPeers },
    )).toBe(perSession)
    expect(financeCalendarDetailIncome(
      behSibling,
      'CONFIRMED',
      behPeers[1]!.payment,
      slotList,
      { peers: behPeers },
    )).toBe(perSession)
    expect(perSession * 2).toBe(checkoutTotal)
  })

  it('partial cancel: remaining active session shows full net collected', () => {
    expect(financeCalendarDetailIncome(
      siblingId,
      'CONFIRMED',
      peers[1]!.payment,
      listPerSession,
      {
        peers: [
          { ...peers[0]!, status: 'CANCELLED' },
          peers[1]!,
        ],
      },
    )).toBe(145_000)
  })

  it('single-session booking unchanged', () => {
    const soloPaid = { amount: 300_000, status: 'PAID', method: 'IPG', metadataJson: null }
    expect(financeCalendarDetailIncome(
      'solo',
      'CONFIRMED',
      soloPaid,
      300_000,
    )).toBe(300_000)
  })

  it('uneven list prices split net collected by weight', () => {
    const p = 'b-p'
    const s = 'b-s'
    const net = 850_000
    const unequalPeers = [
      {
        id: p,
        status: 'CONFIRMED',
        listPrice: 600_000,
        payment: {
          amount: net,
          status: 'PAID',
          method: 'IPG',
          metadataJson: JSON.stringify({
            groupPrimaryBookingId: p,
            groupSiblingBookingIds: [s],
            sessionPrice: 600_000,
          }),
        },
      },
      {
        id: s,
        status: 'CONFIRMED',
        listPrice: 400_000,
        payment: {
          amount: 0,
          status: 'PAID',
          method: 'IPG',
          metadataJson: JSON.stringify({ coveredByBookingId: p, sessionPrice: 400_000 }),
        },
      },
    ]
    expect(financeCalendarDetailIncome(p, 'CONFIRMED', unequalPeers[0]!.payment, 600_000, { peers: unequalPeers })).toBe(510_000)
    expect(financeCalendarDetailIncome(s, 'CONFIRMED', unequalPeers[1]!.payment, 400_000, { peers: unequalPeers })).toBe(340_000)
  })
})