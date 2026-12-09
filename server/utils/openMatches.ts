import { randomBytes } from 'node:crypto'
import type { OpenMatch, OpenMatchPaymentMode, Prisma } from '@prisma/client'
import { createError } from 'h3'
import { initialPlatformPaymentFields, isOnlinePaymentsEnabled } from '#shared/bookingPayment.ts'
import { computeBookingPrice, computeListedSlotPrice } from '#shared/courtPricing.ts'
import { parseCourtAudience, courtAudienceBlockReason } from '#shared/courtAudience.ts'
import { parseGender } from '#shared/gender.ts'
import {
  assertOpenMatchFillCutoffAllowsCreate,
  assertOpenMatchJoinAllowed,
  computeOpenMatchFillCutoffAt,
  computeShareForParticipant,
  defaultMaxPlayersForSportSlug,
  isOpenMatchEnabled,
  isOpenMatchSplitEnabled,
  nextOpenMatchSeatIndex,
  openMatchJoinIdempotencyKey,
  openMatchSettlementIdempotencyKey,
  splitSlotPriceToman,
} from '#shared/openMatch.ts'
import { minutesUntilSlotStart } from '#shared/localDate.ts'
import { userToGuestNamePair } from '#shared/userName.ts'
import { assertSlotBookable } from './reservations'
import { assertExternalBookingAllowedIfEnabled } from './externalBookingGuard'
import { deleteStaleCancelledBooking } from './staleBooking'
import { rethrowSlotConflict, SlotNotAvailableError } from './prismaErrors'
import { parsePaymentMetadata } from '#shared/cancelRefund.ts'
import { shouldPreserveUnsettledCapture } from '#shared/paymentInFlight.ts'
import { cancelCourtBooking } from './cancellations'
import { refundPaymentForCancellation } from './refunds'
import { clawbackOwnerForPayment, settleOpenMatchOnConfirm } from './settlement'
import { readUserSkillForSport } from './skillRating'
import { applyPostMatchSkillUpdates } from './skillRating'
import { assertClubAcceptsTransactions } from './listOnlyClubGate'
import {
  assertOpenMatchClubAllowed,
  openMatchClubAllowlist,
  openMatchClubPrismaFilter,
} from './openMatchClubGate'
import { createInAppNotification } from './notify'
import { prisma } from './prisma'
import { releaseSplitWalletDebit } from './splitPayWallet'

type DbClient = Prisma.TransactionClient | typeof prisma

export { isOpenMatchEnabled, isOpenMatchSplitEnabled }

/** Fail unpaid open-match share so a late IPG capture cannot charge after leave/cancel. */
export async function abandonOpenMatchUnpaidShare(
  paymentId: string,
  reason: string,
  db: DbClient = prisma,
): Promise<{ abandoned: boolean }> {
  const payment = await db.payment.findUnique({ where: { id: paymentId } })
  if (!payment || payment.purpose !== 'open_match') return { abandoned: false }
  if (payment.status === 'PAID' || payment.status === 'REFUNDED' || payment.status === 'SUPERSEDED') {
    return { abandoned: false }
  }
  if (shouldPreserveUnsettledCapture(payment)) return { abandoned: false }

  const meta = parsePaymentMetadata(payment.metadataJson)
  const claimed = await db.payment.updateMany({
    where: {
      id: payment.id,
      status: { in: ['PENDING_ONLINE', 'FAILED', 'PAY_AT_CLUB', 'PENDING_AT_CLUB'] },
    },
    data: {
      status: 'FAILED',
      metadataJson: JSON.stringify({
        ...meta,
        failReason: reason,
        openMatchShareAbandonedAt: new Date().toISOString(),
      }),
    },
  })
  if (claimed.count !== 1) return { abandoned: false }
  await releaseSplitWalletDebit(payment.id, db)
  await db.openMatchParticipant.updateMany({
    where: { paymentId: payment.id },
    data: { paymentId: null },
  })
  return { abandoned: true }
}

function assertProductEnabled() {
  if (!isOpenMatchEnabled()) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }
}

function assertSplitAllowed(paymentMode: OpenMatchPaymentMode) {
  if (paymentMode === 'SPLIT_ONLINE' && !isOpenMatchSplitEnabled()) {
    throw createError({ statusCode: 403, statusMessage: 'OPEN_MATCH_SPLIT_DISABLED' })
  }
}

async function slotTotalForOpenMatch(slot: {
  price: number
  startTime: string
  date: string
  court: { price: number, pricingJson: string | null }
}) {
  const listed = computeListedSlotPrice(slot.court.price, slot.startTime, slot.court.pricingJson)
  return computeBookingPrice(listed, slot.court.pricingJson, slot.date, slot.startTime)
}

