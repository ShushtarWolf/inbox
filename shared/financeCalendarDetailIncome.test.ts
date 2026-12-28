import { describe, expect, it } from 'vitest'
import {
  financeCalendarDetailIncome,
  isCombinedMultiSessionCheckout,
  isCoveredZeroPaidSibling,
} from './financeCalendarDetailIncome.ts'

/** IB-113: calendar «رزرو فعلی» — combined vs separately paid multi-session. */
describe.each([
  { viewport: 'desktop' },
  { viewport: 'mobile' },
])('financeCalendarDetailIncome — combined checkout — $viewport', () => {
  const primaryId = 'cmxnd758x0014kf4egh6lmz64'
  const siblingId = 'cmxnd75bp001dkf4e5lz25hov'
  const collected = 145_000
  const listPerSession = 5000
  const peers = [
    {
      id: primaryId,
      status: 'CONFIRMED',
      listPrice: listPerSession,
      payment: {
        amount: collected,
        status: 'PAID',
        method: 'IPG',
        metadataJson: JSON.stringify({
          groupPrimaryBookingId: primaryId,
          groupSiblingBookingIds: [siblingId],
          sessionPrice: collected,
          subtotalBeforeDiscount: 150_000,
          discountPercent: 50,
        }),
      },
    },
    {
      id: siblingId,
      status: 'CONFIRMED',
      listPrice: listPerSession,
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
  const perSessionCollected = 72_500

  it('detects single checkout across covered siblings', () => {
    expect(isCombinedMultiSessionCheckout(primaryId, [primaryId, siblingId], peers)).toBe(true)
  })

  it('covered sibling shows its session share', () => {
    expect(financeCalendarDetailIncome(
      siblingId,
      'CONFIRMED',
      peers[1]!.payment,
      listPerSession,
      { peers },
    )).toBe(perSessionCollected)
  })

  it('primary shows its session share (not full checkout)', () => {
    expect(financeCalendarDetailIncome(
      primaryId,
      'CONFIRMED',
      peers[0]!.payment,
      listPerSession,
      { peers },
    )).toBe(perSessionCollected)
  })

  it('equal 600k slots with 15% discount — 510k per session', () => {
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

describe.each([
  { viewport: 'desktop' },
  { viewport: 'mobile' },
])('financeCalendarDetailIncome — separately paid at club — $viewport', () => {
  const primaryId = 'b-desk-primary'
  const siblingId = 'b-desk-sibling'
  const separatePeers = [
    {
      id: primaryId,
      status: 'CONFIRMED',
      listPrice: 600_000,
      payment: {
        amount: 600_000,
        status: 'PAID',
        method: 'CASH',
        metadataJson: JSON.stringify({
          groupPrimaryBookingId: primaryId,
          groupSiblingBookingIds: [siblingId],
          sessionPrice: 600_000,
          seasonBookingId: 'season-1',
        }),
      },
    },
    {
      id: siblingId,
      status: 'CONFIRMED',
      listPrice: 400_000,
      payment: {
        amount: 400_000,
        status: 'PAID',
        method: 'CASH',
        metadataJson: JSON.stringify({
          coveredByBookingId: primaryId,
          sessionPrice: 400_000,
          seasonBookingId: 'season-1',
        }),
      },
    },
  ]

  it('does not treat as combined checkout', () => {
    expect(isCombinedMultiSessionCheckout(primaryId, [primaryId, siblingId], separatePeers)).toBe(false)
  })

  it('each session shows its own collected amount (600k / 400k), not 360k / 240k', () => {
    expect(financeCalendarDetailIncome(
      primaryId,
      'CONFIRMED',
      separatePeers[0]!.payment,
      600_000,
      { peers: separatePeers },
    )).toBe(600_000)
    expect(financeCalendarDetailIncome(
      siblingId,
      'CONFIRMED',
      separatePeers[1]!.payment,
      400_000,
      { peers: separatePeers },
    )).toBe(400_000)
  })

})

describe.each([
  { viewport: 'desktop' },
  { viewport: 'mobile' },
])('financeCalendarDetailIncome — paid primary + unpaid sibling — $viewport', () => {
  const primaryId = 'b-paid-primary-unpaid-sib'
  const siblingId = 'b-unpaid-sibling'
  const seasonId = 'season-recurring-unpaid'
  const mixedPeers = [
    {
      id: primaryId,
      status: 'CONFIRMED',
      listPrice: 600_000,
      payment: {
        amount: 600_000,
        status: 'PAID',
        method: 'IPG',
        metadataJson: JSON.stringify({
          seasonBookingId: seasonId,
          groupPrimaryBookingId: primaryId,
          groupSiblingBookingIds: [siblingId],
          sessionPrice: 600_000,
        }),
      },
    },
    {
      id: siblingId,
      status: 'CONFIRMED',
      listPrice: 400_000,
      payment: {
        amount: 400_000,
        status: 'PAY_AT_CLUB',
        method: 'PAY_AT_CLUB',
        metadataJson: JSON.stringify({
          seasonBookingId: seasonId,
          coveredByBookingId: primaryId,
          sessionPrice: 400_000,
        }),
      },
    },
  ]

  it('does not treat unpaid separately-priced sibling as combined checkout', () => {
    expect(isCombinedMultiSessionCheckout(primaryId, [primaryId, siblingId], mixedPeers)).toBe(false)
    expect(isCoveredZeroPaidSibling(primaryId, mixedPeers[1]!)).toBe(false)
  })

  it('primary keeps full 600k; unpaid sibling shows 0 collected (not 240k split)', () => {
    expect(financeCalendarDetailIncome(
      primaryId,
      'CONFIRMED',
      mixedPeers[0]!.payment,
      600_000,
      { peers: mixedPeers },
    )).toBe(600_000)
    expect(financeCalendarDetailIncome(
      siblingId,
      'CONFIRMED',
      mixedPeers[1]!.payment,
      400_000,
      { peers: mixedPeers, deskHold: true },
    )).toBe(0)
  })

  it('mixed series: one paid-at-club sibling paid, one still unpaid — only covered-zero rows combine', () => {
    const thirdId = 'b-unpaid-later'
    const peers = [
      ...mixedPeers,
      {
        id: thirdId,
        status: 'CONFIRMED',
        listPrice: 400_000,
        payment: {
          amount: 0,
          status: 'PAID',
          method: 'CASH',
          metadataJson: JSON.stringify({
            seasonBookingId: seasonId,
            coveredByBookingId: primaryId,
            sessionPrice: 400_000,
          }),
        },
      },
    ]
    expect(isCombinedMultiSessionCheckout(primaryId, [primaryId, siblingId, thirdId], peers)).toBe(false)
    expect(isCoveredZeroPaidSibling(primaryId, peers[2]!)).toBe(true)
  })
})

describe.each([
  { viewport: 'desktop' },
  { viewport: 'mobile' },
])('financeCalendarDetailIncome — multi-day season peers — $viewport', () => {
  const seasonId = 'season-md-ib113'
  const primaryId = 'b-day1-primary'
  const siblingDay2 = 'b-day2-sibling'
  const siblingDay3 = 'b-day3-sibling'
  const checkout = 300_000
  const listEach = 100_000
  const peers = [
    {
      id: primaryId,
      status: 'CONFIRMED',
      listPrice: listEach,
      payment: {
        amount: checkout,
        status: 'PAID',
        method: 'IPG',
        metadataJson: JSON.stringify({
          seasonBookingId: seasonId,
          groupPrimaryBookingId: primaryId,
          groupSiblingBookingIds: [siblingDay2, siblingDay3],
          sessionPrice: listEach,
        }),
      },
    },
    {
      id: siblingDay2,
      status: 'CONFIRMED',
      listPrice: listEach,
      payment: {
        amount: 0,
        status: 'PAID',
        method: 'IPG',
        metadataJson: JSON.stringify({
          seasonBookingId: seasonId,
          coveredByBookingId: primaryId,
          sessionPrice: listEach,
        }),
      },
    },
    {
      id: siblingDay3,
      status: 'CONFIRMED',
      listPrice: listEach,
      payment: {
        amount: 0,
        status: 'PAID',
        method: 'IPG',
        metadataJson: JSON.stringify({
          seasonBookingId: seasonId,
          coveredByBookingId: primaryId,
          sessionPrice: listEach,
        }),
      },
    },
  ]

  it('later-day cell shows one-third of checkout when full series peers are loaded', () => {
    expect(financeCalendarDetailIncome(
      siblingDay2,
      'CONFIRMED',
      peers[1]!.payment,
      listEach,
      { peers },
    )).toBe(100_000)
    expect(financeCalendarDetailIncome(
      siblingDay3,
      'CONFIRMED',
      peers[2]!.payment,
      listEach,
      { peers },
    )).toBe(100_000)
  })

  it('without off-day peers, covered sibling cannot resolve checkout (calendar must supply peers)', () => {
    expect(financeCalendarDetailIncome(
      siblingDay2,
      'CONFIRMED',
      peers[1]!.payment,
      listEach,
      { peers: [peers[1]!] },
    )).toBe(0)
  })
})

describe.each([
  { viewport: 'desktop' },
  { viewport: 'mobile' },
])('financeCalendarDetailIncome — cancelled primary peer — $viewport', () => {
  const primaryId = 'b-cancelled-primary'
  const siblingId = 'b-active-sibling'
  const collected = 200_000
  const listEach = 100_000
  const peers = [
    {
      id: primaryId,
      status: 'CANCELLED',
      listPrice: listEach,
      payment: {
        amount: collected,
        status: 'PAID',
        method: 'IPG',
        metadataJson: JSON.stringify({
          groupPrimaryBookingId: primaryId,
          groupSiblingBookingIds: [siblingId],
          sessionPrice: listEach,
          sessionRefundsTotal: 100_000,
          sessionRefundedBookingIds: [primaryId],
        }),
      },
    },
    {
      id: siblingId,
      status: 'CONFIRMED',
      listPrice: listEach,
      payment: {
        amount: 0,
        status: 'PAID',
        method: 'IPG',
        metadataJson: JSON.stringify({
          coveredByBookingId: primaryId,
          sessionPrice: listEach,
        }),
      },
    },
  ]

  it('active sibling shows remaining net when cancelled primary is in peers', () => {
    expect(financeCalendarDetailIncome(
      siblingId,
      'CONFIRMED',
      peers[1]!.payment,
      listEach,
      { peers },
    )).toBe(100_000)
  })

  it('active sibling shows 0 when cancelled primary is missing from peers', () => {
    expect(financeCalendarDetailIncome(
      siblingId,
      'CONFIRMED',
      peers[1]!.payment,
      listEach,
      { peers: [peers[1]!] },
    )).toBe(0)
  })
})

describe.each([
  { viewport: 'desktop' },
  { viewport: 'mobile' },
])('financeCalendarDetailIncome — single session — $viewport', () => {
  it('single-session booking unchanged', () => {
    const soloPaid = { amount: 300_000, status: 'PAID', method: 'IPG', metadataJson: null }
    expect(financeCalendarDetailIncome(
      'solo',
      'CONFIRMED',
      soloPaid,
      300_000,
    )).toBe(300_000)
  })
})