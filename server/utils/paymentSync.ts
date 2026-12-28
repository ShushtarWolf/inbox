import type { Prisma } from '@prisma/client'
import { parseSeriesPaymentMeta } from '#shared/athleteSeason.ts'
import { resolveParentPaymentMethod } from '#shared/bookingPayment.ts'
import { normalizeIranPhone } from '#shared/phone.ts'
import { notifyUserDisplayName } from '#shared/userName.ts'
import {
  clubNotifyName,
  courtNotifyName,
  notifyBookingPaid,
  notifyOwnerBookingPaid,
  ownerNotifyPhone,
  personNotifyName,
  skipGuestBookingSms,
  type BookingNotifySessionLine,
} from './bookingNotify'
import { notifyAdminWalletTopUp } from './adminNotify'
import { getPaymentService } from './payments/service'
import { shouldPreserveUnsettledCapture } from '#shared/paymentInFlight.ts'
import { readSplitPayMeta } from '#shared/splitPay.ts'
import { promoteOnlineHoldOnPaid } from './onlinePaymentHold'
import { creditOwnerForPaidPayment } from './settlement'
import { creditWalletForTopUpPayment } from './wallet'
import { syncClubContactForBooking } from './contactSync'
import { confirmEntryFromPayment } from './competitions'
import { confirmOpenMatchShareFromPayment, syncOpenMatchHostBookingOnPayment } from './openMatches'

type DbClient = Prisma.TransactionClient | typeof prisma

/** Statuses a group primary may promote on sibling payments (never REFUNDED/SUPERSEDED/PAID). */
export const GROUP_SIBLING_SETTLE_STATUSES = [
  'PENDING_ONLINE',
  'FAILED',
  'PAY_AT_CLUB',
  'PENDING_AT_CLUB',
] as const

function parsePaymentMetadata(raw: string | null): Record<string, unknown> {
  if (!raw) return {}
  try {
    return JSON.parse(raw) as Record<string, unknown>
  } catch {
    return {}
  }
}

/** Mark abandoned top-up intents FAILED so payment history stays consistent. */
export async function supersedePendingTopUpPayments(userId: string, db: DbClient = prisma) {
  const pending = await db.payment.findMany({
    where: {
      userId,
      purpose: 'topup',
      status: 'PENDING_ONLINE',
    },
    select: { id: true, metadataJson: true },
  })

  for (const payment of pending) {
    const credited = await db.walletTransaction.findFirst({
      where: { paymentId: payment.id, type: 'TOPUP_CREDIT' },
    })
    if (credited) continue

    const meta = parsePaymentMetadata(payment.metadataJson)
    const claimed = await db.payment.updateMany({
      where: { id: payment.id, status: 'PENDING_ONLINE' },
      data: {
        status: 'FAILED',
        metadataJson: JSON.stringify({
          ...meta,
          superseded: true,
          supersededAt: new Date().toISOString(),
        }),
      },
    })
    if (claimed.count !== 1) continue
  }
}

/** Default: expire PENDING_ONLINE older than 45 minutes (SEP token / hold window). */
export function pendingOnlineExpireMs(
  raw: string | undefined | null = typeof process !== 'undefined'
    ? process.env.PENDING_ONLINE_EXPIRE_MINUTES
    : undefined,
): number {
  const mins = Number(raw ?? 45)
  if (!Number.isFinite(mins) || mins < 5) return 45 * 60 * 1000
  return Math.min(24 * 60, Math.floor(mins)) * 60 * 1000
}

/**
 * Cron/admin: PENDING_ONLINE → FAILED with metadata.expired (no EXPIRED enum).
 * Releases split-pay wallet debits. Does not touch PAID/REFUNDED.
 */
export async function expireStalePendingOnlinePayments(now = new Date()) {
  const cutoff = new Date(now.getTime() - pendingOnlineExpireMs())
  const pending = await prisma.payment.findMany({
    where: {
      status: 'PENDING_ONLINE',
      createdAt: { lt: cutoff },
    },
    select: { id: true, metadataJson: true, gatewayRef: true },
    take: 200,
  })

  let expired = 0
  for (const payment of pending) {
    const meta = parsePaymentMetadata(payment.metadataJson)
    if (shouldPreserveUnsettledCapture(payment)) continue
    const claimed = await prisma.payment.updateMany({
      where: { id: payment.id, status: 'PENDING_ONLINE', gatewayRef: null },
      data: {
        status: 'FAILED',
        metadataJson: JSON.stringify({
          ...meta,
          expired: true,
          expiredAt: now.toISOString(),
          failReason: 'pending_online_expired',
        }),
      },
    })
    if (claimed.count !== 1) continue
    const { releaseSplitWalletDebit } = await import('./splitPayWallet')
    await releaseSplitWalletDebit(payment.id)
    await syncPaymentToParent(payment.id)
    expired += 1
  }
  return { scanned: pending.length, expired }
}

