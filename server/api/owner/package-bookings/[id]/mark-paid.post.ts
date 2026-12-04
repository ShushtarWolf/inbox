import { isPaidPaymentStatus } from '#shared/bookingPayment.ts'
import { resolveDeskPaymentWrite } from '#shared/deskPaidGuard.ts'
import { assertPackagesEnabled } from '../../../../utils/packagesGate'
import { notifyPaymentPaidIfNeeded, syncPaymentToParent } from '../../../../utils/paymentSync'

/**
 * Owner desk: mark a package seat cash-paid (or flip unpaid cash).
 * Pay-link / IPG seats become PAID only via checkout verify — not this route.
 */
export default defineEventHandler(async (event) => {
  assertPackagesEnabled(event)
  const { club } = await requireOwnerClub(event, 'calendar')
  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'id required' })

  const body = await readBody<{ paid?: boolean }>(event)
  const wantPaid = body.paid !== false

  const booking = await prisma.packageBooking.findFirst({
    where: { id, package: { clubId: club.id } },
    include: { payment: true, package: { select: { id: true, clubId: true } } },
  })
  if (!booking) throw createError({ statusCode: 404, statusMessage: 'Package booking not found' })
  if (booking.status === 'CANCELLED') {
    throw createError({ statusCode: 409, statusMessage: 'PACKAGE_BOOKING_CANCELLED' })
  }

  const desk = resolveDeskPaymentWrite({
    requestedMethod: 'CASH',
    requestedPaid: wantPaid,
    previousMethod: booking.payment?.method,
    previousStatus: booking.payment?.status || booking.paymentStatus,
    gatewayRef: booking.payment?.gatewayRef,
    metadataJson: booking.payment?.metadataJson,
  })
  if (desk.error) {
    throw createError({ statusCode: desk.error.statusCode, statusMessage: desk.error.statusMessage })
  }

  const updated = await prisma.$transaction(async (tx) => {
    const nextStatus = desk.status
    const nextBookingStatus = isPaidPaymentStatus(nextStatus) ? 'CONFIRMED' : 'PENDING'
    if (booking.payment) {
      await tx.payment.update({
        where: { id: booking.payment.id },
        data: {
          method: desk.method,
          status: nextStatus,
          provider: desk.method === 'CASH' ? 'pay_at_club' : booking.payment.provider,
        },
      })
    }
    else {
      await tx.payment.create({
        data: {
          packageBookingId: booking.id,
          amount: booking.price,
          method: desk.method,
          status: nextStatus,
          provider: 'pay_at_club',
        },
      })
    }
    return tx.packageBooking.update({
      where: { id: booking.id },
      data: {
        paymentStatus: nextStatus,
        status: nextBookingStatus,
      },
      include: {
        payment: true,
        athlete: { select: { id: true, name: true, nameFamily: true, phone: true } },
      },
    })
  })

  if (updated.payment?.id && isPaidPaymentStatus(updated.payment.status)) {
    const previousStatus = booking.payment?.status || booking.paymentStatus
    await syncPaymentToParent(updated.payment.id).catch((err: unknown) => {
      console.error('[owner/package-bookings/mark-paid] syncPaymentToParent', updated.payment?.id, err)
    })
    await notifyPaymentPaidIfNeeded(updated.payment.id, previousStatus).catch((err: unknown) => {
      console.error('[owner/package-bookings/mark-paid] notifyPaymentPaidIfNeeded', updated.payment?.id, err)
    })
  }

  return updated
})
