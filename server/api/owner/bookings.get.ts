import {
  bookingCancelSourceLabelKey,
  deriveBookingCancelSource,
  type BookingCancelSourceKind,
} from '#shared/bookingCancelSource.ts'
import { paymentStatusOf } from '../../utils/contactSync'
import { resolveLinkedGuestDisplayName } from '#shared/guestName.ts'

function equipmentLines(
  rows: Array<{
    quantity?: number | null
    equipment?: { nameFa?: string | null; nameEn?: string | null } | null
  }>,
) {
  return rows.map((row) => {
    const name = (row.equipment?.nameFa || row.equipment?.nameEn || '').trim()
    if (!name) return ''
    const qty = Math.max(1, row.quantity || 1)
    return qty > 1 ? `${qty} عدد ${name}` : name
  }).filter(Boolean)
}

export default defineEventHandler(async (event) => {
  const { club } = await requireOwnerClub(event, 'calendar')

  const bookings = await prisma.booking.findMany({
    where: {
      slot: { court: { clubId: club.id } },
      OR: [
        { status: 'CANCELLED' },
        { slot: { displayStatus: { not: 'BLOCKED' } } },
      ],
    },
    include: {
      slot: { include: { court: true } },
      payment: true,
      user: { select: { name: true, nameFamily: true, phone: true } },
      bookingEquipments: { include: { equipment: true } },
      events: {
        where: { type: 'CANCELLED' },
        orderBy: { createdAt: 'desc' },
        take: 1,
        include: {
          actorUser: { select: { role: true } },
        },
      },
    },
    orderBy: [
      { slot: { date: 'desc' } },
      { slot: { startTime: 'desc' } },
    ],
    take: 500,
  })

  const items = bookings.map((booking) => {
    const guestName = resolveLinkedGuestDisplayName({
      guestName: booking.guestName,
      guestFamily: booking.guestFamily,
      userName: booking.user?.name,
      userNameFamily: booking.user?.nameFamily,
    })
    const amount = Number(booking.payment?.amount) > 0
      ? Number(booking.payment?.amount)
      : Number(booking.slot.price || 0)
    const cancelEvent = booking.events[0]
    const cancelSourceKind: BookingCancelSourceKind = deriveBookingCancelSource({
      status: booking.status,
      cancelledAt: booking.cancelledAt,
      cancellationReason: booking.cancellationReason,
      payment: booking.payment,
      paymentStatus: booking.paymentStatus,
      cancelEvent: cancelEvent
        ? {
            actorUserId: cancelEvent.actorUserId,
            actorRole: cancelEvent.actorUser?.role ?? null,
            metadataJson: cancelEvent.metadataJson,
          }
        : null,
    })
    return {
      id: booking.id,
      status: booking.status,
      paymentStatus: paymentStatusOf({
        payment: booking.payment,
        paymentStatus: booking.paymentStatus,
      }),
      payment: booking.payment
        ? {
            status: booking.payment.status,
            method: booking.payment.method,
            metadataJson: booking.payment.metadataJson,
          }
        : null,
      paymentMethod: booking.paymentMethod,
      cancelledAt: booking.cancelledAt,
      cancellationReason: booking.cancellationReason,
      cancelSourceKind,
      cancelSourceLabelKey: bookingCancelSourceLabelKey(cancelSourceKind),
      date: booking.slot.date,
      startTime: booking.slot.startTime,
      endTime: booking.slot.endTime,
      title: guestName || '—',
      subtitle: booking.slot.court.nameFa || booking.slot.court.nameEn || '',
      phone: booking.guestMobile || booking.user?.phone || null,
      price: amount,
      equipmentLines: equipmentLines(booking.bookingEquipments),
      note: booking.comments,
      image: booking.slot.court.image || club.image || null,
    }
  })

  return { items, clubId: club.id }
})