export async function syncPaymentToParent(paymentId: string, db: DbClient = prisma) {
  const payment = await db.payment.findUnique({ where: { id: paymentId } })
  if (!payment) return

  // Top-up has no booking/coach/package parent.
  if (payment.purpose === 'topup') return

  // PAID while the wallet share is still released would confirm an underfunded court.
  if (payment.status === 'PAID' && readSplitPayMeta(parsePaymentMetadata(payment.metadataJson))?.walletDebitReleased) {
    return
  }

  const paymentMethod = resolveParentPaymentMethod(payment.method, payment.status)

  if (payment.bookingId) {
    const booking = await db.booking.findUnique({ where: { id: payment.bookingId } })
    // Expired/cancelled holds must not be revived by a late PAID sync.
    if (booking?.status === 'CANCELLED') return

    await db.booking.update({
      where: { id: payment.bookingId },
      data: {
        paymentStatus: payment.status,
        ...(paymentMethod ? { paymentMethod } : {}),
      },
    })

    if (payment.status === 'PAID') {
      await promoteOnlineHoldOnPaid(payment.bookingId, db)
    }
    await syncClubContactForBooking(payment.bookingId)

    // Multi-slot group: when the primary (combined) payment settles, mirror status onto siblings.
    if (payment.metadataJson && payment.status === 'PAID') {
      try {
        const meta = JSON.parse(payment.metadataJson) as { groupSiblingBookingIds?: string[] }
        const siblingIds = meta.groupSiblingBookingIds || []
        for (const siblingId of siblingIds) {
          await db.booking.update({
            where: { id: siblingId },
            data: {
              paymentStatus: 'PAID',
              ...(paymentMethod ? { paymentMethod } : {}),
            },
          })
          // Never resurrect REFUNDED / SUPERSEDED / already-PAID siblings.
          await db.payment.updateMany({
            where: {
              bookingId: siblingId,
              status: { in: [...GROUP_SIBLING_SETTLE_STATUSES] },
            },
            data: { status: 'PAID', method: payment.method },
          })
        }
      }
      catch {
        // ignore malformed metadata
      }
    }
  }

  if (payment.coachSessionId) {
    await db.coachSession.update({
      where: { id: payment.coachSessionId },
      data: { paymentStatus: payment.status },
    })
  }

  if (payment.packageBookingId) {
    const pkgBooking = await db.packageBooking.findUnique({
      where: { id: payment.packageBookingId },
      select: { status: true },
    })
    // Cancellation is terminal — mirror payment status only; never revive the seat.
    const confirmPaid = payment.status === 'PAID' && pkgBooking?.status !== 'CANCELLED'
    await db.packageBooking.update({
      where: { id: payment.packageBookingId },
      data: {
        paymentStatus: payment.status,
        ...(confirmPaid ? { status: 'CONFIRMED' as const } : {}),
      },
    })
  }

  // Abandoned SPLIT_ONLINE share: free the seat when the payable expires/fails.
  if (payment.purpose === 'open_match' && payment.status === 'FAILED') {
    const participant = await db.openMatchParticipant.findFirst({
      where: { paymentId: payment.id, status: 'JOINED' },
      include: {
        openMatch: {
          select: {
            id: true,
            status: true,
            maxPlayers: true,
            minPlayers: true,
            hostUserId: true,
            paymentMode: true,
          },
        },
      },
    })
    if (participant) {
      const isHost = participant.isHost || participant.openMatch.hostUserId === participant.userId
      await db.openMatchParticipant.update({
        where: { id: participant.id },
        data: { status: 'LEFT', leftAt: new Date(), paymentId: null },
      })
      if (isHost && participant.openMatch.paymentMode === 'SPLIT_ONLINE'
        && ['OPEN', 'FULL'].includes(participant.openMatch.status)) {
        const { cancelOpenMatch } = await import('./openMatches')
        await cancelOpenMatch({
          openMatchId: participant.openMatchId,
          reason: 'open_match_host_share_failed',
        })
        return
      }
      const joined = await db.openMatchParticipant.count({
        where: { openMatchId: participant.openMatchId, status: 'JOINED' },
      })
      const om = participant.openMatch
      if (om.status === 'FULL' && joined < om.maxPlayers) {
        await db.openMatch.update({ where: { id: om.id }, data: { status: 'OPEN' } })
      } else if (om.status === 'CONFIRMED' && joined < om.minPlayers) {
        await db.openMatch.update({ where: { id: om.id }, data: { status: 'OPEN' } })
      }
    }
  }
}

