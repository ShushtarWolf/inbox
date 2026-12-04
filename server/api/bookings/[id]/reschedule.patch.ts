import { canManageReservation, assertSlotBookable } from '../../../utils/reservations'
import { deleteStaleCancelledBooking } from '../../../utils/staleBooking'

export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const id = getRouterParam(event, 'id')
  const body = await readBody<{ slotId?: string }>(event)
  if (!body.slotId) throw createError({ statusCode: 400, statusMessage: 'slotId required' })

  const booking = await prisma.booking.findFirst({
    where: { id, userId: user.id },
    include: { slot: { include: { court: { include: { club: true } } } } },
  })
  if (!booking) throw createError({ statusCode: 404, statusMessage: 'Booking not found' })
  if (booking.status === 'CANCELLED') {
    throw createError({ statusCode: 409, statusMessage: 'Cannot reschedule a cancelled booking' })
  }
  if (!canManageReservation(booking.slot.date, booking.slot.startTime, booking.slot.court.club.rescheduleWindowHours)) {
    throw createError({ statusCode: 409, statusMessage: 'Reschedule window has passed' })
  }

  const targetSlot = await prisma.slot.findUnique({
    where: { id: body.slotId },
    include: { booking: true, court: { include: { club: true } } },
  })
  const staleCancelledBooking = targetSlot?.displayStatus === 'FREE' && targetSlot.booking?.status === 'CANCELLED' ? targetSlot.booking : null
  if (!targetSlot || targetSlot.displayStatus !== 'FREE' || (targetSlot.booking && !staleCancelledBooking)) {
    throw createError({ statusCode: 409, statusMessage: 'Target slot is not available' })
  }
  if (targetSlot.court.club.id !== booking.slot.court.club.id) {
    throw createError({ statusCode: 409, statusMessage: 'Target slot must belong to the same club' })
  }
  assertSlotBookable(targetSlot.date, targetSlot.startTime, {
    horizonDays: booking.slot.court.club.bookingHorizonDays,
  })
  if (!canManageReservation(targetSlot.date, targetSlot.startTime, booking.slot.court.club.rescheduleWindowHours)) {
    throw createError({ statusCode: 409, statusMessage: 'BOOKING_TOO_SOON' })
  }

  await prisma.$transaction(async (tx) => {
    if (staleCancelledBooking) {
      await deleteStaleCancelledBooking(tx, staleCancelledBooking.id)
    }
    // Claim target atomically (same pattern as court.create) so parallel reschedule/book cannot both win.
    const claimed = await tx.slot.updateMany({
      where: { id: targetSlot.id, displayStatus: 'FREE' },
      data: { displayStatus: 'RESERVED' },
    })
    if (claimed.count !== 1) {
      throw createError({ statusCode: 409, statusMessage: 'Target slot is not available' })
    }
    await tx.slot.update({ where: { id: booking.slotId }, data: { displayStatus: 'FREE' } })
    await tx.booking.update({
      where: { id },
      data: {
        slotId: targetSlot.id,
      },
    })
    await tx.reservationEvent.create({
      data: {
        bookingId: id,
        actorUserId: user.id,
        type: 'RESCHEDULED',
        metadataJson: JSON.stringify({ fromSlotId: booking.slotId, toSlotId: targetSlot.id }),
      },
    })
  })

  return { ok: true }
})
