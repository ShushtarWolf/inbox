import { initialPlatformPaymentFields } from '#shared/bookingPayment.ts'
import { signReceiptToken } from '#shared/receiptToken.ts'
import {
  clubNotifyLocation,
  clubNotifyName,
  notifyBookingConfirmed,
  personNotifyName,
} from '../../utils/bookingNotify'
import { assertCoachApproved, findCoachByIdOrSlug } from '../../utils/coaches'
import { isUniqueConstraintError } from '../../utils/prismaErrors'
import { requireOnlinePaymentsForAthlete } from '../../utils/requireOnlinePayments'
import { assertAthleteDidNotConfirmCash } from '../../utils/assertAthleteNoCashConfirm'
import { addOneHour, canManageReservation, assertSlotBookable } from '../../utils/reservations'
import { assertCoachTimeAvailable, findCoachAvailabilityForSession } from '../../utils/coachTimeConflict'
import { receiptSigningSecret } from '../../utils/receipt'
import { assertClubAcceptsTransactions } from '../../utils/listOnlyClubGate'

export default defineEventHandler(async (event) => {
  assertCoachProductEnabled(event)
  const user = await requireUser(event)
  requireOnlinePaymentsForAthlete()
  const body = await readBody<{ coachId?: string; date?: string; startTime?: string }>(event)
  assertAthleteDidNotConfirmCash(body)
  if (!body.coachId || !body.date || !body.startTime) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid input' })
  }

  const coachRecord = await findCoachByIdOrSlug(body.coachId)
  if (!coachRecord) throw createError({ statusCode: 404, statusMessage: 'Coach not found' })
  assertCoachApproved(coachRecord)

  const coach = await prisma.coach.findUnique({
    where: { id: coachRecord.id },
    include: { availability: true, club: true },
  })
  if (!coach) throw createError({ statusCode: 404, statusMessage: 'Coach not found' })
  if (!coach.isBookable) throw createError({ statusCode: 409, statusMessage: 'Coach is not bookable' })
  if (coach.club) assertClubAcceptsTransactions(coach.club)

  const dayOfWeek = new Date(`${body.date}T00:00:00`).getDay()
  const sessionEnd = addOneHour(body.startTime!)
  const availability = findCoachAvailabilityForSession(
    coach.availability,
    dayOfWeek,
    body.startTime!,
    sessionEnd,
  )
  if (!availability) {
    throw createError({ statusCode: 409, statusMessage: 'Coach is not available at this time' })
  }
  assertSlotBookable(body.date, body.startTime, { horizonDays: coach.club?.bookingHorizonDays })
  if (!canManageReservation(body.date, body.startTime, coach.club?.rescheduleWindowHours ?? 24)) {
    throw createError({ statusCode: 409, statusMessage: 'BOOKING_TOO_SOON' })
  }
  const paymentFields = initialPlatformPaymentFields(coach.sessionPrice)
  let session
  try {
    session = await prisma.$transaction(async (tx) => {
      await assertCoachTimeAvailable(coach.id, body.date, body.startTime, tx, sessionEnd)
      const created = await tx.coachSession.create({
        data: {
          coachId: coach.id,
          athleteId: user.id,
          date: body.date,
          startTime: body.startTime,
          endTime: sessionEnd,
          price: coach.sessionPrice,
          paymentStatus: paymentFields.paymentStatus,
        },
      })
      await tx.payment.create({
        data: {
          coachSessionId: created.id,
          ...paymentFields.payment,
        },
      })
      await tx.reservationEvent.create({
        data: {
          coachSessionId: created.id,
          actorUserId: user.id,
          type: 'CREATED',
          metadataJson: JSON.stringify({ source: 'coach-booking' }),
        },
      })
      return created
    })
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw createError({ statusCode: 409, statusMessage: 'This session time is already booked' })
    }
    throw err
  }

  const athlete = await prisma.user.findUnique({ where: { id: user.id } })
  const endTime = addOneHour(body.startTime)
  await notifyBookingConfirmed({
    userId: user.id,
    email: athlete?.email,
    phone: athlete?.phone,
    kind: 'coach',
    clubName: clubNotifyName(coach.club || { nameFa: coach.nameFa, nameEn: coach.nameEn }),
    clubId: coach.clubId || undefined,
    bookingId: session.id,
    date: body.date,
    startTime: body.startTime,
    endTime,
    paymentPaid: false,
    guestName: personNotifyName(athlete?.name, athlete?.nameFamily),
    ...(coach.club ? clubNotifyLocation(coach.club) : {}),
  })
  // Owner SMS waits for PAID (notifyOwnerBookingPaid in paymentSync).

  return {
    ...session,
    receiptToken: signReceiptToken(`coachSession:${session.id}`, receiptSigningSecret()),
  }
})
