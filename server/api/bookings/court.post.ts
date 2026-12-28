import {
  ALLOW_CASH_AT_CLUB_DISABLED,
  athletePayAtClubPaymentMetadata,
  initialAthletePayAtClubPaymentFields,
  PAY_AT_CLUB_REQUIRES_PAYMENT,
  parseAthletePayAtClubChoice,
} from '#shared/athletePayAtClub.ts'
import { initialPlatformPaymentFields, isOnlinePaymentsEnabled } from '#shared/bookingPayment.ts'
import { courtAudienceBlockReason, parseCourtAudience } from '#shared/courtAudience.ts'
import { parseGender } from '#shared/gender.ts'
import { requireOnlinePaymentsForAthlete } from '../../utils/requireOnlinePayments'
import { bookingTimeRange } from '#shared/bookingTimeRange.ts'
import { computeBookingPrice, computeListedSlotPrice } from '#shared/courtPricing.ts'
import { initialOnlineCourtHoldDisplay } from '#shared/onlinePaymentHold.ts'
import {
  clubNotifyLocation,
  clubNotifyName,
  courtNotifyName,
  notifyBookingConfirmed,
  notifyBookingPaid,
  notifyOwnerBookingConfirmed,
  ownerNotifyPhone,
  personNotifyName,
} from '../../utils/bookingNotify'
import { assertAthletePayAtClubUnderLimit } from '../../utils/athletePayAtClub'
import { userToGuestNamePair } from '#shared/userName.ts'
import {
  equipmentItemsForBookingSlot,
  equipmentNonCourtPartForSlot,
  loadEquipmentForBooking,
  parseEquipmentSelections,
  sumEquipmentPricesForSessions,
  syncBookingEquipments,
} from '../../utils/bookingTotal'
import {
  discountPaymentMetadata,
  redeemDiscountCode,
  resolveDiscountForBooking,
} from '../../utils/discountCodes'
import {
  findGiftVoucherByInput,
  giftVoucherPaymentMetadata,
  reserveGiftVoucherCode,
  resolveGiftVoucherForBooking,
} from '../../utils/giftVouchers'
import { releaseExpiredOnlinePaymentHolds } from '../../utils/onlinePaymentHold'
import { syncClubContactForBooking } from '../../utils/contactSync'
import { rethrowSlotConflict, SlotNotAvailableError } from '../../utils/prismaErrors'
import { assertSlotBookable, isSlotOpenForOccupancy } from '../../utils/reservations'
import { assertExternalBookingAllowedIfEnabled } from '../../utils/externalBookingGuard'
import { assertAthleteDidNotConfirmCash } from '../../utils/assertAthleteNoCashConfirm'
import { bookingTrackingCode } from '../../utils/receipt'
import { assertClubAcceptsTransactions } from '../../utils/listOnlyClubGate'
import { resolveMarketingLinkIdForClub } from '../../utils/clubMarketingLink'

