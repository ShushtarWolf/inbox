import { beforeEach, describe, expect, it, vi } from 'vitest'

const prisma = {
  booking: { findMany: vi.fn(), findFirst: vi.fn() },
  reservationEvent: { findMany: vi.fn() },
  payment: { findMany: vi.fn(), findFirst: vi.fn() },
}

vi.mock('./prisma', () => ({ prisma }))

function peerRow(
  id: string,
  status: string,
  price: number,
  payment: {
    amount: number
    status: string
    method?: string
    metadataJson?: string
  } | null,
) {
  return { id, status, payment, slot: { price } }
}

describe('loadCalendarSeriesPaymentPeers', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('loads all season peers (paid + pay-at-club) for the calendar day', async () => {
    const clubId = 'club-ib113'
    const seasonId = 'season-server-test'
    const primaryId = 'b-season-primary'
    const paidSiblingId = 'b-season-paid-sibling'
    const unpaidSiblingId = 'b-season-unpaid-sibling'

    prisma.reservationEvent.findMany.mockResolvedValue([
      { bookingId: primaryId },
      { bookingId: paidSiblingId },
      { bookingId: unpaidSiblingId },
    ])
    prisma.payment.findMany.mockResolvedValue([])

    prisma.booking.findMany.mockResolvedValue([
      peerRow(primaryId, 'CONFIRMED', 600_000, {
        amount: 600_000,
        status: 'PAID',
        method: 'IPG',
        metadataJson: JSON.stringify({
          seasonBookingId: seasonId,
          groupPrimaryBookingId: primaryId,
          groupSiblingBookingIds: [paidSiblingId, unpaidSiblingId],
        }),
      }),
      peerRow(paidSiblingId, 'CONFIRMED', 400_000, {
        amount: 400_000,
        status: 'PAID',
        method: 'CASH',
        metadataJson: JSON.stringify({
          seasonBookingId: seasonId,
          coveredByBookingId: primaryId,
        }),
      }),
      peerRow(unpaidSiblingId, 'CONFIRMED', 400_000, {
        amount: 400_000,
        status: 'PAY_AT_CLUB',
        method: 'PAY_AT_CLUB',
        metadataJson: JSON.stringify({
          seasonBookingId: seasonId,
          coveredByBookingId: primaryId,
        }),
      }),
    ])

    const { loadCalendarSeriesPaymentPeers } = await import('./calendarSeriesPaymentPeers')
    const peers = await loadCalendarSeriesPaymentPeers(clubId, [
      {
        id: unpaidSiblingId,
        payment: {
          metadataJson: JSON.stringify({ seasonBookingId: seasonId }),
        },
        events: null,
      },
    ])

    expect(peers.map((row) => row.id).sort()).toEqual(
      [primaryId, paidSiblingId, unpaidSiblingId].sort(),
    )
    expect(prisma.reservationEvent.findMany).toHaveBeenCalled()
    expect(prisma.booking.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { in: expect.arrayContaining([primaryId]) } }),
      }),
    )
  })

  it('loads same-day payment-group peers by primary id and coveredBy metadata', async () => {
    const clubId = 'club-ib113'
    const primaryId = 'b-group-primary'
    const siblingId = 'b-group-sibling'

    prisma.payment.findFirst.mockResolvedValue({
      metadataJson: JSON.stringify({
        groupPrimaryBookingId: primaryId,
        groupSiblingBookingIds: [siblingId],
      }),
    })
    prisma.booking.findFirst.mockResolvedValue(null)

    prisma.booking.findMany.mockResolvedValue([
      peerRow(primaryId, 'CONFIRMED', 145_000, {
        amount: 145_000,
        status: 'PAID',
        method: 'IPG',
        metadataJson: JSON.stringify({
          groupPrimaryBookingId: primaryId,
          groupSiblingBookingIds: [siblingId],
        }),
      }),
      peerRow(siblingId, 'CONFIRMED', 5_000, {
        amount: 0,
        status: 'PAID',
        method: 'IPG',
        metadataJson: JSON.stringify({ coveredByBookingId: primaryId }),
      }),
    ])

    const { loadCalendarSeriesPaymentPeers } = await import('./calendarSeriesPaymentPeers')
    const peers = await loadCalendarSeriesPaymentPeers(clubId, [
      {
        id: primaryId,
        payment: {
          metadataJson: JSON.stringify({
            groupPrimaryBookingId: primaryId,
            groupSiblingBookingIds: [siblingId],
          }),
        },
        events: null,
      },
    ])

    expect(peers).toHaveLength(2)
    expect(prisma.booking.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([
            { id: primaryId },
            { payment: { metadataJson: { contains: `"coveredByBookingId":${JSON.stringify(primaryId)}` } } },
          ]),
        }),
      }),
    )
  })
})