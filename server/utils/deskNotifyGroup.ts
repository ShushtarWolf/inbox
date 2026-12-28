import { prisma } from './prisma'

/**
 * Desk multi-hour notify/pay-link only — does **not** mutate payments or metadata.
 * Pay pin is assigned on the first booking id in the group; SMS shows summed amounts.
 * Online IPG via that pin settles only that booking's Payment.row (per-hour amounts unchanged).
 */
export async function deskNotifyGroupTotals(bookingIds: string[]) {
  const unique = [...new Set(bookingIds.map((id) => id?.trim()).filter(Boolean))] as string[]
  if (!unique.length) {
    return { payBookingId: '', smsBookingId: '', amount: 0, bookingIds: unique }
  }
  const payments = await prisma.payment.findMany({
    where: { bookingId: { in: unique } },
    select: { bookingId: true, amount: true },
  })
  const amount = payments.reduce((sum, row) => sum + (row.amount || 0), 0)
  const payBookingId = unique[0]!
  return { payBookingId, smsBookingId: payBookingId, amount, bookingIds: unique }
}

export function hasDeskGroupSeriesMeta(metadataJson: string | null | undefined) {
  if (!metadataJson) return false
  return (
    metadataJson.includes('groupSiblingBookingIds')
    || metadataJson.includes('groupPrimaryBookingId')
    || metadataJson.includes('coveredByBookingId')
    || metadataJson.includes('seasonBookingId')
  )
}