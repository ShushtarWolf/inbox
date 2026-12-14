import { isUnpaidPaymentStatus } from '#shared/bookingPayment.ts'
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
  }> | undefined,
) {
  return (rows || []).map((row) => {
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
  assertCoachProductEnabled(event)
  const user = await requireRole(event, 'COACH')
  const coach = await prisma.coach.findUnique({ where: { userId: user.id } })
  if (!coach) throw createError({ statusCode: 404, statusMessage: 'Coach profile not found' })

  const query = getQuery(event)
  const from = isoDateOrUndefined(query.from)
  const to = isoDateOrUndefined(query.to)
  const take = queryLimit(query.take)
  const q = queryText(query.q)?.toLowerCase()
  const status = queryText(query.status) || 'all'

  const dateFilter = from || to
    ? { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) }
    : undefined

  const sessions = await prisma.coachSession.findMany({
    where: {
      coachId: coach.id,
      ...(dateFilter ? { date: dateFilter } : {}),
    },
    include: {
      athlete: { select: { id: true, name: true, phone: true, avatarUrl: true } },
      payment: true,
      courtBooking: {
        include: {
          slot: {
            include: {
              court: {
                include: { club: { select: { nameFa: true, nameEn: true } } },
              },
            },
          },
          bookingEquipments: { include: { equipment: true } },
        },
      },
    },
    orderBy: [{ date: 'desc' }, { startTime: 'desc' }],
    take,
  })

  const items = sessions.map((session) => {
    const payStatus = paymentStatusOf(session)
    const court = session.courtBooking?.slot?.court
    const courtName = court?.nameFa ? toPersianDigits(court.nameFa) : null
    const clubName = court?.club?.nameFa ? toPersianDigits(court.club.nameFa) : null
    const equip = equipmentLines(session.courtBooking?.bookingEquipments)
    const amount = Number(session.payment?.amount) > 0
      ? Number(session.payment?.amount)
      : Number(session.price || 0)
    return {
      id: session.id,
      kind: 'coach' as const,
      status: session.status,
      paymentStatus: payStatus,
      paymentMethod: session.payment?.method || null,
      unpaid: session.status !== 'CANCELLED' && isUnpaidPaymentStatus(payStatus),
      athleteName: session.athlete.name || '—',
      athletePhone: session.athlete.phone || null,
      athleteAvatarUrl: session.athlete.avatarUrl || null,
      date: session.date,
      startTime: session.startTime,
      endTime: session.endTime,
      amount,
      courtName,
      clubName,
      courtBookingId: session.courtBookingId || null,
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
    const hay = `${item.athleteName} ${item.athletePhone || ''} ${item.courtName || ''} ${item.clubName || ''}`.toLowerCase()
    return hay.includes(q)
  })

  return { items, coachId: coach.id }
})