export async function createOpenMatch(opts: {
  hostUserId: string
  slotId: string
  paymentMode: OpenMatchPaymentMode
  matchType: 'FRIENDLY' | 'COMPETITIVE'
  maxPlayers?: number
  minPlayers?: number
  minLevel?: number | null
  maxLevel?: number | null
  note?: string | null
  /** Existing paid/held booking owned by host (HOST_PAYS from calendar). */
  bookingId?: string | null
}) {
  assertProductEnabled()
  assertSplitAllowed(opts.paymentMode)
  requireOnlinePaymentsForHost(opts.paymentMode)

  const host = await prisma.user.findUniqueOrThrow({ where: { id: opts.hostUserId } })
  const hostGender = parseGender(host.gender)

  const slot = await prisma.slot.findFirst({
    where: { id: opts.slotId },
    include: {
      court: { include: { club: true, sport: true } },
      booking: true,
      openMatch: true,
    },
  })
  if (!slot) throw createError({ statusCode: 404, statusMessage: 'Slot not found' })
  if (slot.openMatch) throw createError({ statusCode: 409, statusMessage: 'OPEN_MATCH_EXISTS' })

  const club = slot.court.club
  if (club.status !== 'ACTIVE') throw createError({ statusCode: 404, statusMessage: 'Club not found' })
  assertClubAcceptsTransactions(club)
  assertOpenMatchClubAllowed({ id: club.id, slug: club.slug })

  const audience = parseCourtAudience(slot.court.audience)
  const audienceBlock = courtAudienceBlockReason(audience, hostGender)
  if (audienceBlock) {
    throw createError({ statusCode: 403, statusMessage: audienceBlock.toUpperCase() })
  }

  assertSlotBookable(slot.date, slot.startTime, { horizonDays: club.bookingHorizonDays })

  await assertExternalBookingAllowedIfEnabled({
    club: {
      id: club.id,
      slug: club.slug,
      defaultSessionDurationMinutes: club.defaultSessionDurationMinutes,
      openHour: club.openHour,
      closeHour: club.closeHour,
    },
    slots: [{
      courtId: slot.courtId,
      date: slot.date,
      startTime: slot.startTime,
    }],
  })

  const maxPlayers = Math.max(
    2,
    Math.min(
      opts.maxPlayers || defaultMaxPlayersForSportSlug(slot.court.sport.slug),
      8,
    ),
  )
  // Full roster before confirm (HOST_PAYS and SPLIT) — join stays open until maxPlayers.
  const minPlayers = maxPlayers

  const fillBlock = assertOpenMatchFillCutoffAllowsCreate({
    slotDate: slot.date,
    startTime: slot.startTime,
    paymentMode: opts.paymentMode,
  })
  if (fillBlock) {
    throw createError({ statusCode: 409, statusMessage: fillBlock })
  }

  const slotTotalPrice = await slotTotalForOpenMatch(slot)
  const fillCutoffAt = computeOpenMatchFillCutoffAt(
    slot.date,
    slot.startTime,
    opts.paymentMode,
  )

  try {
    return await prisma.$transaction(async (tx) => {
      let bookingId = opts.bookingId || ''
      if (opts.bookingId) {
        const booking = await tx.booking.findFirst({
          where: { id: opts.bookingId, userId: opts.hostUserId, slotId: slot.id },
          include: { payment: true, openMatch: true },
        })
        if (!booking) throw createError({ statusCode: 404, statusMessage: 'Booking not found' })
        if (booking.openMatch) throw createError({ statusCode: 409, statusMessage: 'OPEN_MATCH_EXISTS' })
        if (opts.paymentMode !== 'HOST_PAYS') {
          throw createError({ statusCode: 400, statusMessage: 'BOOKING_LINK_HOST_PAYS_ONLY' })
        }
        bookingId = booking.id
      } else {
        const staleCancelledBooking = slot.displayStatus === 'FREE' && slot.booking?.status === 'CANCELLED'
          ? slot.booking
          : null
        if (slot.displayStatus !== 'FREE' || (slot.booking && !staleCancelledBooking)) {
          throw new SlotNotAvailableError()
        }

        const claimed = await tx.slot.updateMany({
          where: { id: slot.id, displayStatus: 'FREE' },
          data: { displayStatus: 'PUBLIC' },
        })
        if (claimed.count !== 1) throw new SlotNotAvailableError()
        if (staleCancelledBooking) await deleteStaleCancelledBooking(tx, staleCancelledBooking.id)

        const guest = userToGuestNamePair(host)
        const paymentFields = opts.paymentMode === 'HOST_PAYS'
          ? initialPlatformPaymentFields(slotTotalPrice)
          : initialPlatformPaymentFields(0)

        const booking = await tx.booking.create({
          data: {
            slotId: slot.id,
            userId: opts.hostUserId,
            guestName: guest.guestName,
            guestFamily: guest.guestFamily || undefined,
            guestMobile: host.phone,
            paymentStatus: opts.paymentMode === 'HOST_PAYS' ? paymentFields.paymentStatus : 'PENDING_ONLINE',
            status: 'CONFIRMED',
            source: 'PLATFORM',
            comments: opts.note || undefined,
          },
        })
        bookingId = booking.id

        if (opts.paymentMode === 'HOST_PAYS') {
          await tx.payment.create({
            data: {
              bookingId: booking.id,
              userId: opts.hostUserId,
              ...paymentFields.payment,
              metadataJson: JSON.stringify({ openMatchHost: true }),
            },
          })
        }
      }

      const openMatch = await tx.openMatch.create({
        data: {
          hostUserId: opts.hostUserId,
          clubId: club.id,
          courtId: slot.courtId,
          sportId: slot.court.sportId,
          slotId: slot.id,
          bookingId,
          paymentMode: opts.paymentMode,
          matchType: opts.matchType,
          maxPlayers,
          minPlayers,
          minLevel: opts.minLevel ?? undefined,
          maxLevel: opts.maxLevel ?? undefined,
          slotTotalPrice,
          note: opts.note || undefined,
          fillCutoffAt,
        },
      })

      const hostShare = opts.paymentMode === 'SPLIT_ONLINE'
        ? computeShareForParticipant(slotTotalPrice, maxPlayers, 0)
        : 0

      const hostParticipant = await tx.openMatchParticipant.create({
        data: {
          openMatchId: openMatch.id,
          userId: opts.hostUserId,
          isHost: true,
          shareAmount: hostShare,
        },
      })

      let hostPaymentId: string | null = null
      if (opts.paymentMode === 'SPLIT_ONLINE' && hostShare > 0) {
        const platformFields = initialPlatformPaymentFields(hostShare)
        const idempotencyKey = openMatchJoinIdempotencyKey(
          openMatch.id,
          opts.hostUserId,
          hostParticipant.id,
          randomBytes(8).toString('hex'),
        )
        const hostPayment = await tx.payment.create({
          data: {
            userId: opts.hostUserId,
            purpose: 'open_match',
            idempotencyKey,
            ...platformFields.payment,
            metadataJson: JSON.stringify({
              openMatchId: openMatch.id,
              openMatchParticipantId: hostParticipant.id,
              shareAmount: hostShare,
              slotTotalPrice,
              hostShare: true,
            }),
          },
        })
        await tx.openMatchParticipant.update({
          where: { id: hostParticipant.id },
          data: { paymentId: hostPayment.id },
        })
        hostPaymentId = hostPayment.id
      }

      return {
        openMatch,
        bookingId,
        hostShare,
        hostParticipantId: hostParticipant.id,
        hostPaymentId,
      }
    })
  } catch (err) {
    rethrowSlotConflict(err)
    throw err
  }
}

