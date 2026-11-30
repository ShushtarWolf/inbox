import { assertPackagesEnabled } from '../../utils/packagesGate'
import { signReceiptToken } from '#shared/receiptToken.ts'
import { bookPackageSeat, expandPackageSessions } from '../../utils/packages'
import {
  clubNotifyLocation,
  clubNotifyName,
  courtNotifyName,
  notifyBookingConfirmed,
  personNotifyName,
} from '../../utils/bookingNotify'
import { requireOnlinePaymentsForAthlete } from '../../utils/requireOnlinePayments'
import { receiptSigningSecret } from '../../utils/receipt'

export default defineEventHandler(async (event) => {
  assertPackagesEnabled(event)
  const user = await requireUser(event)
  requireOnlinePaymentsForAthlete()
  const body = await readBody<{ packageId?: string; days?: string[]; times?: string[] }>(event)
  if (!body.packageId) {
    throw createError({ statusCode: 400, statusMessage: 'packageId required' })
  }

  const booking = await bookPackageSeat({
    packageId: body.packageId,
    athleteId: user.id,
    days: body.days,
    times: body.times,
  })

  const pkg = await prisma.packageDraft.findUnique({
    where: { id: body.packageId },
    include: {
      club: true,
      court: true,
    },
  })
  const athlete = await prisma.user.findUnique({ where: { id: user.id } })
  if (pkg) {
    // The seat is booked on the package's stored schedule (bookPackageSeat ignores body days/times),
    // so the confirmation must describe that schedule, not whatever the client sent.
    const days = pkg.daysJson ? (JSON.parse(pkg.daysJson) as string[]) : []
    const duration = pkg.club.defaultSessionDurationMinutes || 60
    const sessions = (pkg.startDate && pkg.finishDate)
      ? expandPackageSessions({
          startDate: pkg.startDate,
          finishDate: pkg.finishDate,
          days,
          timesJson: pkg.timesJson,
          daysJson: pkg.daysJson,
        }, duration)
      : []
    const first = sessions[0]
    const last = sessions[sessions.length - 1]
    const courtLabel = pkg.court ? courtNotifyName(pkg.court) : ''
    const guestName = personNotifyName(athlete?.name, athlete?.nameFamily)

    await notifyBookingConfirmed({
      userId: user.id,
      email: athlete?.email,
      phone: athlete?.phone,
      kind: 'package',
      clubName: clubNotifyName(pkg.club),
      clubId: pkg.clubId,
      bookingId: booking.id,
      packageName: pkg.title,
      courtName: courtLabel,
      courtNumber: courtLabel,
      date: pkg.startDate || '',
      finishDate: pkg.finishDate || '',
      startTime: first?.startTime || '',
      endTime: first?.endTime || last?.endTime || '',
      sessionCount: sessions.length || null,
      sessions: sessions.map((s) => ({
        courtName: courtLabel || pkg.title,
        date: s.date,
        startTime: s.startTime,
        endTime: s.endTime,
      })),
      paymentPaid: false,
      guestName,
      // Public payment-return receipts use typed signed tokens; this notification omits the link.
      receiptUrl: '',
      ...clubNotifyLocation(pkg.club),
    })
    // Owner SMS waits for PAID (notifyOwnerBookingPaid in paymentSync).
  }

  return {
    ...booking,
    receiptToken: signReceiptToken(`packageBooking:${booking.id}`, receiptSigningSecret()),
  }
})
