import { paymentStatusOf } from '../../utils/contactSync'

function equipmentLines(
  rows: Array<{
    quantity?: number | null
    equipment?: { nameFa?: string | null; nameEn?: string | null } | null
  }> | undefined,
) {
  return (rows || []).map((row) => {
    const name = (row.equipment?.nameFa || row.equipment?.nameEn || '').trim()
    if (!name) return ''
    const qty = Math.max(1, row.quantity || 1)
    return qty > 1 ? `${qty} عدد ${name}` : name
  }).filter(Boolean)
}

export default defineEventHandler(async (event) => {
  assertCoachProductEnabled(event)
  const user = await requireRole(event, 'COACH')
  const coach = await prisma.coach.findUnique({ where: { userId: user.id } })
  if (!coach) throw createError({ statusCode: 404, statusMessage: 'Coach profile not found' })

  const sessions = await prisma.coachSession.findMany({
    where: { coachId: coach.id },
    include: {
      athlete: { select: { name: true, phone: true, avatarUrl: true } },
      payment: true,
      courtBooking: {
        include: {
          slot: {
            include: {
              court: {
                include: { club: { select: { nameFa: true, nameEn: true, image: true } } },
              },
            },
          },
          bookingEquipments: { include: { equipment: true } },
        },
      },
    },
    orderBy: [{ date: 'desc' }, { startTime: 'desc' }],
    take: 500,
  })

  const items = sessions.map((session) => {
    const court = session.courtBooking?.slot?.court
    const clubName = court?.club?.nameFa || court?.club?.nameEn || ''
    const courtName = court?.nameFa || court?.nameEn || ''
    const amount = Number(session.payment?.amount) > 0
      ? Number(session.payment?.amount)
      : Number(session.price || 0)
    return {
      id: session.id,
      status: session.status,
      paymentStatus: paymentStatusOf(session),
      payment: session.payment
        ? { status: session.payment.status, method: session.payment.method }
        : null,
      paymentMethod: session.courtBooking?.paymentMethod ?? null,
      cancelledAt: session.cancelledAt,
      date: session.date,
      startTime: session.startTime,
      endTime: session.endTime,
      title: session.athlete.name || '—',
      subtitle: [clubName, courtName].filter(Boolean).join(' · ') || coach.nameFa,
      phone: session.athlete.phone || null,
      price: amount,
      equipmentLines: equipmentLines(session.courtBooking?.bookingEquipments),
      note: null,
      image: session.athlete.avatarUrl || court?.club?.image || coach.photo || null,
    }
  })

  return { items, coachId: coach.id }
})