function requireOnlinePaymentsForHost(mode: OpenMatchPaymentMode) {
  if (mode === 'SPLIT_ONLINE' && !isOnlinePaymentsEnabled()) {
    throw createError({ statusCode: 503, statusMessage: 'ONLINE_PAYMENTS_REQUIRED' })
  }
}

export async function listOpenMatches(filters: {
  sportId?: string
  clubId?: string
  city?: string
  paymentMode?: OpenMatchPaymentMode
  dateFrom?: string
  dateTo?: string
  viewerUserId?: string
}) {
  assertProductEnabled()
  // CONFIRMED only when still joinable (below max) — with minPlayers=maxPlayers, CONFIRMED means full.
  const where: Prisma.OpenMatchWhereInput = {
    status: { in: ['OPEN', 'FULL'] },
    fillCutoffAt: { gt: new Date() },
  }
  if (filters.sportId) where.sportId = filters.sportId
  if (filters.clubId) where.clubId = filters.clubId
  if (filters.paymentMode) where.paymentMode = filters.paymentMode
  const clubAllowlistFilter = openMatchClubPrismaFilter(openMatchClubAllowlist())
  const clubNested: Prisma.ClubWhereInput = {
    ...(clubAllowlistFilter ?? {}),
    ...(filters.city ? { city: filters.city } : {}),
  }
  if (Object.keys(clubNested).length > 0) where.club = clubNested
  if (filters.dateFrom || filters.dateTo) {
    where.slot = {
      date: {
        ...(filters.dateFrom ? { gte: filters.dateFrom } : {}),
        ...(filters.dateTo ? { lte: filters.dateTo } : {}),
      },
    }
  }

  const rows = await prisma.openMatch.findMany({
    where,
    include: {
      club: { select: { id: true, slug: true, nameFa: true, nameEn: true, city: true } },
      court: { select: { id: true, nameFa: true, nameEn: true, audience: true } },
      sport: { select: { id: true, slug: true, nameFa: true, nameEn: true, icon: true } },
      slot: { select: { date: true, startTime: true, endTime: true } },
      participants: {
        where: { status: 'JOINED' },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              nameFamily: true,
              avatarUrl: true,
            },
          },
        },
      },
    },
    orderBy: [{ slot: { date: 'asc' } }, { slot: { startTime: 'asc' } }],
    take: 100,
  })

  let viewerSkills = new Map<string, number | null>()
  let viewerGender: string | null = null
  if (filters.viewerUserId) {
    const [skills, viewer] = await Promise.all([
      prisma.userSportSkillRating.findMany({
        where: { userId: filters.viewerUserId },
        select: { sportId: true, rating: true },
      }),
      prisma.user.findUnique({
        where: { id: filters.viewerUserId },
        select: { gender: true },
      }),
    ])
    viewerSkills = new Map(skills.map((s) => [s.sportId, s.rating]))
    viewerGender = viewer?.gender ?? null
  }

  return rows
    .map((row) => {
      const joined = row.participants.length
      const shares = splitSlotPriceToman(row.slotTotalPrice, row.maxPlayers)
      const pricePerPlayer = shares[0] ?? 0
      const viewerRating = viewerSkills.get(row.sportId) ?? null
      return {
        id: row.id,
        status: row.status,
        paymentMode: row.paymentMode,
        matchType: row.matchType,
        maxPlayers: row.maxPlayers,
        minPlayers: row.minPlayers,
        minLevel: row.minLevel,
        maxLevel: row.maxLevel,
        slotTotalPrice: row.slotTotalPrice,
        fillCutoffAt: row.fillCutoffAt,
        club: row.club,
        court: {
          id: row.court.id,
          nameFa: row.court.nameFa,
          nameEn: row.court.nameEn,
          audience: row.court.audience,
        },
        sport: row.sport,
        slot: row.slot,
        participants: row.participants.map((p) => ({
          id: p.id,
          isHost: p.isHost,
          user: p.user,
        })),
        openSpots: Math.max(0, row.maxPlayers - joined),
        pricePerPlayer,
        viewerSkillRating: viewerRating,
      }
    })
    .filter((row) => {
      if (filters.viewerUserId && row.minLevel != null) {
        const skill = row.viewerSkillRating
        if (skill != null && skill < row.minLevel - 0.01) return false
      }
      if (filters.viewerUserId && row.maxLevel != null) {
        const skill = row.viewerSkillRating
        if (skill != null && skill > row.maxLevel + 0.01) return false
      }
      if (filters.viewerUserId) {
        const audience = parseCourtAudience(row.court.audience)
        if (courtAudienceBlockReason(audience, parseGender(viewerGender))) return false
      }
      return true
    })
}