/** Sibling court sessions for a paid series (season or multi-slot). Primary row included. */
async function courtSeriesSessions(
  bookingId: string,
  metadataJson: string | null,
): Promise<BookingNotifySessionLine[] | null> {
  const siblingIds = (parseSeriesPaymentMeta(metadataJson).groupSiblingBookingIds || [])
    .filter((id) => id && id !== bookingId)
  if (!siblingIds.length) return null
  const rows = await prisma.booking.findMany({
    where: { id: { in: [bookingId, ...siblingIds] }, status: { not: 'CANCELLED' } },
    include: { slot: { include: { court: true } } },
  })
  if (rows.length < 2) return null
  rows.sort((a, b) => a.slot.date.localeCompare(b.slot.date) || a.slot.startTime.localeCompare(b.slot.startTime))
  return rows.map((row) => ({
    courtName: courtNotifyName(row.slot.court),
    date: row.slot.date,
    startTime: row.slot.startTime,
    endTime: row.slot.endTime,
  }))
}

/** Confirm competition entry when payment settles — idempotent. */
export async function syncCompetitionEntryOnPayment(paymentId: string) {
  try {
    await confirmEntryFromPayment(paymentId)
  } catch (err) {
    console.error('[paymentSync:competitionEntry]', paymentId, err)
  }
}

export async function syncOpenMatchShareOnPayment(paymentId: string) {
  try {
    await confirmOpenMatchShareFromPayment(paymentId)
    await syncOpenMatchHostBookingOnPayment(paymentId)
  } catch (err) {
    console.error('[paymentSync:openMatchShare]', paymentId, err)
  }
}

async function notifyPaidIfNeeded(paymentId: string, previousStatus: string) {
  if (previousStatus === 'PAID') return
  try {
    await notifyPaidUnsafe(paymentId)
  } catch (err) {
    // SMS/in-app must never fail a payment that is already committed.
    console.error('[paymentSync:notifyPaid]', paymentId, err)
  }
}

/**
 * Post-commit bookkeeping for a payment that just became PAID, then the paid SMS.
 * The SMS is attempted even when a bookkeeping step throws (money jobs retry settlement;
 * the athlete was charged and the seat is theirs). The bookkeeping error is rethrown after.
 */
export async function runPaidBookkeepingThenNotify(
  paymentId: string,
  previousStatus: string,
  bookkeeping: () => Promise<void>,
  opts: { notify?: boolean } = {},
) {
  let failure: unknown
  try {
    await bookkeeping()
  } catch (err) {
    failure = err
    console.error('[paymentSync:paidBookkeeping]', paymentId, err)
  }
  if (opts.notify !== false) await notifyPaidIfNeeded(paymentId, previousStatus)
  if (failure) throw failure
}

