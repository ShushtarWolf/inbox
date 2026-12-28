import { isSeriesPaymentGroup, parseSeriesPaymentMeta } from '#shared/athleteSeason.ts'
import { ownerSeriesKey, seasonBookingIdNeedle } from '#shared/ownerSeries.ts'
import { prisma } from './prisma'

export type CalendarSeriesPaymentPeerRow = {
  id: string
  status: string
  listPrice: number
  payment: {
    amount: number
    status: string
    method?: string | null
    metadataJson?: string | null
  } | null
}

const peerSelect = {
  id: true,
  status: true,
  payment: {
    select: {
      amount: true,
      status: true,
      method: true,
      metadataJson: true,
    },
  },
  slot: { select: { price: true } },
} as const

function coveredByNeedle(primaryId: string) {
  return `"coveredByBookingId":${JSON.stringify(primaryId)}`
}

/**
 * Read-only payment peers for every series represented on a calendar day.
 * Includes CANCELLED rows so «رزرو فعلی» can split combined checkouts across multi-day seasons.
 */
export async function loadCalendarSeriesPaymentPeers(
  clubId: string,
  dayBookings: Array<{
    id: string
    packageDraftId?: string | null
    payment?: { metadataJson?: string | null } | null
    events?: Array<{ metadataJson?: string | null } | null> | null
  }>,
): Promise<CalendarSeriesPaymentPeerRow[]> {
  const seasonIds = new Set<string>()
  const packageIds = new Set<string>()
  const groupPrimaryIds = new Set<string>()

  for (const row of dayBookings) {
    const meta = parseSeriesPaymentMeta(row.payment?.metadataJson)
    if (meta.seasonBookingId?.trim()) seasonIds.add(meta.seasonBookingId.trim())
    if (row.packageDraftId?.trim()) packageIds.add(row.packageDraftId.trim())
    const key = ownerSeriesKey({
      packageDraftId: row.packageDraftId,
      paymentMetadataJson: row.payment?.metadataJson,
      eventMetadataJson: row.events?.map((event) => event?.metadataJson) ?? null,
    })
    if (key?.kind === 'season') seasonIds.add(key.id)
    if (key?.kind === 'package') packageIds.add(key.id)
    if (isSeriesPaymentGroup(meta)) {
      const primary = meta.coveredByBookingId?.trim()
        || meta.groupPrimaryBookingId?.trim()
        || row.id
      groupPrimaryIds.add(primary)
    }
  }

  if (!seasonIds.size && !packageIds.size && !groupPrimaryIds.size) return []

  const idSet = new Set<string>()
  const peerRows: CalendarSeriesPaymentPeerRow[] = []

  const pushRows = (
    rows: Array<{
      id: string
      status: string
      payment: CalendarSeriesPaymentPeerRow['payment']
      slot: { price: number }
    }>,
  ) => {
    for (const row of rows) {
      if (idSet.has(row.id)) continue
      idSet.add(row.id)
      peerRows.push({
        id: row.id,
        status: row.status,
        listPrice: row.slot.price,
        payment: row.payment,
      })
    }
  }

  const clubSlot = { court: { clubId } }

  if (packageIds.size) {
    const rows = await prisma.booking.findMany({
      where: {
        packageDraftId: { in: [...packageIds] },
        slot: clubSlot,
      },
      select: peerSelect,
    })
    pushRows(rows)
  }

  for (const seasonId of seasonIds) {
    const needle = seasonBookingIdNeedle(seasonId)
    const [fromEvents, fromPayments] = await Promise.all([
      prisma.reservationEvent.findMany({
        where: { type: 'CREATED', metadataJson: { contains: needle }, booking: { slot: clubSlot } },
        select: { bookingId: true },
      }),
      prisma.payment.findMany({
        where: { metadataJson: { contains: needle }, booking: { slot: clubSlot } },
        select: { bookingId: true },
      }),
    ])
    const ids = [...new Set([
      ...fromEvents.map((row) => row.bookingId),
      ...fromPayments.map((row) => row.bookingId),
    ])].filter((id): id is string => Boolean(id))
    if (!ids.length) continue
    const rows = await prisma.booking.findMany({
      where: { id: { in: ids } },
      select: peerSelect,
    })
    pushRows(rows)
  }

  for (const primaryId of groupPrimaryIds) {
    if (seasonIds.size) {
      const primary = await prisma.booking.findFirst({
        where: { id: primaryId },
        select: { payment: { select: { metadataJson: true } } },
      })
      if (parseSeriesPaymentMeta(primary?.payment?.metadataJson).seasonBookingId) continue
    }
    const primaryMeta = parseSeriesPaymentMeta(
      (await prisma.payment.findFirst({
        where: { bookingId: primaryId },
        select: { metadataJson: true },
      }))?.metadataJson,
    )
    const siblingIds = primaryMeta.groupSiblingBookingIds || []
    const rows = await prisma.booking.findMany({
      where: {
        slot: clubSlot,
        OR: [
          { id: primaryId },
          ...(siblingIds.length ? [{ id: { in: siblingIds } }] : []),
          { payment: { metadataJson: { contains: coveredByNeedle(primaryId) } } },
        ],
      },
      select: peerSelect,
    })
    pushRows(rows)
  }

  return peerRows
}