export async function getOpenMatchDetail(id: string, viewerUserId?: string) {
  assertProductEnabled()
  const match = await prisma.openMatch.findUnique({
    where: { id },
    include: {
      club: { select: { id: true, slug: true, nameFa: true, nameEn: true, city: true } },
      court: { select: { id: true, nameFa: true, nameEn: true, audience: true } },
      sport: { select: { id: true, slug: true, nameFa: true, nameEn: true, icon: true } },
      slot: { select: { date: true, startTime: true, endTime: true } },
      booking: { select: { id: true, paymentStatus: true, payment: { select: { id: true, status: true } } } },
      participants: {
        where: { status: 'JOINED' },
        include: {
          user: { select: { id: true, name: true, nameFamily: true, avatarUrl: true } },
          payment: { select: { id: true, status: true, amount: true } },
        },
      },
    },
  })
  if (!match) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  assertOpenMatchClubAllowed({ id: match.club.id, slug: match.club.slug })

  const skillRows = await prisma.userSportSkillRating.findMany({
    where: {
      sportId: match.sportId,
      userId: { in: match.participants.map((p) => p.userId) },
    },
    select: { userId: true, rating: true, assessmentStatus: true },
  })
  const skillByUser = new Map(skillRows.map((r) => [r.userId, r]))

  const viewerSkill = viewerUserId
    ? await readUserSkillForSport(viewerUserId, match.sportId)
    : null

  const joined = match.participants
  const viewerParticipant = viewerUserId
    ? joined.find((p) => p.userId === viewerUserId) || null
    : null
  const isHost = Boolean(viewerUserId && match.hostUserId === viewerUserId)
  const isJoined = Boolean(viewerParticipant)
  const hostBookingPaymentStatus = match.booking.payment?.status
    || match.booking.paymentStatus
    || null
  const hostNeedsCourtPayment = match.paymentMode === 'HOST_PAYS'
    && isHost
    && hostBookingPaymentStatus !== 'PAID'
    && hostBookingPaymentStatus !== 'PAY_AT_CLUB'
  const viewerShareAmount = viewerParticipant
    ? (viewerParticipant.shareAmount || 0)
    : 0
  const viewerPaymentStatus = viewerParticipant?.payment?.status || null
  const needsSharePayment = Boolean(
    match.paymentMode === 'SPLIT_ONLINE'
    && isJoined
    && viewerShareAmount > 0
    && viewerPaymentStatus !== 'PAID'
    && ['OPEN', 'FULL'].includes(match.status),
  )
  const slotEnded = (() => {
    const end = new Date(`${match.slot.date}T${match.slot.endTime || match.slot.startTime}:00+03:30`)
    return Date.now() >= end.getTime()
  })()
  const canRatePeers = isJoined
    && slotEnded
    && (match.status === 'CONFIRMED' || match.status === 'COMPLETED')

  const shares = splitSlotPriceToman(match.slotTotalPrice, match.maxPlayers)
  return {
    match: {
      id: match.id,
      status: match.status,
      paymentMode: match.paymentMode,
      matchType: match.matchType,
      note: match.note,
      sportId: match.sportId,
      slotTotalPrice: match.slotTotalPrice,
      bookingId: match.bookingId,
      maxPlayers: match.maxPlayers,
      minPlayers: match.minPlayers,
      minLevel: match.minLevel,
      maxLevel: match.maxLevel,
      fillCutoffAt: match.fillCutoffAt,
      club: match.club,
      court: match.court,
      sport: match.sport,
      slot: match.slot,
    },
    participants: joined.map((p, idx) => ({
      id: p.id,
      userId: p.userId,
      isHost: p.isHost,
      shareAmount: p.shareAmount || shares[idx] || shares[0],
      payment: isJoined && (p.userId === viewerUserId || isHost)
        ? p.payment
        : (p.payment ? { id: p.payment.id, status: p.payment.status } : null),
      skill: skillByUser.get(p.userId) || null,
      user: p.user,
    })),
    pricePerPlayer: shares[0] ?? 0,
    viewerSkill,
    openSpots: Math.max(0, match.maxPlayers - joined.length),
    viewer: {
      userId: viewerUserId || null,
      isHost,
      isJoined,
      participantId: viewerParticipant?.id || null,
      paymentStatus: viewerPaymentStatus,
      shareAmount: viewerShareAmount,
      needsSharePayment,
      hostNeedsCourtPayment,
      bookingId: isHost ? match.bookingId : null,
      canRatePeers,
      slotEnded,
    },
  }
}

export async function joinOpenMatch(opts: {
  openMatchId: string
  userId: string
}) {
  assertProductEnabled()
  const user = await prisma.user.findUniqueOrThrow({ where: { id: opts.userId } })
  const match = await prisma.openMatch.findUnique({
    where: { id: opts.openMatchId },
    include: {
      club: { select: { id: true, slug: true } },
      court: true,
      slot: true,
      participants: { where: { status: 'JOINED' } },
    },
  })
  if (!match) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  assertOpenMatchClubAllowed(match.club)
  if (new Date() > match.fillCutoffAt) {
    throw createError({ statusCode: 409, statusMessage: 'OPEN_MATCH_CUTOFF_PASSED' })
  }

  const existing = await prisma.openMatchParticipant.findUnique({
    where: { openMatchId_userId: { openMatchId: match.id, userId: opts.userId } },
    include: { payment: true },
  })
  if (existing?.status === 'JOINED') {
    return { participant: existing, payment: existing.payment, created: false as const }
  }

  const skill = await readUserSkillForSport(opts.userId, match.sportId)
  const block = assertOpenMatchJoinAllowed({
    userGender: user.gender,
    courtAudience: match.court.audience,
    userSkillRating: skill.rating,
    minLevel: match.minLevel,
    maxLevel: match.maxLevel,
    activeJoinedCount: match.participants.length,
    maxPlayers: match.maxPlayers,
    status: match.status,
  })
  if (block) throw createError({ statusCode: 403, statusMessage: block })

  const { participant, shareAmount } = await prisma.$transaction(async (tx) => {
    const liveJoinedRows = await tx.openMatchParticipant.findMany({
      where: { openMatchId: match.id, status: 'JOINED' },
      select: { shareAmount: true },
    })
    if (liveJoinedRows.length >= match.maxPlayers) {
      throw createError({ statusCode: 403, statusMessage: 'OPEN_MATCH_FULL' })
    }

    const seatIndex = nextOpenMatchSeatIndex(
      match.slotTotalPrice,
      match.maxPlayers,
      liveJoinedRows.map((r) => r.shareAmount),
    )
    const seatShare = match.paymentMode === 'SPLIT_ONLINE'
      ? computeShareForParticipant(match.slotTotalPrice, match.maxPlayers, seatIndex)
      : 0

    const row = await tx.openMatchParticipant.upsert({
      where: { openMatchId_userId: { openMatchId: match.id, userId: opts.userId } },
      create: {
        openMatchId: match.id,
        userId: opts.userId,
        shareAmount: seatShare,
        status: 'JOINED',
        leftAt: null,
      },
      update: {
        status: 'JOINED',
        shareAmount: seatShare,
        leftAt: null,
        paymentId: null,
      },
    })

    const joinedCount = await tx.openMatchParticipant.count({
      where: { openMatchId: match.id, status: 'JOINED' },
    })
    if (joinedCount >= match.maxPlayers) {
      await tx.openMatch.update({
        where: { id: match.id },
        data: { status: 'FULL' },
      })
    }
    return { participant: row, shareAmount: seatShare }
  })

  if (opts.userId !== match.hostUserId) {
    await notifyOpenMatchSafe({
      userId: match.hostUserId,
      type: 'open_match_joined',
      title: 'بازیکن جدید در هم‌بازی',
      body: 'یک بازیکن به هم‌بازی شما پیوست.',
      metadata: { openMatchId: match.id },
    })
  }

  if (match.paymentMode === 'HOST_PAYS' || shareAmount <= 0) {
    await maybeConfirmOpenMatch(match.id)
    return { participant, payment: null, created: true as const }
  }

  if (!isOnlinePaymentsEnabled()) {
    throw createError({ statusCode: 503, statusMessage: 'ONLINE_PAYMENTS_REQUIRED' })
  }

  const platformFields = initialPlatformPaymentFields(shareAmount)
  const idempotencyKey = openMatchJoinIdempotencyKey(
    match.id,
    opts.userId,
    participant.id,
    randomBytes(8).toString('hex'),
  )

  const payment = await prisma.$transaction(async (tx) => {
    const p = await tx.payment.create({
      data: {
        userId: opts.userId,
        purpose: 'open_match',
        idempotencyKey,
        ...platformFields.payment,
        metadataJson: JSON.stringify({
          openMatchId: match.id,
          openMatchParticipantId: participant.id,
          shareAmount,
          slotTotalPrice: match.slotTotalPrice,
        }),
      },
    })
    await tx.openMatchParticipant.update({
      where: { id: participant.id },
      data: { paymentId: p.id },
    })
    return p
  })

  return { participant, payment, created: true as const }
}