async function notifyPaidUnsafe(paymentId: string) {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: {
      booking: {
        include: {
          user: true,
          slot: {
            include: {
              court: {
                include: {
                  club: { include: { owner: true } },
                },
              },
            },
          },
        },
      },
      coachSession: {
        include: {
          athlete: true,
          coach: { include: { club: { include: { owner: true } } } },
        },
      },
      packageBooking: {
        include: {
          athlete: true,
          package: { include: { club: { include: { owner: true } } } },
        },
      },
    },
  })
  if (!payment || payment.status !== 'PAID') return

  try {
    if (payment.booking) {
      const coveredMeta = parseSeriesPaymentMeta(payment.metadataJson)
      if (coveredMeta.coveredByBookingId && payment.amount <= 0) {
        return
      }
      const b = payment.booking
      const club = b.slot.court.club
      const rawGuest = b.guestMobile
      const phone = b.user?.phone || (rawGuest ? normalizeIranPhone(rawGuest) || rawGuest : null)
      const guestName = personNotifyName(b.guestName, b.guestFamily) || notifyUserDisplayName(b.user) || ''
      const courtName = courtNotifyName(b.slot.court)
      const clubName = clubNotifyName(club)
      let series: BookingNotifySessionLine[] | null = null
      try {
        series = await courtSeriesSessions(b.id, payment.metadataJson)
      } catch (err) {
        console.error('[paymentSync:seriesSessions]', paymentId, err)
      }
      const first = series?.[0]
      const last = series?.[series.length - 1]
      await notifyBookingPaid({
        userId: b.userId,
        email: b.user?.email,
        phone,
        kind: 'court',
        clubName,
        clubId: club.id,
        bookingId: b.id,
        date: first?.date || b.slot.date,
        finishDate: series && last && last.date !== first?.date ? last.date : undefined,
        startTime: first?.startTime || b.slot.startTime,
        endTime: first?.endTime || b.slot.endTime,
        sessionCount: series?.length,
        sessions: series || undefined,
        courtName: first?.courtName || courtName,
        paymentPaid: true,
        guestName,
        amountPaid: payment.amount,
        skipGuest: skipGuestBookingSms(b),
      })
      await notifyOwnerBookingPaid({
        ownerPhone: ownerNotifyPhone(club),
        clubName,
        clubId: club.id,
        bookingId: b.id,
        date: first?.date || b.slot.date,
        startTime: first?.startTime || b.slot.startTime,
        endTime: first?.endTime || b.slot.endTime,
        courtName: first?.courtName || courtName,
        sessions: series || undefined,
        guestName,
        guestPhone: phone,
        amountPaid: payment.amount,
      })
      return
    }
    if (payment.coachSession) {
      const s = payment.coachSession
      const club = s.coach.club || {}
      const clubName = clubNotifyName(club)
      const clubId = s.coach.clubId || undefined
      await notifyBookingPaid({
        userId: s.athleteId,
        email: s.athlete?.email,
        phone: s.athlete?.phone,
        kind: 'coach',
        clubName,
        clubId,
        bookingId: s.id,
        date: s.date,
        startTime: s.startTime,
        endTime: s.endTime,
        guestName: s.athlete?.name,
        amountPaid: payment.amount,
        paymentPaid: true,
      })
      if (s.coach.club) {
        await notifyOwnerBookingPaid({
          ownerPhone: ownerNotifyPhone(s.coach.club),
          clubName,
          clubId,
          bookingId: s.id,
          date: s.date,
          startTime: s.startTime,
          endTime: s.endTime,
          guestName: s.athlete?.name,
          guestPhone: s.athlete?.phone,
          amountPaid: payment.amount,
        })
      }
      return
    }
    if (payment.packageBooking) {
      const p = payment.packageBooking
      const club = p.package.club
      const clubName = clubNotifyName(club)
      await notifyBookingPaid({
        userId: p.athleteId,
        email: p.athlete?.email,
        phone: p.athlete?.phone,
        kind: 'package',
        clubName,
        clubId: p.package.clubId,
        bookingId: p.id,
        date: '',
        startTime: '',
        guestName: p.athlete?.name,
        amountPaid: payment.amount,
        paymentPaid: true,
      })
      await notifyOwnerBookingPaid({
        ownerPhone: ownerNotifyPhone(club),
        clubName,
        clubId: p.package.clubId,
        bookingId: p.id,
        date: '',
        startTime: '',
        guestName: p.athlete?.name,
        guestPhone: p.athlete?.phone,
        amountPaid: payment.amount,
      })
    }
  } catch (err) {
    console.error('[paymentSync:notifyPaid]', paymentId, err)
  }
}

/** Notify athlete/guest when a payment newly becomes PAID (wallet checkout, online callback, etc.). */
export async function notifyPaymentPaidIfNeeded(paymentId: string, previousStatus: string) {
  return notifyPaidIfNeeded(paymentId, previousStatus)
}

/**
 * Booking was still active at callback snapshot but was cancelled before PAID bookkeeping.
 * Refund instead of confirming the seat (court hold or package).
 */
