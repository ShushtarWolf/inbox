import { getPaymentsMode } from '#shared/payments.ts'
import { isOnlinePaymentsEnabled, isPaidPaymentStatus } from '#shared/bookingPayment.ts'
import { normalizeIranPhone } from '#shared/phone.ts'
import {
  calculateSessionTotal,
  equipmentLineTotal,
  loadEquipmentForBooking,
  parseEquipmentSelections,
  syncBookingEquipments,
} from '../../utils/bookingTotal'
import { ensureAthleteUserForOwnerDesk } from '../../utils/phoneAuth'
import {
  notifyBookingConfirmed,
  notifyBookingPaid,
  notifyOwnerBookingPaid,
  clubNotifyName,
  clubNotifyLocation,
  courtNotifyName,
  ownerNotifyPhone,
  personNotifyName,
} from '../../utils/bookingNotify'
import { rethrowSlotConflict, SlotNotAvailableError } from '../../utils/prismaErrors'
import { assignBookingPayPin } from '../../utils/payPin'
import { payUrlForPin } from '../../utils/receipt'
import { slotActiveBooking } from '../../utils/reservations'
import { assertCoachTimeAvailable } from '../../utils/coachTimeConflict'
import { releaseExpiredOnlinePaymentHolds } from '../../utils/onlinePaymentHold'
import { clawbackOwnerForPayment, creditOwnerForPaidPayment } from '../../utils/settlement'
import {
  resolveCourtOnlyDeskCharge,
  splitCourtAndNonCourtSubtotals,
} from '#shared/courtOnlyDiscount.ts'
import { normalizeGuestNamePair } from '#shared/guestName.ts'
import { userToGuestNamePair } from '#shared/userName.ts'
import { assertDiscountUsable, findDiscountCodeByInput } from '../../utils/discountCodes'
import { syncClubContactForBooking } from '../../utils/contactSync'
import { parsePaymentMetadata } from '#shared/cancelRefund.ts'
import { resolveDeskPaymentWrite } from '#shared/deskPaidGuard.ts'
import { carriedDeskDiscount, requestHasNoDiscount } from '#shared/deskDiscountCarry.ts'
import {
  assertDeskNotifyBatchAllowed,
  deskNotifyGroupTotals,
  deskPayLinkBatchMetaActive,
  linkDeskUnpaidOnlinePayBatch,
  resolveDeskNotifyGroupIds,
  resolveDeskPayLinkBatchIds,
  unsplitDeskPayLinkBatchPayments,
} from '../../utils/deskNotifyGroup'
import {
  currentTestSmsCapture,
  recordTestSmsSkip,
  runWithTestSmsCapture,
  testSmsTraceEnabled,
} from '../../utils/testSmsTrace'

/** Prefer normalized 09… for SMS; fall back to trimmed raw for storage. */
function resolveGuestMobile(raw?: string | null) {
  if (!raw?.trim()) return undefined
  return normalizeIranPhone(raw) || raw.trim()
}

async function deskPayLinkFields(bookingId: string, paymentStatus: string) {
  if (!isOnlinePaymentsEnabled() || paymentStatus === 'PAID') return {}
  const payPin = await assignBookingPayPin(bookingId)
  return { payPin, payUrl: payUrlForPin(payPin) }
}

async function deskNotifyGroupForBooking(opts: {
  clubId: string
  bodyIds?: string[]
  currentBookingId: string
  guestMobile?: string | null
  paymentStatus: string
  preparePayLink: boolean
}) {
  const groupIds = resolveDeskNotifyGroupIds(opts.bodyIds, opts.currentBookingId)
  if (groupIds.length > 1) {
    await assertDeskNotifyBatchAllowed(opts.clubId, groupIds, { guestMobile: opts.guestMobile })
    if (
      opts.preparePayLink
      && isOnlinePaymentsEnabled()
      && opts.paymentStatus !== 'PAID'
    ) {
      await prisma.$transaction(async (tx) => {
        await linkDeskUnpaidOnlinePayBatch(tx, groupIds)
      })
    }
  }
  return deskNotifyGroupTotals(groupIds)
}