/** Athlete leave/cancel: only OPEN/FULL before slot start. System expire may bypass via cancel reason. */
export function openMatchLeaveOrCancelBlockReason(match: {
  status: string
  slot: { date: string, startTime: string }
}): string | null {
  if (!['OPEN', 'FULL'].includes(match.status)) return 'OPEN_MATCH_NOT_CANCELLABLE'
  if (minutesUntilSlotStart(match.slot.date, match.slot.startTime) <= 0) return 'OPEN_MATCH_SLOT_STARTED'
  return null
}

function assertOpenMatchLeaveOrCancelAllowed(match: {
  status: string
  slot: { date: string, startTime: string }
}) {
  const block = openMatchLeaveOrCancelBlockReason(match)
  if (block) throw createError({ statusCode: 409, statusMessage: block })
}

export async function leaveOpenMatch(opts: { openMatchId: string, userId: string }) {
  assertProductEnabled()
  const match = await prisma.openMatch.findUnique({
    where: { id: opts.openMatchId },
    include: {
      club: { select: { id: true, slug: true } },
      participants: true,
      booking: { include: { payment: true } },
      slot: { select: { date: true, startTime: true } },
    },
  })
  if (!match) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  assertOpenMatchClubAllowed(match.club)
  assertOpenMatchLeaveOrCancelAllowed(match)
  if (match.hostUserId === opts.userId) {
    return cancelOpenMatch({ openMatchId: match.id, actorUserId: opts.userId, reason: 'host_left' })
  }

  const participant = match.participants.find((p) => p.userId === opts.userId && p.status === 'JOINED')
  if (!participant) throw createError({ statusCode: 404, statusMessage: 'Not joined' })

  let refund = null
  if (participant.paymentId) {
    const sharePayment = await prisma.payment.findUnique({ where: { id: participant.paymentId } })
    if (sharePayment?.status === 'PAID') {
      refund = await refundPaymentForCancellation({
        paymentId: participant.paymentId,
        userId: opts.userId,
        reason: 'open_match_leave',
        moneyOutcome: 'full_wallet_refund',
      })
    }
    else {
      await abandonOpenMatchUnpaidShare(participant.paymentId, 'open_match_leave')
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.openMatchParticipant.update({
      where: { id: participant.id },
      data: { status: 'LEFT', leftAt: new Date() },
    })
    const joined = await tx.openMatchParticipant.count({
      where: { openMatchId: match.id, status: 'JOINED' },
    })
    if (match.status === 'FULL' && joined < match.maxPlayers) {
      await tx.openMatch.update({ where: { id: match.id }, data: { status: 'OPEN' } })
    } else if (match.status === 'CONFIRMED' && joined < match.minPlayers) {
      await tx.openMatch.update({ where: { id: match.id }, data: { status: 'OPEN' } })
    }
  })

  return { left: true, refund }
}

export { openMatchSettlementIdempotencyKey }

/**
 * Claw back every club settlement payment for a match (booking-linked and booking-free).
 * Idempotent via clawbackOwnerForPayment.
 */
export async function clawbackOpenMatchSettlements(openMatchId: string, bookingId?: string) {
  const key = openMatchSettlementIdempotencyKey(openMatchId)
  const rows = await prisma.payment.findMany({
    where: {
      OR: [
        { idempotencyKey: key },
        ...(bookingId ? [{ bookingId }] : []),
        // Booking-free settle rows still embed openMatchId in metadata.
        { metadataJson: { contains: `"openMatchId":"${openMatchId}"` } },
        { metadataJson: { contains: `"openMatchId": "${openMatchId}"` } },
      ],
    },
    select: { id: true, status: true, metadataJson: true, idempotencyKey: true },
    take: 20,
  })
  const settlementIds = new Set<string>()
  for (const row of rows) {
    if (row.idempotencyKey === key) {
      settlementIds.add(row.id)
      continue
    }
    const meta = parsePaymentMetadata(row.metadataJson)
    if (meta.openMatchSettlement === true && String(meta.openMatchId || '') === openMatchId) {
      settlementIds.add(row.id)
    }
  }
  const results = []
  for (const paymentId of settlementIds) {
    results.push(await clawbackOwnerForPayment(paymentId))
  }
  return { paymentIds: [...settlementIds], results }
}