async function refundLatePayIfParentCancelled(paymentId: string): Promise<boolean> {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: {
      booking: { select: { id: true, status: true, userId: true } },
      packageBooking: { select: { id: true, status: true, athleteId: true } },
    },
  })
  if (!payment || payment.status !== 'PAID') return false

  let userId = payment.userId
  let bookingId: string | undefined
  let reason: string | null = null

  if (payment.booking?.status === 'CANCELLED') {
    userId = payment.userId || payment.booking.userId
    bookingId = payment.booking.id
    reason = 'Late pay after cancelled hold'
  }
  else if (payment.packageBooking?.status === 'CANCELLED') {
    userId = payment.userId || payment.packageBooking.athleteId
    reason = 'Late pay after cancelled package'
  }
  else {
    return false
  }

  const { refundPaymentForCancellation } = await import('./refunds')
  await refundPaymentForCancellation({
    paymentId: payment.id,
    userId,
    reason: reason || 'Late pay after cancelled hold',
    bookingId,
  })
  return true
}

export async function confirmPaymentAndSync(
  providerRef: string,
  providerName?: string,
  opts?: { refNum?: string },
) {
  const before = await prisma.payment.findFirst({
    where: {
      providerRef,
      ...(providerName ? { provider: providerName } : {}),
    },
    include: {
      booking: { select: { id: true, status: true, userId: true } },
      competitionEntry: { select: { id: true, status: true, athleteId: true } },
    },
  })
  const previousStatus = before?.status || ''

  // Cancelled booking removed for a re-book keeps its detached payment (staleBooking.ts).
  const detachedFromBookingId = before && !before.bookingId
    ? parsePaymentMetadata(before.metadataJson).detachedFromBookingId
    : undefined
  const cancelledHold = before?.booking?.status === 'CANCELLED' || typeof detachedFromBookingId === 'string'

  // Hold already released — verify with bank then refund; never revive the booking.
  if (before && cancelledHold) {
    const refundUserId = before.userId || before.booking?.userId
    const refundBookingId = before.booking?.id
    if (before.status === 'REFUNDED' || before.status === 'FAILED') {
      return toSafeIntent(before)
    }
    if (before.status === 'PAID') {
      const { refundPaymentForCancellation } = await import('./refunds')
      await refundPaymentForCancellation({
        paymentId: before.id,
        userId: refundUserId,
        reason: 'Late pay after cancelled hold',
        bookingId: refundBookingId,
      })
      const after = await prisma.payment.findUnique({ where: { id: before.id } })
      return toSafeIntent(after || before)
    }

    const service = getPaymentService(providerName)
    const intent = await service.confirm(providerRef, opts)
    await syncPaymentToParent(intent.id)
    if (intent.status === 'PAID') {
      const { refundPaymentForCancellation } = await import('./refunds')
      await refundPaymentForCancellation({
        paymentId: intent.id,
        userId: refundUserId,
        reason: 'Late pay after cancelled hold',
        bookingId: refundBookingId,
      })
      const after = await prisma.payment.findUnique({ where: { id: intent.id } })
      return toSafeIntent(after || { ...intent, status: 'REFUNDED', providerRef: intent.providerRef ?? null })
    }
    return intent
  }

  // Competition entry cancelled/expired (paymentId often nulled) — verify-then-refund; never revive.
  if (before?.purpose === 'competition') {
    const { findCompetitionLatePayTarget } = await import('./competitions')
    const lateTarget = await findCompetitionLatePayTarget(before)
    if (lateTarget) {
      if (before.status === 'REFUNDED') {
        return toSafeIntent(before)
      }
      if (before.status === 'PAID') {
        const { refundPaymentForCancellation } = await import('./refunds')
        await refundPaymentForCancellation({
          paymentId: before.id,
          userId: lateTarget.userId || before.userId,
          reason: 'Late pay after cancelled competition entry',
        })
        const after = await prisma.payment.findUnique({ where: { id: before.id } })
        return toSafeIntent(after || before)
      }

      // PENDING_ONLINE or FAILED (expire marks FAILED) — still verify; bank may have settled.
      const service = getPaymentService(providerName)
      const intent = await service.confirm(providerRef, opts)
      await syncPaymentToParent(intent.id)
      if (intent.status === 'PAID') {
        const { refundPaymentForCancellation } = await import('./refunds')
        await refundPaymentForCancellation({
          paymentId: intent.id,
          userId: lateTarget.userId || before.userId,
          reason: 'Late pay after cancelled competition entry',
        })
        const after = await prisma.payment.findUnique({ where: { id: intent.id } })
        return toSafeIntent(after || { ...intent, status: 'REFUNDED', providerRef: intent.providerRef ?? null })
      }
      return intent
    }
  }

  const service = getPaymentService(providerName)
  const intent = await service.confirm(providerRef, opts)
  if (intent.status !== 'PAID') {
    await syncPaymentToParent(intent.id)
  }
  if (intent.status === 'PAID') {
    const racedCancelRefund = await refundLatePayIfParentCancelled(intent.id)
    if (racedCancelRefund) {
      const after = await prisma.payment.findUnique({ where: { id: intent.id } })
      return toSafeIntent(after || { ...intent, status: 'REFUNDED', providerRef: intent.providerRef ?? null })
    }
    await runPaidBookkeepingThenNotify(intent.id, previousStatus, async () => {
      await syncPaymentToParent(intent.id)
      const { enqueueMoneyJobsForPaidPayment } = await import('./moneyJobs')
      await enqueueMoneyJobsForPaidPayment(intent.id)
      const { promoteSplitPayAmountOnPaid } = await import('./splitPayWallet')
      await promoteSplitPayAmountOnPaid(intent.id)
      await creditWalletForTopUpPayment(intent.id, previousStatus)
      await creditOwnerForPaidPayment(intent.id, previousStatus)
      const { markMoneyJobsDoneForPaidPayment } = await import('./moneyJobs')
      await markMoneyJobsDoneForPaidPayment(intent.id)
      await syncCompetitionEntryOnPayment(intent.id)
      await syncOpenMatchShareOnPayment(intent.id)
    })
    if (before?.purpose === 'topup' && previousStatus !== 'PAID') {
      try {
        const user = before.userId
          ? await prisma.user.findUnique({
              where: { id: before.userId },
              select: { name: true, phone: true },
            })
          : null
        await notifyAdminWalletTopUp({
          amount: intent.amount,
          userName: user?.name,
          userPhone: user?.phone,
          paymentId: intent.id,
        })
      } catch (err) {
        console.error('[paymentSync:adminTopUpSms]', intent.id, err)
      }
    }
  }
  return intent
}