export default defineEventHandler(async (event) => {
  const traceOn = testSmsTraceEnabled(event)
  return runWithTestSmsCapture(traceOn, async () => {
  const { club } = await requireOwnerClub(event, 'calendar')
  const body = await readBody<{
    slotId?: string
    guestName?: string
    guestFamily?: string
    guestMobile?: string
    paymentMethod?: string
    paymentStatus?: string
    comments?: string
    displayStatus?: string
    equipmentIds?: string[]
    equipmentQuantities?: Record<string, number>
    discountCode?: string
    deskDiscountPercent?: number
    complimentary?: boolean
    skipNotify?: boolean
    notifyStartTime?: string
    notifyEndTime?: string
    coachId?: string | null
    /** Multi-hour desk: all booking ids in the group (notify + pay-link SMS on last request only). */
    deskNotifyBookingIds?: string[]
  }>(event)
  if (!body.slotId) throw createError({ statusCode: 400, statusMessage: 'slotId required' })
  const guestMobile = resolveGuestMobile(body.guestMobile)
  const linkedUser = guestMobile
    ? await ensureAthleteUserForOwnerDesk(guestMobile, {
        name: body.guestName,
        nameFamily: body.guestFamily,
      })
    : null
  const guest = linkedUser?.name?.trim()
    ? userToGuestNamePair(linkedUser)
    : normalizeGuestNamePair(body.guestName, body.guestFamily)
  const linkedUserId = linkedUser?.id ?? null
  const coachIdProvided = Object.prototype.hasOwnProperty.call(body, 'coachId')

  await releaseExpiredOnlinePaymentHolds({ slotIds: [body.slotId], clubId: club.id })

  const slot = await prisma.slot.findFirst({
    where: { id: body.slotId, court: { clubId: club.id } },
    include: { bookings: { include: { payment: true, user: true } }, court: true },
  })
  if (!slot) throw createError({ statusCode: 404, statusMessage: 'Slot not found' })

  const existing = slotActiveBooking(slot)

  let resolvedCoachId: string | null | undefined
  let coachSessionPrice = 0
  if (coachIdProvided) {
    const raw = typeof body.coachId === 'string' ? body.coachId.trim() : ''
    if (!raw) {
      resolvedCoachId = null
    } else {
      const coach = await prisma.coach.findFirst({
        where: { id: raw, approvalStatus: 'APPROVED' },
        select: { id: true, sessionPrice: true },
      })
      if (!coach) throw createError({ statusCode: 400, statusMessage: 'Invalid coach' })
      resolvedCoachId = coach.id
      coachSessionPrice = coach.sessionPrice || 0
      if (existing?.coachId !== coach.id) {
        await assertCoachTimeAvailable(coach.id, slot.date, slot.startTime, prisma, slot.endTime)
      }
    }
  } else if (existing?.coachId) {
    const coach = await prisma.coach.findFirst({
      where: { id: existing.coachId, approvalStatus: 'APPROVED' },
      select: { sessionPrice: true },
    })
    coachSessionPrice = coach?.sessionPrice || 0
  }

  if (!existing) {
    if (slot.displayStatus !== 'FREE') {
      throw createError({ statusCode: 409, statusMessage: 'Slot not available' })
    }
  }

  const complimentary = body.complimentary === true
  const deskPayment = resolveDeskPaymentWrite({
    requestedMethod: body.paymentMethod,
    requestedPaid: body.paymentStatus === 'PAID',
    complimentary,
    paymentsMode: getPaymentsMode(),
    previousMethod: existing?.payment?.method || existing?.paymentMethod,
    previousStatus: existing?.payment?.status || existing?.paymentStatus,
    gatewayRef: existing?.payment?.gatewayRef,
    metadataJson: existing?.payment?.metadataJson,
  })
  if (deskPayment.error) {
    throw createError({
      statusCode: deskPayment.error.statusCode,
      statusMessage: deskPayment.error.statusMessage,
    })
  }
  const paymentMethod = deskPayment.method
  const paymentStatus = deskPayment.status
  const previousPaid = Boolean(
    existing
    && (isPaidPaymentStatus(existing.payment?.status) || isPaidPaymentStatus(existing.paymentStatus)),
  )
  const becomingPaid = paymentStatus === 'PAID' && !previousPaid
  const equipmentSelections = parseEquipmentSelections(body.equipmentIds, body.equipmentQuantities)
  const equipmentItems = await loadEquipmentForBooking(club.id, equipmentSelections, {
    date: slot.date,
    startTime: slot.startTime,
    excludeBookingId: existing?.id,
  })
  if (equipmentSelections.length && equipmentItems.length !== equipmentSelections.length) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid equipment' })
  }
  const equipmentTotal = equipmentItems.reduce((sum, item) => sum + equipmentLineTotal(item), 0)
  const chargeParts = splitCourtAndNonCourtSubtotals({
    courtPrice: slot.price,
    equipmentTotal,
    coachPrice: coachSessionPrice,
  })
  let totalAmount = calculateSessionTotal({
    courtPrice: slot.price,
    equipmentPrices: equipmentItems.map((item) => equipmentLineTotal(item)),
    coachPrice: coachSessionPrice,
  })
  const subtotalAmount = totalAmount
  let discountMeta: Record<string, unknown> | null = null
  const deskChargeFromParts = (percent: number, complimentary = false) =>
    resolveCourtOnlyDeskCharge({
      courtSubtotal: chargeParts.courtSubtotal,
      nonCourtSubtotal: chargeParts.nonCourtSubtotal,
      percent,
      complimentary,
    })
  const carried = existing && requestHasNoDiscount(body)
    ? carriedDeskDiscount(existing.payment?.metadataJson)
    : null
  if (carried?.kind === 'complimentary') {
    const charge = deskChargeFromParts(0, true)
    totalAmount = charge.amount
    discountMeta = { complimentary: true, discountAmount: charge.discountAmount }
  } else if (carried?.kind === 'code') {
    const charge = deskChargeFromParts(carried.percent)
    totalAmount = charge.amount
    discountMeta = {
      discountCode: carried.code,
      discountPercent: carried.percent,
      discountAmount: charge.discountAmount,
      subtotalBeforeDiscount: subtotalAmount,
    }
  } else if (carried?.kind === 'percent') {
    const charge = deskChargeFromParts(carried.percent)
    totalAmount = charge.amount
    discountMeta = {
      deskDiscountPercent: carried.percent,
      discountAmount: charge.discountAmount,
      subtotalBeforeDiscount: subtotalAmount,
    }
  } else if (complimentary) {
    const charge = deskChargeFromParts(0, true)
    totalAmount = charge.amount
    discountMeta = { complimentary: true, discountAmount: charge.discountAmount }
  } else if (body.discountCode) {
    const discountRow = await findDiscountCodeByInput(body.discountCode)
    if (!discountRow) throw createError({ statusCode: 400, statusMessage: 'Invalid discount code' })
    assertDiscountUsable(discountRow, club.id)
    const charge = deskChargeFromParts(discountRow.percent)
    totalAmount = charge.amount
    discountMeta = {
      discountCode: discountRow.code,
      discountPercent: discountRow.percent,
      discountAmount: charge.discountAmount,
      subtotalBeforeDiscount: subtotalAmount,
    }
  } else {
    const charge = deskChargeFromParts(Number(body.deskDiscountPercent) || 0)
    totalAmount = charge.amount
    if (charge.percent > 0) {
      discountMeta = {
        deskDiscountPercent: charge.percent,
        discountAmount: charge.discountAmount,
        subtotalBeforeDiscount: subtotalAmount,
      }
    }
  }
  const paymentMetadataJson = discountMeta ? JSON.stringify(discountMeta) : undefined
  const allowedDisplay = new Set(['RESERVED', 'TEAM', 'PENDING', 'PUBLIC'])
  const requestedDisplay = typeof body.displayStatus === 'string' ? body.displayStatus : undefined
  const displayStatus = (
    requestedDisplay && allowedDisplay.has(requestedDisplay)
      ? requestedDisplay
      : (!existing || slot.displayStatus === 'FREE' ? 'RESERVED' : slot.displayStatus)
  ) as 'RESERVED' | 'TEAM' | 'PENDING' | 'PUBLIC'
  const provider = paymentMethod === 'CASH' || getPaymentsMode() === 'pay_at_club' ? 'pay_at_club' : undefined

  const testSms = () => (currentTestSmsCapture()?.length ? { testSms: currentTestSmsCapture() } : {})

  if (existing) {
    const previousPayment = existing.payment
    const becomingUnpaid = previousPaid && paymentStatus !== 'PAID'

    if (
      becomingUnpaid
      && previousPayment
      && (previousPayment.method === 'IPG' || previousPayment.method === 'PAID')
      && isPaidPaymentStatus(previousPayment.status)
    ) {
      throw createError({
        statusCode: 409,
        statusMessage: 'Online paid bookings must be cancelled to refund',
      })
    }

    const onlinePaidLocked = Boolean(
      previousPayment
      && (previousPayment.method === 'IPG' || previousPayment.method === 'PAID')
      && isPaidPaymentStatus(previousPayment.status),
    )
    await prisma.$transaction(async (tx) => {
      if (becomingPaid && paymentMethod === 'CASH') {
        const batchIds = await resolveDeskPayLinkBatchIds(tx, existing.id)
        if (batchIds.length > 1) {
          const batchPayments = await tx.payment.findMany({
            where: { bookingId: { in: batchIds } },
            select: { metadataJson: true },
          })
          if (batchPayments.some((p) => deskPayLinkBatchMetaActive(p.metadataJson))) {
            await unsplitDeskPayLinkBatchPayments(tx, batchIds)
          }
        }
      }
      if (becomingUnpaid && previousPayment) {
        if (previousPayment.method === 'CASH' && isPaidPaymentStatus(previousPayment.status)) {
          await clawbackOwnerForPayment(previousPayment.id, tx)
          await tx.payment.update({
            where: { id: previousPayment.id },
            data: {
              status: 'PAY_AT_CLUB',
              metadataJson: JSON.stringify({
                ...parsePaymentMetadata(previousPayment.metadataJson),
                markUnpaidCash: true,
                markUnpaidAt: new Date().toISOString(),
              }),
            },
          })
        }
      }

      await tx.booking.update({
        where: { id: existing.id },
        data: {
          guestName: guest.guestName,
          guestFamily: guest.guestFamily || null,
          guestMobile,
          paymentMethod,
          comments: body.comments,
          paymentStatus,
          status: 'CONFIRMED',
          ...(linkedUserId && (!onlinePaidLocked || !existing.userId) ? { userId: linkedUserId } : {}),
          ...(coachIdProvided ? { coachId: resolvedCoachId ?? null } : {}),
        },
      })
      await syncBookingEquipments(tx, existing.id, equipmentItems)
      const currentPayment = await tx.payment.findUnique({
        where: { bookingId: existing.id },
        select: { metadataJson: true },
      })
      const mergedMetadataJson = discountMeta
        ? JSON.stringify({ ...parsePaymentMetadata(currentPayment?.metadataJson), ...discountMeta })
        : undefined
      await tx.payment.upsert({
        where: { bookingId: existing.id },
        update: {
          amount: totalAmount,
          method: paymentMethod,
          status: paymentStatus,
          ...(provider ? { provider } : {}),
          ...(mergedMetadataJson ? { metadataJson: mergedMetadataJson } : {}),
        },
        create: {
          bookingId: existing.id,
          amount: totalAmount,
          method: paymentMethod,
          status: paymentStatus,
          ...(provider ? { provider } : {}),
          ...(paymentMetadataJson ? { metadataJson: paymentMetadataJson } : {}),
        },
      })
      await tx.slot.update({
        where: { id: slot.id },
        data: { displayStatus },
      })
    })
    await syncClubContactForBooking(existing.id)

    if (becomingPaid) {
      const paidPayment = await prisma.payment.findUnique({ where: { bookingId: existing.id } })
      if (paidPayment) {
        await creditOwnerForPaidPayment(paidPayment.id, previousPaid ? 'PAID' : '')
      }
      const skipNotify = Boolean(body.skipNotify)
      if (!skipNotify) {
        const phone = existing.user?.phone || guestMobile || existing.guestMobile
        const guestName = personNotifyName(guest.guestName, guest.guestFamily)
          || existing.user?.name
          || ''
        const notifyStart = (body.notifyStartTime || slot.startTime).trim()
        const notifyEnd = (body.notifyEndTime || slot.endTime).trim()
        const group = await deskNotifyGroupForBooking({
          clubId: club.id,
          bodyIds: body.deskNotifyBookingIds,
          currentBookingId: existing.id,
          guestMobile: guestMobile || existing.guestMobile,
          paymentStatus,
          preparePayLink: false,
        })
        const amountPaid = group.amount || paidPayment?.amount || totalAmount
        const smsBookingId = group.smsBookingId || existing.id
        if (!phone) recordTestSmsSkip({ channel: 'guest', reason: 'no_phone' })
        await notifyBookingPaid({
          userId: existing.userId,
          email: existing.user?.email,
          phone,
          kind: 'court',
          clubName: clubNotifyName(club),
          clubId: club.id,
          bookingId: smsBookingId,
          date: slot.date,
          startTime: notifyStart,
          endTime: notifyEnd,
          courtName: courtNotifyName(slot.court),
          guestName,
          amountPaid,
          paymentPaid: true,
          skipGuest: !phone,
        })
        const ownerClub = await prisma.club.findUnique({
          where: { id: club.id },
          select: { phone: true, nameFa: true, nameEn: true, owner: { select: { phone: true } } },
        })
        await notifyOwnerBookingPaid({
          ownerPhone: ownerClub ? ownerNotifyPhone(ownerClub) : club.phone,
          clubName: clubNotifyName(ownerClub || club),
          clubId: club.id,
          bookingId: smsBookingId,
          date: slot.date,
          startTime: notifyStart,
          endTime: notifyEnd,
          courtName: courtNotifyName(slot.court),
          guestName,
          guestPhone: phone,
          amountPaid,
        })
      } else {
        recordTestSmsSkip({ channel: 'guest', reason: 'skipNotify' })
        recordTestSmsSkip({ channel: 'owner', reason: 'skipNotify' })
      }
    }
    const payLink = await deskPayLinkFields(existing.id, paymentStatus)
    return {
      ok: true,
      bookingId: existing.id,
      amount: totalAmount,
      paymentStatus,
      paymentMethod,
      ...payLink,
      ...testSms(),
    }
  }

  let createdBooking
  try {
    createdBooking = await prisma.$transaction(async (tx) => {
      const claimed = await tx.slot.updateMany({
        where: { id: slot.id, displayStatus: 'FREE' },
        data: { displayStatus },
      })
      if (claimed.count !== 1) {
        throw new SlotNotAvailableError()
      }
      const booking = await tx.booking.create({
        data: {
          slotId: slot.id,
          userId: linkedUserId || undefined,
          guestName: guest.guestName,
          guestFamily: guest.guestFamily || null,
          guestMobile,
          paymentMethod,
          comments: body.comments,
          source: 'CLUB',
          status: 'CONFIRMED',
          paymentStatus,
          coachId: coachIdProvided ? (resolvedCoachId ?? null) : null,
        },
      })
      await syncBookingEquipments(tx, booking.id, equipmentItems)
      await tx.payment.create({
        data: {
          bookingId: booking.id,
          amount: totalAmount,
          method: paymentMethod,
          status: paymentStatus,
          ...(provider ? { provider } : {}),
          ...(paymentMetadataJson ? { metadataJson: paymentMetadataJson } : {}),
        },
      })
      await tx.reservationEvent.create({
        data: {
          bookingId: booking.id,
          type: 'CREATED',
          metadataJson: JSON.stringify({ source: 'owner-calendar' }),
        },
      })
      return booking
    })
  } catch (error: unknown) {
    rethrowSlotConflict(error)
  }
  await syncClubContactForBooking(createdBooking.id)

  const skipNotify = Boolean(body.skipNotify)
  const notifyPhone = guestMobile || linkedUser?.phone || null
  const skipGuest = !notifyPhone
  const notifyStart = (body.notifyStartTime || slot.startTime).trim()
  const notifyEnd = (body.notifyEndTime || slot.endTime).trim()
  const guestName = personNotifyName(guest.guestName, guest.guestFamily)
  const preparePayLink = !skipNotify && paymentStatus !== 'PAID'
  const groupTotals = await deskNotifyGroupForBooking({
    clubId: club.id,
    bodyIds: body.deskNotifyBookingIds,
    currentBookingId: createdBooking.id,
    guestMobile,
    paymentStatus,
    preparePayLink,
  })
  const payBookingId = groupTotals.payBookingId || createdBooking.id
  const payLink = await deskPayLinkFields(payBookingId, paymentStatus)

  let payLinkSmsSent = false
  if (skipNotify) {
    recordTestSmsSkip({ channel: 'guest', reason: 'skipNotify' })
    recordTestSmsSkip({ channel: 'owner', reason: 'skipNotify' })
  } else {
    const notifyBase = {
      userId: linkedUserId || undefined,
      phone: notifyPhone,
      kind: 'court' as const,
      clubName: clubNotifyName(club),
      clubId: club.id,
      bookingId: groupTotals.smsBookingId || createdBooking.id,
      date: slot.date,
      startTime: notifyStart,
      endTime: notifyEnd,
      courtName: courtNotifyName(slot.court),
      sessions: [{
        courtName: courtNotifyName(slot.court),
        date: slot.date,
        startTime: notifyStart,
        endTime: notifyEnd,
      }],
      paymentPaid: paymentStatus === 'PAID',
      guestName,
      amountPaid: groupTotals.amount || totalAmount,
      skipGuest,
      payPin: payLink.payPin,
      payUrl: payLink.payUrl,
      ...clubNotifyLocation(club),
    }
    if (skipGuest) recordTestSmsSkip({ channel: 'guest', reason: 'no_phone' })
    const confirmResult = await notifyBookingConfirmed(notifyBase)
    payLinkSmsSent = Boolean(confirmResult?.payLinkSmsSent)
    if (paymentStatus === 'PAID') {
      await notifyBookingPaid(notifyBase)
      const ownerClub = await prisma.club.findUnique({
        where: { id: club.id },
        select: { phone: true, nameFa: true, nameEn: true, owner: { select: { phone: true } } },
      })
      await notifyOwnerBookingPaid({
        ownerPhone: ownerClub ? ownerNotifyPhone(ownerClub) : club.phone,
        clubName: clubNotifyName(ownerClub || club),
        clubId: club.id,
        bookingId: groupTotals.smsBookingId || createdBooking.id,
        date: slot.date,
        startTime: notifyStart,
        endTime: notifyEnd,
        courtName: courtNotifyName(slot.court),
        guestName,
        guestPhone: notifyPhone,
        amountPaid: groupTotals.amount || totalAmount,
      })
    }
  }

  if (paymentStatus === 'PAID') {
    const paidPayment = await prisma.payment.findUnique({ where: { bookingId: createdBooking.id } })
    if (paidPayment) {
      await creditOwnerForPaidPayment(paidPayment.id, '')
    }
  }

  const guestPayLinkSmsAttempted = Boolean(
    !skipNotify
    && !skipGuest
    && paymentStatus !== 'PAID'
    && payLink.payPin,
  )
  const guestPayLinkSmsAutoSent = Boolean(guestPayLinkSmsAttempted && payLinkSmsSent)

  return {
    ok: true,
    bookingId: createdBooking.id,
    amount: totalAmount,
    paymentStatus,
    paymentMethod,
    guestPayLinkSmsAttempted,
    guestPayLinkSmsAutoSent,
    ...payLink,
    ...testSms(),
  }
  })
})