export async function cancelOpenMatch(opts: {
  openMatchId: string
  actorUserId?: string
  reason: string
  /** Ops-only: allow cancel/refund after CONFIRMED (always clawbacks settlement). */
  allowConfirmedCancel?: boolean
}) {
  assertProductEnabled()
  const match = await prisma.openMatch.findUnique({
    where: { id: opts.openMatchId },
    include: {
      club: { select: { id: true, slug: true } },
      participants: { where: { status: 'JOINED' }, include: { payment: true } },
      booking: { include: { payment: true } },
      slot: true,
    },
  })
  if (!match) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  assertOpenMatchClubAllowed(match.club)
  if (match.status === 'CANCELLED' || match.status === 'EXPIRED') {
    return { already: true as const }
  }
  // Default: only while filling. CONFIRMED/COMPLETED need explicit ops allowConfirmedCancel.
  if (!opts.allowConfirmedCancel && !['OPEN', 'FULL'].includes(match.status)) {
    throw createError({ statusCode: 409, statusMessage: 'OPEN_MATCH_NOT_CANCELLABLE' })
  }
  // Athlete-initiated cancel also blocked after slot start.
  if (opts.reason === 'host_left' || opts.actorUserId) {
    if (minutesUntilSlotStart(match.slot.date, match.slot.startTime) <= 0) {
      throw createError({ statusCode: 409, statusMessage: 'OPEN_MATCH_SLOT_STARTED' })
    }
  }

  const refunds: unknown[] = []
  for (const p of match.participants) {
    if (!p.paymentId) continue
    if (p.payment?.status === 'PAID') {
      const r = await refundPaymentForCancellation({
        paymentId: p.paymentId,
        userId: p.userId,
        reason: opts.reason,
        moneyOutcome: 'full_wallet_refund',
      })
      refunds.push(r)
      await prisma.openMatchParticipant.update({
        where: { id: p.id },
        data: { status: 'REFUNDED' },
      })
    }
    else {
      await abandonOpenMatchUnpaidShare(p.paymentId, opts.reason)
    }
  }

  const bookingPayment = match.booking.payment
  const bookingMeta = bookingPayment
    ? parsePaymentMetadata(bookingPayment.metadataJson)
    : {}
  // Always clawback settlement rows (booking-linked or booking-free open-match-settle:*).
  const clawed = match.paymentMode === 'SPLIT_ONLINE'
    ? await clawbackOpenMatchSettlements(match.id, match.bookingId)
    : { paymentIds: [] as string[], results: [] }
  const isSplitSettlement = match.paymentMode === 'SPLIT_ONLINE'
    && (
      bookingMeta.openMatchSettlement === true
      || clawed.paymentIds.length > 0
    )

  await cancelCourtBooking({
    bookingId: match.bookingId,
    slotId: match.slotId,
    actorUserId: opts.actorUserId,
    reason: opts.reason,
    paymentId: bookingPayment?.id,
    userId: match.booking.userId,
    // SPLIT settlement payment is club bookkeeping — clawback above; do not refund host the slot total.
    moneyOutcome: isSplitSettlement
      ? 'zero_refund'
      : (bookingPayment?.status === 'PAID' ? 'full_wallet_refund' : 'zero_refund'),
    skipLinkedCoachSession: true,
  })

  await prisma.openMatch.update({
    where: { id: match.id },
    data: {
      status: opts.reason === 'open_match_expired' ? 'EXPIRED' : 'CANCELLED',
      cancelledAt: new Date(),
      cancelReason: opts.reason,
    },
  })

  const notifyIds = new Set(match.participants.map((p) => p.userId))
  if (opts.actorUserId) notifyIds.add(opts.actorUserId)
  notifyIds.add(match.hostUserId)
  for (const userId of notifyIds) {
    await notifyOpenMatchSafe({
      userId,
      type: 'open_match_cancelled',
      title: 'هم‌بازی لغو شد',
      body: opts.reason === 'open_match_expired'
        ? 'هم‌بازی به‌خاطر تکمیل‌نشدن لغو شد.'
        : 'هم‌بازی لغو شد.',
      metadata: { openMatchId: match.id, reason: opts.reason },
    })
  }

  return { cancelled: true, refunds }
}

export async function maybeConfirmOpenMatch(openMatchId: string, db: DbClient = prisma) {
  const match = await db.openMatch.findUnique({
    where: { id: openMatchId },
    include: {
      participants: { where: { status: 'JOINED' }, include: { payment: true } },
      booking: { include: { payment: true } },
    },
  })
  if (!match) return null
  if (match.status === 'CONFIRMED' || match.status === 'COMPLETED') return match

  const joined = match.participants.length
  if (joined < match.minPlayers) return null

  if (match.paymentMode === 'HOST_PAYS') {
    const hostPaid = match.booking.payment?.status === 'PAID'
      || match.booking.paymentStatus === 'PAID'
    if (!hostPaid && match.booking.payment?.status !== 'PAY_AT_CLUB') return null
    await db.openMatch.update({
      where: { id: match.id },
      data: { status: 'CONFIRMED' },
    })
    await notifyOpenMatchConfirmed(match.id, match.participants.map((p) => p.userId))
    return db.openMatch.findUnique({ where: { id: match.id } })
  }

  // Every JOINED share (including host) must be PAID before confirm.
  const unpaid = match.participants.some((p) => {
    if (p.shareAmount <= 0) return false
    if (!p.paymentId) return true
    return p.payment?.status !== 'PAID'
  })
  if (unpaid) return null

  const paidSum = match.participants.reduce((sum, p) => sum + (p.payment?.status === 'PAID' ? p.payment.amount : 0), 0)
  // Club settle uses slotTotalPrice — refuse confirm when collected shares do not match.
  if (paidSum !== match.slotTotalPrice) {
    console.warn('[openMatch] share sum mismatch — defer confirm', openMatchId, paidSum, match.slotTotalPrice)
    return null
  }

  // Settle club BEFORE flipping to CONFIRMED so a settle failure cannot orphan a confirmed match.
  let settle: Awaited<ReturnType<typeof settleOpenMatchOnConfirm>>
  try {
    settle = await settleOpenMatchOnConfirm(match.id, db, { allowPreConfirm: true })
  }
  catch (err) {
    console.error('[openMatch:settleOnConfirm]', match.id, err)
    return null
  }
  if (!settle.settled && settle.reason !== 'zero_amount') {
    console.error('[openMatch:settleOnConfirm]', match.id, settle.reason)
    return null
  }

  await db.booking.update({
    where: { id: match.bookingId },
    data: { paymentStatus: 'PAID' },
  })
  await db.openMatch.update({
    where: { id: match.id },
    data: { status: 'CONFIRMED' },
  })
  await notifyOpenMatchConfirmed(match.id, match.participants.map((p) => p.userId))
  return db.openMatch.findUnique({ where: { id: match.id } })
}