export type MarkPaymentFailedOpts = {
  failReason?: string
}

/** Mark payment FAILED (user cancel / bank decline / verify failure). Idempotent. */
export async function markPaymentFailedAndSync(
  providerRef: string,
  providerName?: string,
  opts?: MarkPaymentFailedOpts,
) {
  const payment = await prisma.payment.findFirst({
    where: {
      providerRef,
      ...(providerName ? { provider: providerName } : {}),
    },
  })
  if (!payment) return null
  if (payment.status === 'PAID' || payment.status === 'REFUNDED' || payment.status === 'SUPERSEDED') {
    // Never downgrade a settled or replaced payment from a late NOK callback.
    return toSafeIntent(payment)
  }
  if (payment.status === 'FAILED') {
    const { releaseSplitWalletDebit } = await import('./splitPayWallet')
    await releaseSplitWalletDebit(payment.id)
    return toSafeIntent(payment)
  }
  // Verify in flight or a bound capture: keep the row payable and keep the wallet share.
  if (shouldPreserveUnsettledCapture(payment)) return toSafeIntent(payment)
  const meta = parsePaymentMetadata(payment.metadataJson)
  const failReason = opts?.failReason?.trim()
  const claimed = await prisma.payment.updateMany({
    where: {
      id: payment.id,
      status: { in: ['PENDING_ONLINE', 'PAY_AT_CLUB', 'PENDING_AT_CLUB'] },
      gatewayRef: null,
    },
    data: {
      status: 'FAILED',
      ...(failReason
        ? {
            metadataJson: JSON.stringify({
              ...meta,
              failReason,
              gatewayAbandonedAt: new Date().toISOString(),
            }),
          }
        : {}),
    },
  })
  if (claimed.count !== 1) {
    const fresh = await prisma.payment.findUnique({ where: { id: payment.id } })
    return fresh ? toSafeIntent(fresh) : null
  }
  const { releaseSplitWalletDebit } = await import('./splitPayWallet')
  await releaseSplitWalletDebit(payment.id)
  await syncPaymentToParent(payment.id)
  return toSafeIntent({ ...payment, status: 'FAILED' })
}

function toSafeIntent(payment: {
  id: string
  amount: number
  status: string
  provider: string
  providerRef: string | null
}) {
  return {
    id: payment.id,
    amount: payment.amount,
    status: payment.status,
    provider: payment.provider,
    providerRef: payment.providerRef,
  }
}
