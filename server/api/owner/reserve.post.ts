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
import { activeSlotBooking } from '../../utils/reservations'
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
import { deleteStaleCancelledBooking } from '../../utils/staleBooking'
import { parsePaymentMetadata } from '#shared/cancelRefund.ts'
import { resolveDeskPaymentWrite } from '#shared/deskPaidGuard.ts'
import { carriedDeskDiscount, requestHasNoDiscount } from '#shared/deskDiscountCarry.ts'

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

export default defineEventHandler(async (event) => {
  // Cash confirm is owner-desk only: club OWNER, or staff with the calendar
  // permission (FRONT_DESK, MANAGER, and COACH have it by default; ANALYST does not).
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
    /** Desk session type: set/clear coach; omit to leave existing booking coach unchanged. */
    coachId?: string | null
  }>(event)
  if (!body.slotId) throw createError({ statusCode: 400, statusMessage: 'slotId required' })
  const guestMobile = resolveGuestMobile(body.guestMobile)
  const linkedUser = guestMobile
    ? await ensureAthleteUserForOwnerDesk(guestMobile, {
        name: body.guestName,
        nameFamily: body.guestFamily,
      })
    : null
  // Registered account name wins over desk typos for the same phone.
  const guest = linkedUser?.name?.trim()
    ? userToGuestNamePair(linkedUser)
    : normalizeGuestNamePair(body.guestName, body.guestFamily)
  const linkedUserId = linkedUser?.id ?? null
  const coachIdProvided = Object.prototype.hasOwnProperty.call(body, 'coachId')

  await releaseExpiredOnlinePaymentHolds({ slotIds: [body.slotId], clubId: club.id })

  const slot = await prisma.slot.findFirst({
    where: { id: body.slotId, court: { clubId: club.id } },
    include: { booking: { include: { payment: true, user: true } }, court: true },
  })
  if (!slot) throw createError({ statusCode: 404, statusMessage: 'Slot not found' })

  const staleCancelled = slot.booking?.status === 'CANCELLED' ? slot.booking : null
  const existing = activeSlotBooking(slot.booking)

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
      // Re-saving a booking that already carries this coach must not conflict with itself.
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
    // Desk create: only FREE slots — never silently overwrite BLOCKED/RESERVED/etc.
    // Owners may book elapsed hours for walk-in / backfill; athletes still hit assertSlotBookable.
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
  // Re-save of an existing booking (mark paid/unpaid, equipment, edit) sends no discount:
  // keep the one already on the payment instead of resetting to the full list price.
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
  // FREE is truthy — never keep FREE when creating/updating a desk booking unless explicitly set.
  const allowedDisplay = new Set(['RESERVED', 'TEAM', 'PENDING', 'PUBLIC'])
  const requestedDisplay = typeof body.displayStatus === 'string' ? body.displayStatus : undefined
  const displayStatus = (
    requestedDisplay && allowedDisplay.has(requestedDisplay)
      ? requestedDisplay
      : (!existing || slot.displayStatus === 'FREE' ? 'RESERVED' : slot.displayStatus)
  ) as 'RESERVED' | 'TEAM' | 'PENDING' | 'PUBLIC'
  const provider = paymentMethod === 'CASH' || getPaymentsMode() === 'pay_at_club' ? 'pay_at_club' : undefined

  if (existing) {
    const previousPayment = existing.payment
    const becomingUnpaid = previousPaid && paymentStatus !== 'PAID'

    // Online IPG / wallet PAID must cancel (gateway reverse / wallet refund) — desk mark-unpaid drops float.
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
      if (becomingUnpaid && previousPayment) {
        // CASH desk flip only — mark till unmatched; no float to claw unless a ledger row exists.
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
          // Attach to athlete when desk phone matches a registered user; never clear an existing link.
          // Never re-point a booking that was paid online / from a wallet: the refund on cancel
          // must go back to the account that paid, not to whoever owns the newly typed phone.
          ...(linkedUserId && (!onlinePaidLocked || !existing.userId) ? { userId: linkedUserId } : {}),
          ...(coachIdProvided ? { coachId: resolvedCoachId ?? null } : {}),
        },
      })
      await syncBookingEquipments(tx, existing.id, equipmentItems)
      // Merge discount fields into the row's current metadata (refund / mark-unpaid flags survive).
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
      // Multi-hour desk mark-paid: client sends skipNotify on all but the last hour
      // so guest/owner get one SMS covering the full range (not N hangs).
      const skipNotify = Boolean(body.skipNotify)
      if (!skipNotify) {
        const phone = existing.user?.phone || guestMobile || existing.guestMobile
        const guestName = personNotifyName(guest.guestName, guest.guestFamily)
          || existing.user?.name
          || ''
        const amountPaid = paidPayment?.amount ?? totalAmount
        const notifyStart = (body.notifyStartTime || slot.startTime).trim()
        const notifyEnd = (body.notifyEndTime || slot.endTime).trim()
        await notifyBookingPaid({
          userId: existing.userId,
          email: existing.user?.email,
          phone,
          kind: 'court',
          clubName: clubNotifyName(club),
          clubId: club.id,
          bookingId: existing.id,
          date: slot.date,
          startTime: notifyStart,
          endTime: notifyEnd,
          courtName: courtNotifyName(slot.court),
          guestName,
          amountPaid,
          paymentPaid: true,
          skipGuest: true,
        })
        const ownerClub = await prisma.club.findUnique({
          where: { id: club.id },
          select: { phone: true, nameFa: true, nameEn: true, owner: { select: { phone: true } } },
        })
        await notifyOwnerBookingPaid({
          ownerPhone: ownerClub ? ownerNotifyPhone(ownerClub) : club.phone,
          clubName: clubNotifyName(ownerClub || club),
          clubId: club.id,
          bookingId: existing.id,
          date: slot.date,
          startTime: notifyStart,
          endTime: notifyEnd,
          courtName: courtNotifyName(slot.court),
          guestName,
          guestPhone: phone,
          amountPaid,
        })
      }
    }
  } else {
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
        // Unique Booking.slotId: remove cancelled row (payment detached, not cascaded) before the new desk booking.
        if (staleCancelled) {
          await deleteStaleCancelledBooking(tx, staleCancelled.id)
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

    const phone = guestMobile || null
    const guestName = personNotifyName(guest.guestName, guest.guestFamily)
    const notifyStart = (body.notifyStartTime || slot.startTime).trim()
    const notifyEnd = (body.notifyEndTime || slot.endTime).trim()
    // Desk bookings: club-side SMS only — never the receipt guest mobile.
    const skipGuest = true
    const payLink = await deskPayLinkFields(createdBooking.id, paymentStatus)
    const notifyBase = {
      userId: linkedUserId || undefined,
      phone,
      kind: 'court' as const,
      clubName: clubNotifyName(club),
      clubId: club.id,
      bookingId: createdBooking.id,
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
      amountPaid: totalAmount,
      skipGuest,
      payPin: payLink.payPin,
      payUrl: payLink.payUrl,
      ...clubNotifyLocation(club),
    }
    await notifyBookingConfirmed(notifyBase)
    if (paymentStatus === 'PAID') {
      const paidPayment = await prisma.payment.findUnique({ where: { bookingId: createdBooking.id } })
      if (paidPayment) {
        await creditOwnerForPaidPayment(paidPayment.id, '')
      }
      await notifyBookingPaid(notifyBase)
    }

    if (paymentStatus === 'PAID') {
      const paidPayment = await prisma.payment.findUnique({ where: { bookingId: createdBooking.id } })
      const ownerClub = await prisma.club.findUnique({
        where: { id: club.id },
        select: { phone: true, nameFa: true, nameEn: true, owner: { select: { phone: true } } },
      })
      await notifyOwnerBookingPaid({
        ownerPhone: ownerClub ? ownerNotifyPhone(ownerClub) : club.phone,
        clubName: clubNotifyName(ownerClub || club),
        clubId: club.id,
        bookingId: createdBooking.id,
        date: slot.date,
        startTime: notifyStart,
        endTime: notifyEnd,
        courtName: courtNotifyName(slot.court),
        guestName,
        guestPhone: phone,
        amountPaid: paidPayment?.amount ?? totalAmount,
      })
    }
    return {
      ok: true,
      bookingId: createdBooking.id,
      amount: totalAmount,
      paymentStatus,
      paymentMethod,
      ...payLink,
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
  }
})