export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  requireOnlinePaymentsForAthlete()
  const body = await readBody<{
    slotId?: string
    slotIds?: string[]
    equipmentIds?: string[]
    equipmentQuantities?: Record<string, number>
    discountCode?: string
    giftVoucherCode?: string
    payAtClub?: boolean
    marketingLinkId?: string
  }>(event)
  assertAthleteDidNotConfirmCash(body)
  const wantsPayAtClub = parseAthletePayAtClubChoice(body)

  const slotIds = [...new Set(
    (body.slotIds?.length ? body.slotIds : body.slotId ? [body.slotId] : [])
      .filter((id): id is string => Boolean(id)),
  )]
  if (!slotIds.length) throw createError({ statusCode: 400, statusMessage: 'slotId required' })

  // Free any stale unpaid online holds on these slots before availability checks.
  await releaseExpiredOnlinePaymentHolds({ slotIds })

  const slots = await prisma.slot.findMany({
    where: { id: { in: slotIds } },
    include: {
      court: {
        include: {
          club: { include: { owner: { select: { phone: true } } } },
        },
      },
      bookings: true,
    },
  })
  if (slots.length !== slotIds.length) {
    throw createError({ statusCode: 404, statusMessage: 'Slot not found' })
  }

  const clubId = slots[0]!.court.clubId
  const club = slots[0]!.court.club
  if (club.status !== 'ACTIVE') {
    throw createError({ statusCode: 404, statusMessage: 'Club not found' })
  }
  assertClubAcceptsTransactions(club)
  const clubMarketingLinkId = await resolveMarketingLinkIdForClub(event, clubId, body.marketingLinkId)
  for (const slot of slots) {
    if (slot.court.clubId !== clubId) {
      throw createError({ statusCode: 400, statusMessage: 'Slots must belong to the same club' })
    }
    if (!isSlotOpenForOccupancy(slot.displayStatus, slot)) {
      throw createError({ statusCode: 409, statusMessage: 'Slot not available' })
    }
    assertSlotBookable(slot.date, slot.startTime, { horizonDays: club.bookingHorizonDays })
  }

  // Preserve caller order for primary-slot payment grouping.
  const orderedSlots = slotIds.map((id) => slots.find((s) => s.id === id)!)

  await assertExternalBookingAllowedIfEnabled({
    club: {
      id: club.id,
      slug: club.slug,
      defaultSessionDurationMinutes: club.defaultSessionDurationMinutes,
      openHour: club.openHour,
      closeHour: club.closeHour,
    },
    slots: orderedSlots.map((slot) => ({
      courtId: slot.courtId,
      date: slot.date,
      startTime: slot.startTime,
    })),
  })

  const equipmentSelections = parseEquipmentSelections(body.equipmentIds, body.equipmentQuantities)
  const primarySlot = orderedSlots[0]!
  const equipmentSlotContexts = orderedSlots.map((slot) => ({
    date: slot.date,
    startTime: slot.startTime,
  }))
  const equipmentItems = await loadEquipmentForBooking(clubId, equipmentSelections, equipmentSlotContexts)
  if (equipmentSelections.length && equipmentItems.length !== equipmentSelections.length) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid equipment' })
  }
  const sessionCount = orderedSlots.length
  const equipmentTotal = sumEquipmentPricesForSessions(equipmentItems, sessionCount)
  const nonCourtSubtotal = equipmentTotal

  const slotAmounts = orderedSlots.map((slot) => {
    // Charge live court listing (base + bands), not a stale Slot.price snapshot.
    const listed = computeListedSlotPrice(slot.court.price, slot.startTime, slot.court.pricingJson)
    return computeBookingPrice(listed, slot.court.pricingJson, slot.date, slot.startTime)
  })
  const courtSubtotal = slotAmounts.reduce((sum, n) => sum + n, 0)
  const subtotal = courtSubtotal + nonCourtSubtotal
  const giftCodeInput = body.giftVoucherCode || body.discountCode
  let resolvedGift: Awaited<ReturnType<typeof resolveGiftVoucherForBooking>> = null
  if (giftCodeInput) {
    const giftRow = await findGiftVoucherByInput(giftCodeInput)
    if (giftRow) {
      resolvedGift = await resolveGiftVoucherForBooking({ code: giftCodeInput, subtotal })
    }
  }

  const discount = resolvedGift
    ? null
    : await resolveDiscountForBooking({
        code: body.discountCode,
        clubId,
        courtSubtotal,
        nonCourtSubtotal,
        userId: user.id,
      })
  const totalAmount = resolvedGift
    ? resolvedGift.total
    : discount
      ? discount.total
      : subtotal
  const discountAmount = discount?.discountAmount || 0
  const giftAmount = resolvedGift?.giftAmount || 0

  if (resolvedGift && wantsPayAtClub) {
    throw createError({ statusCode: 400, statusMessage: 'GIFT_VOUCHER_PAY_AT_CLUB_NOT_ALLOWED' })
  }

  if (wantsPayAtClub) {
    if (!club.allowCashAtClub) {
      throw createError({ statusCode: 400, statusMessage: ALLOW_CASH_AT_CLUB_DISABLED })
    }
    if (totalAmount <= 0) {
      throw createError({ statusCode: 400, statusMessage: PAY_AT_CLUB_REQUIRES_PAYMENT })
    }
    await assertAthletePayAtClubUnderLimit(user.id, clubId)
  }

  const dbUser = await prisma.user.findUniqueOrThrow({ where: { id: user.id } })
  const dbUserGuest = userToGuestNamePair(dbUser)
  const bookerGender = parseGender(dbUser.gender)
  for (const slot of orderedSlots) {
    const audience = parseCourtAudience((slot.court as { audience?: string }).audience) || 'MIXED'
    const block = courtAudienceBlockReason(audience, bookerGender)
    if (block === 'gender_required') {
      throw createError({ statusCode: 400, statusMessage: 'COURT_GENDER_REQUIRED' })
    }
    if (block === 'men_only') {
      throw createError({ statusCode: 403, statusMessage: 'COURT_MEN_ONLY' })
    }
    if (block === 'women_only') {
      throw createError({ statusCode: 403, statusMessage: 'COURT_WOMEN_ONLY' })
    }
  }
  const onlineEnabled = isOnlinePaymentsEnabled()
  const athletePayAtClub = wantsPayAtClub && onlineEnabled && totalAmount > 0
  const holdDisplay = athletePayAtClub
    ? { displayStatus: 'RESERVED' as const, bookingStatus: 'CONFIRMED' as const }
    : initialOnlineCourtHoldDisplay(onlineEnabled)

  let primaryBookingId = ''
  let paymentStatus = ''
  const bookingIds: string[] = []

  try {
    await prisma.$transaction(async (tx) => {
      let remainingDiscount = discountAmount
      let remainingGift = giftAmount
      for (let i = 0; i < orderedSlots.length; i++) {
        const slot = orderedSlots[i]!
        const isPrimary = i === 0
        // Online multi-slot: charge the combined total on the primary payment so one
        // gateway checkout covers the sheet total; siblings are amount 0 + linked.
        // Pay-at-club: each booking keeps its own desk amount (+ equipment on primary),
        // with percent discount applied across lines (primary first).
        const groupOnPrimary = orderedSlots.length > 1 && onlineEnabled && !athletePayAtClub
        let amount: number
        if (groupOnPrimary) {
          amount = isPrimary ? totalAmount : 0
        }
        else {
          const courtPart = slotAmounts[i]!
          const nonCourtPart = equipmentNonCourtPartForSlot(equipmentItems, i)
          if (resolvedGift) {
            const lineSubtotal = courtPart + nonCourtPart
            const giftCut = Math.min(lineSubtotal, remainingGift)
            remainingGift -= giftCut
            amount = lineSubtotal - giftCut
          }
          else {
            const cut = Math.min(courtPart, remainingDiscount)
            remainingDiscount -= cut
            amount = (courtPart - cut) + nonCourtPart
          }
        }
        const paymentFields = athletePayAtClub
          ? initialAthletePayAtClubPaymentFields(amount)
          : initialPlatformPaymentFields(amount)
        const discountMeta = isPrimary && discount
          ? discountPaymentMetadata(discount)
          : null
        const giftMeta = isPrimary && resolvedGift
          ? giftVoucherPaymentMetadata(resolvedGift)
          : null

        const claimed = await tx.slot.updateMany({
          where: { id: slot.id, displayStatus: 'FREE' },
          data: { displayStatus: holdDisplay.displayStatus },
        })
        if (claimed.count !== 1) {
          throw new SlotNotAvailableError()
        }

        const booking = await tx.booking.create({
          data: {
            slotId: slot.id,
            userId: user.id,
            guestName: dbUserGuest.guestName,
            guestFamily: dbUserGuest.guestFamily || undefined,
            guestMobile: dbUser.phone,
            paymentStatus: paymentFields.paymentStatus,
            source: 'PLATFORM',
            status: holdDisplay.bookingStatus,
            ...(clubMarketingLinkId && isPrimary ? { clubMarketingLinkId } : {}),
          },
        })
        bookingIds.push(booking.id)
        if (isPrimary) {
          primaryBookingId = booking.id
          paymentStatus = paymentFields.paymentStatus
        }

        // Online multi: store per-court sessionPrice (equipment on primary) so receipt
        // lines and cancel pro-rata do not use primary-total / sibling-0 amounts.
        const sessionPrice = groupOnPrimary
          ? slotAmounts[i]! + equipmentNonCourtPartForSlot(equipmentItems, i)
          : null
        const basePaymentMeta = {
          ...(discountMeta || {}),
          ...(giftMeta || {}),
          ...(sessionPrice !== null ? { sessionPrice } : {}),
          ...(athletePayAtClub ? athletePayAtClubPaymentMetadata() : {}),
        }
        await tx.payment.create({
          data: {
            bookingId: booking.id,
            ...paymentFields.payment,
            ...(Object.keys(basePaymentMeta).length
              ? { metadataJson: JSON.stringify(basePaymentMeta) }
              : {}),
          },
        })

        const slotEquipmentItems = equipmentItemsForBookingSlot(equipmentItems, i)
        if (slotEquipmentItems.length) {
          await syncBookingEquipments(tx, booking.id, slotEquipmentItems)
        }

        await tx.reservationEvent.create({
          data: {
            bookingId: booking.id,
            actorUserId: user.id,
            type: 'CREATED',
            metadataJson: JSON.stringify({
              source: 'platform',
              groupSize: orderedSlots.length,
              isPrimary,
              ...(discount && isPrimary
                ? { discountCode: discount.code, discountAmount: discount.discountAmount }
                : {}),
              ...(resolvedGift && isPrimary
                ? { giftVoucherCode: resolvedGift.code, giftVoucherAmount: resolvedGift.giftAmount }
                : {}),
            }),
          },
        })
      }

      if (discount?.kind === 'code') {
        await redeemDiscountCode(tx, discount.id)
      }

      if (resolvedGift && primaryBookingId) {
        const primaryPayment = await tx.payment.findUniqueOrThrow({ where: { bookingId: primaryBookingId } })
        await reserveGiftVoucherCode(tx, {
          giftVoucherId: resolvedGift.id,
          userId: user.id,
          bookingId: primaryBookingId,
          paymentId: primaryPayment.id,
        })
      }

      // Link sibling payments to primary for post-pay sync (online multi only).
      if (orderedSlots.length > 1 && onlineEnabled && primaryBookingId) {
        const siblingIds = bookingIds.slice(1)
        const primaryPayment = await tx.payment.findUniqueOrThrow({ where: { bookingId: primaryBookingId } })
        let existingMeta: Record<string, unknown> = {}
        if (primaryPayment.metadataJson) {
          try {
            existingMeta = JSON.parse(primaryPayment.metadataJson) as Record<string, unknown>
          }
          catch {
            existingMeta = {}
          }
        }
        await tx.payment.update({
          where: { bookingId: primaryBookingId },
          data: {
            metadataJson: JSON.stringify({
              ...existingMeta,
              groupPrimaryBookingId: primaryBookingId,
              groupSiblingBookingIds: siblingIds,
            }),
          },
        })
        for (const siblingId of siblingIds) {
          const siblingPayment = await tx.payment.findUniqueOrThrow({ where: { bookingId: siblingId } })
          let siblingMeta: Record<string, unknown> = {}
          if (siblingPayment.metadataJson) {
            try {
              siblingMeta = JSON.parse(siblingPayment.metadataJson) as Record<string, unknown>
            }
            catch {
              siblingMeta = {}
            }
          }
          await tx.payment.update({
            where: { bookingId: siblingId },
            data: {
              metadataJson: JSON.stringify({
                ...siblingMeta,
                coveredByBookingId: primaryBookingId,
              }),
            },
          })
        }
      }
    })
  }
  catch (error: unknown) {
    rethrowSlotConflict(error)
  }

  for (const bookingId of bookingIds) {
    await syncClubContactForBooking(bookingId)
  }

  // Owner SMS waits for PAID (notifyOwnerBookingPaid in paymentSync). Soft-holds
  // must not alert the club on unpaid create.

  // Online soft-holds wait for PAID before "رزرو تایید شد"; pay-at-club confirms now.
  if (!onlineEnabled || athletePayAtClub) {
    const groups = new Map<string, typeof orderedSlots>()
    for (const slot of orderedSlots) {
      const key = `${slot.date}|${slot.courtId}`
      const list = groups.get(key) || []
      list.push(slot)
      groups.set(key, list)
    }
    for (const group of groups.values()) {
      const range = bookingTimeRange(group)
      const notifyOpts = {
        userId: user.id,
        email: dbUser.email,
        phone: dbUser.phone,
        kind: 'court' as const,
        clubName: clubNotifyName(club),
        clubId,
        bookingId: bookingIds[orderedSlots.indexOf(group[0]!)]!,
        date: group[0]!.date,
        startTime: range.startTime,
        endTime: range.endTime,
        courtName: courtNotifyName(group[0]!.court),
        sessions: group.map((slot) => ({
          courtName: courtNotifyName(slot.court),
          date: slot.date,
          startTime: slot.startTime,
          endTime: slot.endTime,
        })),
        paymentPaid: paymentStatus === 'PAID',
        amountPaid: totalAmount,
        guestName: personNotifyName(dbUser.name, dbUser.nameFamily),
        ...clubNotifyLocation(club),
      }
      await notifyBookingConfirmed(notifyOpts)
      if (paymentStatus === 'PAID') {
        await notifyBookingPaid(notifyOpts)
      }
      else if (athletePayAtClub) {
        await notifyOwnerBookingConfirmed({
          ownerPhone: ownerNotifyPhone(club),
          clubName: clubNotifyName(club),
          clubId,
          bookingId: notifyOpts.bookingId,
          guestName: notifyOpts.guestName,
          guestPhone: dbUser.phone,
          sessions: notifyOpts.sessions,
          date: notifyOpts.date,
          startTime: notifyOpts.startTime,
          endTime: notifyOpts.endTime,
          courtName: notifyOpts.courtName,
        })
      }
    }
  }

  return {
    id: primaryBookingId,
    trackingCode: bookingTrackingCode(primaryBookingId),
    paymentStatus,
    bookingIds,
    totalAmount,
    discountAmount,
    discountCode: discount?.code || null,
    giftVoucherAmount: giftAmount || null,
    giftVoucherCode: resolvedGift?.code || null,
  }
})