export async function syncOpenMatchHostBookingOnPayment(paymentId: string) {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: { booking: { include: { openMatch: true } } },
  })
  const openMatchId = payment?.booking?.openMatch?.id
  if (!openMatchId) return { handled: false as const }
  await maybeConfirmOpenMatch(openMatchId)
  return { handled: true as const }
}

export async function confirmOpenMatchShareFromPayment(paymentId: string) {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: {
      openMatchParticipant: { include: { openMatch: true } },
    },
  })
  if (!payment || payment.purpose !== 'open_match') return { handled: false as const }
  if (payment.status !== 'PAID') return { handled: false as const }

  const openMatchId = payment.openMatchParticipant?.openMatchId
    || (() => {
      try {
        const meta = JSON.parse(payment.metadataJson || '{}') as { openMatchId?: string }
        return meta.openMatchId
      } catch {
        return undefined
      }
    })()
  if (!openMatchId) return { handled: true as const }
  await maybeConfirmOpenMatch(openMatchId)
  return { handled: true as const }
}

/**
 * Auto-cancel unfilled open matches after fillCutoffAt (frees the court).
 * - SPLIT_ONLINE: default 24h window; try confirm if roster full, else cancel.
 * - HOST_PAYS: 60m window; try confirm if roster full + host paid, else cancel
 *   (hold-exempt bookings would otherwise stick forever).
 * Also retries settle for CONFIRMED SPLIT rows that somehow missed club credit.
 */
export async function expireUnfilledOpenMatches(now = new Date()) {
  if (!isOpenMatchEnabled()) {
    return { expired: 0, ids: [] as string[], settledRetry: 0, skipped: true as const }
  }
  const candidates = await prisma.openMatch.findMany({
    where: {
      status: { in: ['OPEN', 'FULL'] },
      fillCutoffAt: { lte: now },
    },
    select: { id: true },
    take: 50,
  })

  const results: string[] = []
  for (const row of candidates) {
    const match = await prisma.openMatch.findUnique({
      where: { id: row.id },
      include: {
        participants: { where: { status: 'JOINED' }, include: { payment: true } },
        booking: { include: { payment: true } },
      },
    })
    if (!match) continue
    if (match.participants.length >= match.minPlayers) {
      const confirmed = await maybeConfirmOpenMatch(match.id)
      if (confirmed?.status === 'CONFIRMED' || confirmed?.status === 'COMPLETED') continue
      // SPLIT full + all shares PAID but settle failed → keep for settle retry; do not cancel.
      if (match.paymentMode === 'SPLIT_ONLINE') {
        const allSharesPaid = match.participants.every((p) =>
          p.shareAmount <= 0 || p.payment?.status === 'PAID',
        )
        if (allSharesPaid) continue
      }
      // HOST_PAYS (or SPLIT with unpaid seats): free the court after cutoff.
    }
    await cancelOpenMatch({ openMatchId: match.id, reason: 'open_match_expired' })
    results.push(match.id)
  }

  // Idempotent settle retry for CONFIRMED/COMPLETED SPLIT (covers pre-fix orphans).
  let settledRetry = 0
  const confirmedSplit = await prisma.openMatch.findMany({
    where: {
      paymentMode: 'SPLIT_ONLINE',
      status: { in: ['CONFIRMED', 'COMPLETED'] },
    },
    select: { id: true },
    take: 30,
  })
  for (const match of confirmedSplit) {
    try {
      const r = await settleOpenMatchOnConfirm(match.id)
      if (r.settled) settledRetry += 1
    }
    catch (err) {
      console.error('[openMatch:settleRetry]', match.id, err)
    }
  }

  return { expired: results.length, ids: results, settledRetry }
}

export async function submitOpenMatchResult(opts: {
  openMatchId: string
  userId: string
  score: Record<string, unknown>
  opponentUserId?: string
}) {
  assertProductEnabled()
  const match = await prisma.openMatch.findUnique({
    where: { id: opts.openMatchId },
    include: {
      club: { select: { id: true, slug: true } },
      participants: { where: { status: 'JOINED' } },
    },
  })
  if (!match) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  assertOpenMatchClubAllowed(match.club)
  if (match.status !== 'CONFIRMED' && match.status !== 'COMPLETED') {
    throw createError({ statusCode: 409, statusMessage: 'OPEN_MATCH_NOT_READY' })
  }

  const isParticipant = match.participants.some((p) => p.userId === opts.userId)
  if (!isParticipant) throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
  if (opts.opponentUserId) {
    const onRoster = match.participants.some((p) => p.userId === opts.opponentUserId)
    if (!onRoster || opts.opponentUserId === opts.userId) {
      throw createError({ statusCode: 400, statusMessage: 'OPEN_MATCH_INVALID_OPPONENT' })
    }
  }

  const result = await prisma.openMatchResult.create({
    data: {
      openMatchId: match.id,
      submittedById: opts.userId,
      scoreJson: JSON.stringify(opts.score),
      opponentUserId: opts.opponentUserId,
    },
  })

  if (opts.opponentUserId) {
    const confirmRow = await prisma.openMatchResult.findFirst({
      where: {
        openMatchId: match.id,
        submittedById: opts.opponentUserId,
        opponentConfirmedAt: null,
      },
    })
    if (confirmRow) {
      await prisma.openMatchResult.update({
        where: { id: confirmRow.id },
        data: { opponentConfirmedAt: new Date(), opponentUserId: opts.userId },
      })
    }
  }

  const confirmed = await prisma.openMatchResult.count({
    where: { openMatchId: match.id, opponentConfirmedAt: { not: null } },
  })
  if (confirmed >= 1) {
    await prisma.openMatch.update({
      where: { id: match.id },
      data: { status: 'COMPLETED', completedAt: new Date() },
    })
  }

  return result
}

