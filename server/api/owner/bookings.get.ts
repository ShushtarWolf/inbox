import { isUnpaidPaymentStatus } from '#shared/bookingPayment.ts'
import { resolveLinkedGuestDisplayName } from '#shared/guestName.ts'
import { toPersianDigits } from '#shared/jalali.ts'
import { paymentStatusOf } from '../../utils/contactSync'

function queryText(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function queryLimit(value: unknown) {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return 100
  return Math.min(300, Math.floor(n))
}

function isoDateOrUndefined(value: unknown) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined
}

function equipmentLines(
  rows: Array<{
    quantity?: number | null
    priceAtBooking?: number | null
    equipment?: { nameFa?: string | null; nameEn?: string | null; price?: number | null } | null
  }>,
) {
  return rows.map((row) => {
    const name = toPersianDigits(row.equipment?.nameFa || row.equipment?.nameEn || '')
    if (!name) return null
    const qty = Math.max(1, row.quantity || 1)
    const unit = Number(row.priceAtBooking || row.equipment?.price || 0)
    return {
      name,
      quantity: qty,
      lineTotal: unit > 0 ? unit * qty : 0,
    }
  }).filter((row): row is { name: string; quantity: number; lineTotal: number } => Boolean(row))
}

export default defineEventHandler(async (event) => {
  const { club } = await requireOwnerClub(event, 'calendar')
  const query = getQuery(event)
  const from = isoDateOrUndefined(query.from)
  const to = isoDateOrUndefined(query.to)
  const take = queryLimit(query.take)
  const q = queryText(query.q)?.toLowerCase()
  const status = queryText(query.status) || 'all'

  const dateFilter = from || to
    ? { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) }
    : undefined

  const bookings = await prisma.booking.findMany({
    where: {
      slot: {
        court: { clubId: club.id },
        displayStatus: { not: 'BLOCKED' },
        ...(dateFilter ? { date: dateFilter } : {}),
      },
    },
    include: {
      slot: { include: { court: true } },
      payment: true,
      user: { select: { name: true, nameFamily: true, phone: true } },
      coach: { select: { id: true, nameFa: true, nameEn: true } },
      bookingEquipments: { include: { equipment: true } },
    },
    orderBy: [
      { slot: { date: 'desc' } },
      { slot: { startTime: 'desc' } },
    ],
    take,
  })

  const items = bookings.map((booking) => {
    const payStatus = paymentStatusOf(booking)
    const guestName = resolveLinkedGuestDisplayName({
      guestName: booking.guestName,
      guestFamily: booking.guestFamily,
      userName: booking.user?.name,
      userNameFamily: booking.user?.nameFamily,
    })
    const guestMobile = booking.guestMobile || booking.user?.phone || null
    const courtName = toPersianDigits(booking.slot.court.nameFa)
    const coachName = booking.coach?.nameFa ? toPersianDigits(booking.coach.nameFa) : null
    const amount = Number(booking.payment?.amount) > 0
      ? Number(booking.payment?.amount)
      : Number(booking.slot.price || 0)
    const equip = equipmentLines(booking.bookingEquipments)
    return {
      id: booking.id,
      kind: 'court' as const,
      status: booking.status,
      paymentStatus: payStatus,
      paymentMethod: booking.payment?.method || booking.paymentMethod || null,
      unpaid: booking.status !== 'CANCELLED' && isUnpaidPaymentStatus(payStatus),
      guestName,
      guestMobile,
      courtName,
      courtId: booking.slot.courtId,
      coachName,
      date: booking.slot.date,
      startTime: booking.slot.startTime,
      endTime: booking.slot.endTime,
      amount,
      source: booking.source,
      comments: booking.comments,
      equipment: equip,
      equipmentSummary: equip.map((row) => (
        row.quantity > 1 ? `${row.name} ×${toPersianDigits(String(row.quantity))}` : row.name
      )).join('، ') || null,
    }
  }).filter((item) => {
    if (status === 'cancelled' && item.status !== 'CANCELLED') return false
    if (status === 'paid' && (item.status === 'CANCELLED' || item.unpaid || item.paymentStatus !== 'PAID')) return false
    if (status === 'unpaid' && (item.status === 'CANCELLED' || !item.unpaid)) return false
    if (!q) return true
    const hay = `${item.guestName} ${item.guestMobile || ''} ${item.courtName} ${item.coachName || ''}`.toLowerCase()
    return hay.includes(q)
  })

  return { items, clubId: club.id }
})