export async function submitOpenMatchPeerRatings(opts: {
  openMatchId: string
  fromUserId: string
  ratings: Array<{ toUserId: string, perceivedLevel: number, fairPlayScore: number, note?: string }>
}) {
  assertProductEnabled()
  const match = await prisma.openMatch.findUnique({
    where: { id: opts.openMatchId },
    include: {
      club: { select: { id: true, slug: true } },
      participants: { where: { status: 'JOINED' } },
    },
  })
  if (!match) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  assertOpenMatchClubAllowed(match.club)
  if (match.status !== 'COMPLETED' && match.status !== 'CONFIRMED') {
    throw createError({ statusCode: 409, statusMessage: 'OPEN_MATCH_NOT_COMPLETED' })
  }

  // Pilot: allow peer ratings after the slot ends without requiring score confirmation.
  if (match.status === 'CONFIRMED') {
    const slot = await prisma.slot.findUnique({ where: { id: match.slotId } })
    if (!slot) throw createError({ statusCode: 404, statusMessage: 'Not found' })
    const end = new Date(`${slot.date}T${slot.endTime || slot.startTime}:00+03:30`)
    if (Date.now() < end.getTime()) {
      throw createError({ statusCode: 409, statusMessage: 'OPEN_MATCH_NOT_COMPLETED' })
    }
  }

  const joinedIds = new Set(match.participants.map((p) => p.userId))
  if (!joinedIds.has(opts.fromUserId)) throw createError({ statusCode: 403, statusMessage: 'Forbidden' })

  const clampLevel = (n: number) => {
    const v = Number(n)
    if (!Number.isFinite(v)) return 3
    return Math.max(1, Math.min(7, v))
  }
  const clampFair = (n: number) => {
    const v = Number(n)
    if (!Number.isFinite(v)) return 3
    return Math.max(1, Math.min(5, Math.round(v)))
  }

  await prisma.$transaction(async (tx) => {
    for (const row of opts.ratings) {
      if (!joinedIds.has(row.toUserId) || row.toUserId === opts.fromUserId) continue
      await tx.openMatchPeerRating.upsert({
        where: {
          openMatchId_fromUserId_toUserId: {
            openMatchId: match.id,
            fromUserId: opts.fromUserId,
            toUserId: row.toUserId,
          },
        },
        create: {
          openMatchId: match.id,
          fromUserId: opts.fromUserId,
          toUserId: row.toUserId,
          perceivedLevel: clampLevel(row.perceivedLevel),
          fairPlayScore: clampFair(row.fairPlayScore),
          note: row.note,
        },
        update: {
          perceivedLevel: clampLevel(row.perceivedLevel),
          fairPlayScore: clampFair(row.fairPlayScore),
          note: row.note,
        },
      })
    }

    if (match.status === 'CONFIRMED') {
      await tx.openMatch.update({
        where: { id: match.id },
        data: { status: 'COMPLETED', completedAt: new Date() },
      })
    }
  })

  // Skill Elo: once per (match, user), and only after every JOINED player has submitted ratings
  // so peer averages are complete (first-writer incomplete Elo is avoided).
  const historyUsers = await prisma.skillRatingHistory.findMany({
    where: { openMatchId: match.id, reason: 'post_match' },
    select: { userSportSkillRating: { select: { userId: true } } },
  })
  const alreadyUpdated = new Set(historyUsers.map((h) => h.userSportSkillRating.userId))
  const pendingUsers = [...joinedIds].filter((userId) => !alreadyUpdated.has(userId))
  if (!pendingUsers.length) {
    return { saved: opts.ratings.length, skillUpdated: false as const, awaitingAllRaters: false as const }
  }

  const peerRows = await prisma.openMatchPeerRating.findMany({ where: { openMatchId: match.id } })
  const raters = new Set(peerRows.map((pr) => pr.fromUserId))
  const allHaveRated = [...joinedIds].every((userId) => raters.has(userId))
  if (!allHaveRated) {
    return { saved: opts.ratings.length, skillUpdated: false as const, awaitingAllRaters: true as const }
  }

  const skills = await prisma.userSportSkillRating.findMany({
    where: { sportId: match.sportId, userId: { in: [...joinedIds] } },
  })
  const skillMap = new Map(skills.map((s) => [s.userId, s.rating]))
  const byTarget = new Map<string, { levels: number[], fair: number[] }>()
  for (const pr of peerRows) {
    const bucket = byTarget.get(pr.toUserId) || { levels: [], fair: [] }
    bucket.levels.push(pr.perceivedLevel)
    bucket.fair.push(pr.fairPlayScore)
    byTarget.set(pr.toUserId, bucket)
  }

  const outcomes = pendingUsers.map((userId) => {
    const peers = byTarget.get(userId)
    const opponents = [...joinedIds].filter((id) => id !== userId)
    const opponentRating = opponents.length
      ? opponents.reduce((s, id) => s + (skillMap.get(id) ?? 3), 0) / opponents.length
      : 3
    return {
      userId,
      outcome: 0.5,
      opponentRating,
      peerPerceivedLevel: peers?.levels.length
        ? peers.levels.reduce((a, b) => a + b, 0) / peers.levels.length
        : null,
      fairPlayScore: peers?.fair.length
        ? Math.round(peers.fair.reduce((a, b) => a + b, 0) / peers.fair.length)
        : null,
    }
  })

  await applyPostMatchSkillUpdates({
    openMatchId: match.id,
    sportId: match.sportId,
    matchType: match.matchType,
    userOutcomes: outcomes,
  })

  return { saved: opts.ratings.length, skillUpdated: true as const, awaitingAllRaters: false as const }
}

async function notifyOpenMatchSafe(opts: {
  userId: string
  type: string
  title: string
  body: string
  metadata?: Record<string, unknown>
}) {
  try {
    await createInAppNotification(opts)
  } catch (err) {
    console.error('[openMatch:notify]', opts.type, opts.userId, err)
  }
}

async function notifyOpenMatchConfirmed(openMatchId: string, userIds: string[]) {
  for (const userId of userIds) {
    await notifyOpenMatchSafe({
      userId,
      type: 'open_match_confirmed',
      title: 'هم‌بازی تأیید شد',
      body: 'هم‌بازی شما تأیید شد. زمان و باشگاه را در جزئیات ببینید.',
      metadata: { openMatchId },
    })
  }
}