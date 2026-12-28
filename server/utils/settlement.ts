/**
 * Settlement IO: club/coach wallet credit, clawback, withdraw requests.
 * Pure math (splitSettlement, cashout eligibility) is in shared/settlement.ts.
 */
import type { ClubWalletTransactionType, Prisma } from '@prisma/client'
import {
  isSeriesPaymentGroup,
  parseSeriesPaymentMeta,
} from '#shared/athleteSeason.ts'
import {
  isSettlementCashoutEligible,
  resolveClubCommissionBps,
  resolveCoachCommissionBps,
  resolveCoachCourtCommissionBps,
  splitSettlement,
  sumEligibleSettlementNet,
} from '#shared/settlement.ts'
import { loadPlatformCommissionSettings } from './platformCommission.ts'
import {
  allocateSessionNets,
  lastSessionDate,
  seasonUnlockDelta,
  targetSeasonUnlockedNet,
  type SeasonUnlockSession,
} from '#shared/seasonSettlementUnlock.ts'
import { addDaysToIsoDate, localDateString } from '#shared/localDate.ts'
import {
  pendingReleasesFromBuckets,
  reconcileReleaseBucketsToPending,
  type ClubPendingReleaseRow,
} from './settlementBreakdown.ts'
import { applyDebtAwareWithdrawCeiling, computeWithdrawableBalance, sumWithdrawnViaRail } from '#shared/walletTopUp.ts'
import { scheduleAdminWithdrawRequestAlert } from './adminNotify'
import { paymentIdsBlockedForWithdraw } from './reversedStillPaid'
import { notifyClubWithdrawPaid } from './withdrawPaidNotify'
import { creditWallet, debitWallet } from './wallet'
import { parsePaymentMetadata } from '#shared/cancelRefund.ts'
import {
  GIFT_VOUCHER_META_ID_KEY,
  giftVoucherAmountFromMeta,
  settlementGrossWithGiftVoucher,
} from '#shared/giftVoucher.ts'
import { ensureGiftVoucherMarketingLedger, finalizeGiftVoucherForPaidPayment } from './giftVouchers'
import { canSettleOwnerForPaidPayment } from '#shared/deskPaidGuard.ts'
import { openMatchSettlementIdempotencyKey } from '#shared/openMatch.ts'

type DbClient = Prisma.TransactionClient | typeof prisma

function parsePaymentMetaSource(metadataJson: string | null | undefined): string | null {
  if (!metadataJson) return null
  try {
    const parsed = JSON.parse(metadataJson) as { source?: unknown }
    return typeof parsed.source === 'string' ? parsed.source : null
  }
  catch {
    return null
  }
}

export async function getOrCreateClubWallet(clubId: string, db: DbClient = prisma) {
  return db.clubWallet.upsert({
    where: { clubId },
    update: {},
    create: { clubId },
  })
}

export async function getClubWalletBalance(clubId: string) {
  const wallet = await prisma.clubWallet.findUnique({ where: { clubId } })
  return wallet?.balance ?? 0
}

/**
 * Same rules as pendingClassBalance in getClubWithdrawableBalance, bucketed by Tehran release day.
 */
async function computeClubSettlementBreakdown(
  entries: Array<{ paymentId: string; ownerNet: number; classDate: string | null }>,
  opts: {
    now: Date
    db: DbClient
    partialByPayment: Map<string, number>
    blockedIds: Set<string>
  },
): Promise<{ eligible: number; pending: number; releaseBuckets: Map<string, number> }> {
  let eligible = 0
  let pending = 0
  const releaseBuckets = new Map<string, number>()

  for (const entry of entries) {
    if (opts.blockedIds.has(entry.paymentId)) continue
    const remainingNet = Math.max(0, entry.ownerNet - (opts.partialByPayment.get(entry.paymentId) || 0))
    if (remainingNet <= 0) continue

    const sessions = await loadSeasonUnlockSessionsForPayment(entry.paymentId, opts.db)
    if (sessions && sessions.length > 1) {
      const unlockedTarget = Math.min(
        remainingNet,
        targetSeasonUnlockedNet({ ownerNet: entry.ownerNet, sessions, now: opts.now }),
      )
      eligible += unlockedTarget
      const entryPending = Math.max(0, remainingNet - unlockedTarget)
      pending += entryPending
      if (entryPending > 0) {
        const shares = allocateSessionNets(remainingNet, sessions)
        const ineligible: Array<{ releaseDate: string; share: number }> = []
        let ineligibleSum = 0
        for (const row of sessions) {
          if (row.cancelled) continue
          if (isSettlementCashoutEligible(row.date, opts.now)) continue
          const share = shares.get(row.bookingId) || 0
          if (share <= 0) continue
          const classDay = (row.date || '').trim()
          if (!classDay) continue
          ineligibleSum += share
          ineligible.push({ releaseDate: addDaysToIsoDate(classDay, 1), share })
        }
        if (ineligibleSum > 0 && ineligible.length) {
          let allocated = 0
          for (let i = 0; i < ineligible.length; i += 1) {
            const row = ineligible[i]!
            const isLast = i === ineligible.length - 1
            const amount = isLast
              ? Math.max(0, entryPending - allocated)
              : Math.floor((entryPending * row.share) / ineligibleSum)
            allocated += amount
            if (amount > 0) {
              releaseBuckets.set(row.releaseDate, (releaseBuckets.get(row.releaseDate) || 0) + amount)
            }
          }
        } else {
          const last = lastSessionDate(sessions.filter((row) => !row.cancelled))
          if (last) {
            const releaseDate = addDaysToIsoDate(last, 1)
            releaseBuckets.set(releaseDate, (releaseBuckets.get(releaseDate) || 0) + entryPending)
          }
        }
      }
      continue
    }

    const single = sumEligibleSettlementNet(
      [{ ownerNet: remainingNet, classDate: entry.classDate }],
      opts.now,
    )
    eligible += single.eligible
    pending += single.pending
    if (single.pending > 0) {
      const classDay = (entry.classDate || '').trim()
      if (classDay) {
        const releaseDate = addDaysToIsoDate(classDay, 1)
        releaseBuckets.set(releaseDate, (releaseBuckets.get(releaseDate) || 0) + single.pending)
      }
    }
  }

  reconcileReleaseBucketsToPending(releaseBuckets, pending)
  return { eligible, pending, releaseBuckets }
}

async function sumClubWithdrawnViaRail(walletId: string, db: DbClient) {
  const rows = await db.clubWalletTransaction.findMany({
    where: { walletId, type: { in: ['WITHDRAW_HOLD', 'WITHDRAW_RELEASE'] } },
    select: { amount: true, type: true },
  })
  let holdAbs = 0
  let releaseSum = 0
  for (const row of rows) {
    if (row.type === 'WITHDRAW_HOLD') holdAbs += Math.abs(row.amount)
    else releaseSum += Math.max(0, row.amount)
  }
  return sumWithdrawnViaRail(holdAbs, releaseSum)
}

async function loadSeasonUnlockSessionsForPayment(
  paymentId: string,
  db: DbClient,
): Promise<SeasonUnlockSession[] | null> {
  const payment = await db.payment.findUnique({
    where: { id: paymentId },
    select: {
      metadataJson: true,
      bookingId: true,
      booking: { select: { id: true, status: true, slot: { select: { date: true, price: true } } } },
    },
  })
  if (!payment?.bookingId || !payment.booking) return null
  const meta = parseSeriesPaymentMeta(payment.metadataJson)
  if (!isSeriesPaymentGroup(meta)) return null

  const primaryId = meta.groupPrimaryBookingId || meta.coveredByBookingId || payment.bookingId
  const ids = [...new Set([
    primaryId,
    ...(meta.groupSiblingBookingIds || []),
    payment.bookingId,
  ].filter((id): id is string => Boolean(id)))]

  const bookings = await db.booking.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      status: true,
      slot: { select: { date: true, price: true } },
      payment: { select: { metadataJson: true } },
    },
  })
  if (bookings.length <= 1) return null

  return bookings
    .map((row) => {
      const sessionMeta = parseSeriesPaymentMeta(row.payment?.metadataJson)
      const sessionPrice = typeof sessionMeta.sessionPrice === 'number' && sessionMeta.sessionPrice > 0
        ? Math.floor(sessionMeta.sessionPrice)
        : (row.slot.price || 0)
      return {
        bookingId: row.id,
        date: row.slot.date,
        sessionPrice,
        cancelled: row.status === 'CANCELLED',
      } satisfies SeasonUnlockSession
    })
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
}

/** Lazy-unlock class-locked club settlement once cashout-eligible (progressive for seasons). */
export async function unlockEligibleClubSettlements(
  clubId: string,
  now = new Date(),
  db: DbClient = prisma,
) {
  const wallet = await getOrCreateClubWallet(clubId, db)
  if (wallet.lockedBalance <= 0) {
    return {
      balance: wallet.balance,
      availableBalance: wallet.availableBalance,
      lockedBalance: wallet.lockedBalance,
    }
  }

  const credits = await db.clubWalletTransaction.findMany({
    where: { walletId: wallet.id, type: 'BOOKING_CREDIT', paymentId: { not: null } },
    select: { amount: true, paymentId: true, bookingId: true },
  })
  const paymentIds = [...new Set(credits.map((c) => c.paymentId!).filter(Boolean))]
  if (!paymentIds.length) {
    return {
      balance: wallet.balance,
      availableBalance: wallet.availableBalance,
      lockedBalance: wallet.lockedBalance,
    }
  }

  const [ledgerRows, unlockRows, clawbackRows] = await Promise.all([
    db.settlementLedgerEntry.findMany({
      where: { paymentId: { in: paymentIds }, clawedBackAt: null },
      select: { paymentId: true, classDate: true, ownerNet: true },
    }),
    db.clubWalletTransaction.findMany({
      where: { walletId: wallet.id, type: 'UNLOCK', paymentId: { in: paymentIds } },
      select: { paymentId: true, amount: true, bookingId: true },
    }),
    db.clubWalletTransaction.findMany({
      where: { walletId: wallet.id, type: 'CLAWBACK', paymentId: { in: paymentIds } },
      select: { paymentId: true, amount: true },
    }),
  ])
  const ledgerByPayment = new Map(ledgerRows.map((row) => [row.paymentId, row]))
  const unlockedSumByPayment = new Map<string, number>()
  for (const row of unlockRows) {
    if (!row.paymentId) continue
    unlockedSumByPayment.set(
      row.paymentId,
      (unlockedSumByPayment.get(row.paymentId) || 0) + Math.max(0, row.amount),
    )
  }
  const clawbackByPayment = new Map<string, number>()
  for (const row of clawbackRows) {
    if (!row.paymentId) continue
    clawbackByPayment.set(
      row.paymentId,
      (clawbackByPayment.get(row.paymentId) || 0) + Math.abs(row.amount),
    )
  }

  let toUnlock = 0
  const unlockPayments: Array<{ paymentId: string, bookingId?: string | null, amount: number }> = []
  for (const paymentId of paymentIds) {
    const ledger = ledgerByPayment.get(paymentId)
    if (!ledger) continue
    const credit = credits.find((row) => row.paymentId === paymentId)
    const creditAmount = credit?.amount || ledger.ownerNet
    const already = unlockedSumByPayment.get(paymentId) || 0
    const clawed = clawbackByPayment.get(paymentId) || 0
    const remainingNet = Math.max(0, ledger.ownerNet - clawed)
    if (remainingNet <= 0 || already >= remainingNet) continue

    const sessions = await loadSeasonUnlockSessionsForPayment(paymentId, db)
    let delta = 0
    if (sessions && sessions.length > 1) {
      delta = seasonUnlockDelta({
        ownerNet: ledger.ownerNet,
        sessions,
        alreadyUnlocked: already,
        remainingNet,
        now,
      })
    }
    else {
      const classDate = ledger.classDate
      if (classDate == null) continue
      if (!isSettlementCashoutEligible(classDate, now)) continue
      delta = Math.max(0, Math.min(creditAmount, remainingNet) - already)
    }
    if (delta <= 0) continue
    toUnlock += delta
    unlockPayments.push({
      paymentId,
      bookingId: credit?.bookingId || null,
      amount: delta,
    })
  }
  if (toUnlock <= 0) {
    return {
      balance: wallet.balance,
      availableBalance: wallet.availableBalance,
      lockedBalance: wallet.lockedBalance,
    }
  }

  const amount = Math.min(toUnlock, wallet.lockedBalance)
  // Claim locked atomically — concurrent unlocks must not overshoot available.
  const claimed = await db.clubWallet.updateMany({
    where: { id: wallet.id, lockedBalance: { gte: amount } },
    data: {
      lockedBalance: { decrement: amount },
      availableBalance: { increment: amount },
    },
  })
  if (claimed.count !== 1) {
    const fresh = await getOrCreateClubWallet(clubId, db)
    return {
      balance: fresh.balance,
      availableBalance: fresh.availableBalance,
      lockedBalance: fresh.lockedBalance,
    }
  }
  let remaining = amount
  for (const row of unlockPayments) {
    if (remaining <= 0) break
    const slice = Math.min(row.amount, remaining)
    await db.clubWalletTransaction.create({
      data: {
        walletId: wallet.id,
        amount: slice,
        type: 'UNLOCK',
        paymentId: row.paymentId,
        bookingId: row.bookingId || undefined,
        note: 'Class cashout unlock',
      },
    })
    remaining -= slice
  }
  const updated = await getOrCreateClubWallet(clubId, db)
  return {
    balance: updated.balance,
    availableBalance: updated.availableBalance,
    lockedBalance: updated.lockedBalance,
  }
}

/**
 * Bank-withdrawable club balance: settlement nets for classes whose Tehran day has passed,
 * capped by availableBalance, minus prior withdraw holds/paid.
 */
export async function getClubWithdrawableBalance(
  clubId: string,
  now = new Date(),
  db: DbClient = prisma,
) {
  await unlockEligibleClubSettlements(clubId, now, db)
  const [wallet, entries] = await Promise.all([
    db.clubWallet.findUnique({
      where: { clubId },
      select: { id: true, balance: true, availableBalance: true, lockedBalance: true },
    }),
    db.settlementLedgerEntry.findMany({
      where: { clubId, clawedBackAt: null },
      select: { paymentId: true, ownerNet: true, classDate: true, clawedBackAt: true },
    }),
  ])
  const balance = wallet?.balance ?? 0
  const availableBalance = wallet?.availableBalance ?? balance
  // Series session refunds claw back pro-rata without setting clawedBackAt until fully reversed —
  // net those partial clawbacks out of each open entry so they cannot be withdrawn twice.
  const partialRows = wallet && entries.length
    ? await db.clubWalletTransaction.findMany({
        where: {
          walletId: wallet.id,
          type: 'CLAWBACK',
          paymentId: { in: entries.map((entry) => entry.paymentId) },
        },
        select: { paymentId: true, amount: true },
      })
    : []
  const partialByPayment = new Map<string, number>()
  for (const row of partialRows) {
    if (!row.paymentId) continue
    partialByPayment.set(row.paymentId, (partialByPayment.get(row.paymentId) || 0) + Math.abs(row.amount))
  }

  const blockedIds = await paymentIdsBlockedForWithdraw(
    entries.map((e) => e.paymentId),
    db as typeof prisma,
  )

  const { eligible, pending, releaseBuckets } = await computeClubSettlementBreakdown(entries, {
    now,
    db,
    partialByPayment,
    blockedIds,
  })
  const pendingReleases = pendingReleasesFromBuckets(releaseBuckets)
  // Pending class ≠ lockedBalance (locked also holds withdraw requests).
  if (availableBalance <= 0) {
    return {
      balance,
      availableBalance,
      lockedBalance: wallet?.lockedBalance ?? 0,
      withdrawableBalance: 0,
      pendingClassBalance: pending,
      pendingReleases,
    }
  }
  const withdrawnViaRail = wallet ? await sumClubWithdrawnViaRail(wallet.id, db) : 0
  const rawWithdrawable = computeWithdrawableBalance(availableBalance, eligible, 0, withdrawnViaRail)
  return {
    balance,
    availableBalance,
    lockedBalance: wallet?.lockedBalance ?? 0,
    withdrawableBalance: applyDebtAwareWithdrawCeiling(rawWithdrawable, availableBalance, balance),
    pendingClassBalance: pending,
    pendingReleases,
  }
}

async function creditClubWallet(
  clubId: string,
  amount: number,
  meta: {
    type: ClubWalletTransactionType
    paymentId?: string
    bookingId?: string
    withdrawRequestId?: string
    note?: string
    locked?: boolean
  },
  db: DbClient,
) {
  if (amount <= 0) {
    throw createError({ statusCode: 400, statusMessage: 'Credit amount must be positive' })
  }
  const wallet = await getOrCreateClubWallet(clubId, db)
  // Idempotent BOOKING_CREDIT per payment (+ booking for series) — matches WalletTransaction partial uniques.
  if (meta.paymentId && meta.type === 'BOOKING_CREDIT') {
    const existing = await db.clubWalletTransaction.findFirst({
      where: {
        paymentId: meta.paymentId,
        type: 'BOOKING_CREDIT',
        ...(meta.bookingId ? { bookingId: meta.bookingId } : { bookingId: null }),
      },
    })
    if (existing) return wallet
  }
  const intoLocked = Boolean(meta.locked)
  const updated = await db.clubWallet.update({
    where: { id: wallet.id },
    data: {
      balance: { increment: amount },
      ...(intoLocked
        ? { lockedBalance: { increment: amount } }
        : { availableBalance: { increment: amount } }),
    },
  })
  await db.clubWalletTransaction.create({
    data: {
      walletId: wallet.id,
      amount,
      type: meta.type,
      paymentId: meta.paymentId,
      bookingId: meta.bookingId,
      withdrawRequestId: meta.withdrawRequestId,
      note: meta.note,
    },
  })
  return updated
}

async function debitClubWallet(
  clubId: string,
  amount: number,
  meta: {
    type: ClubWalletTransactionType
    paymentId?: string
    bookingId?: string
    withdrawRequestId?: string
    note?: string
    allowNegative?: boolean
  },
  db: DbClient,
) {
  if (amount <= 0) {
    throw createError({ statusCode: 400, statusMessage: 'Debit amount must be positive' })
  }
  const wallet = await getOrCreateClubWallet(clubId, db)
  if (meta.allowNegative) {
    const fromLocked = Math.min(wallet.lockedBalance, amount)
    const fromAvailable = amount - fromLocked
    const updated = await db.clubWallet.update({
      where: { id: wallet.id },
      data: {
        balance: { decrement: amount },
        lockedBalance: { decrement: fromLocked },
        availableBalance: { decrement: fromAvailable },
      },
    })
    await db.clubWalletTransaction.create({
      data: {
        walletId: wallet.id,
        amount: -amount,
        type: meta.type,
        paymentId: meta.paymentId,
        bookingId: meta.bookingId,
        withdrawRequestId: meta.withdrawRequestId,
        note: meta.note,
      },
    })
    return updated
  }
  const claimed = await db.clubWallet.updateMany({
    where: { id: wallet.id, availableBalance: { gte: amount }, balance: { gte: amount } },
    data: {
      balance: { decrement: amount },
      availableBalance: { decrement: amount },
    },
  })
  if (claimed.count !== 1) {
    throw createError({ statusCode: 409, statusMessage: 'Insufficient club wallet balance' })
  }
  const updated = await db.clubWallet.findUniqueOrThrow({ where: { id: wallet.id } })
  await db.clubWalletTransaction.create({
    data: {
      walletId: wallet.id,
      amount: -amount,
      type: meta.type,
      paymentId: meta.paymentId,
      bookingId: meta.bookingId,
      withdrawRequestId: meta.withdrawRequestId,
      note: meta.note,
    },
  })
  return updated
}

async function lockClubAvailable(
  clubId: string,
  amount: number,
  meta: {
    type: ClubWalletTransactionType
    withdrawRequestId?: string
    note?: string
  },
  db: DbClient,
) {
  const wallet = await getOrCreateClubWallet(clubId, db)
  const claimed = await db.clubWallet.updateMany({
    where: { id: wallet.id, availableBalance: { gte: amount } },
    data: {
      availableBalance: { decrement: amount },
      lockedBalance: { increment: amount },
    },
  })
  if (claimed.count !== 1) {
    throw createError({ statusCode: 409, statusMessage: 'Insufficient available club wallet balance' })
  }
  const updated = await db.clubWallet.findUniqueOrThrow({ where: { id: wallet.id } })
  await db.clubWalletTransaction.create({
    data: {
      walletId: wallet.id,
      amount,
      type: meta.type,
      withdrawRequestId: meta.withdrawRequestId,
      note: meta.note,
    },
  })
  return updated
}

async function unlockClubLocked(
  clubId: string,
  amount: number,
  meta: {
    type: ClubWalletTransactionType
    withdrawRequestId?: string
    note?: string
  },
  db: DbClient,
) {
  const wallet = await getOrCreateClubWallet(clubId, db)
  const claimed = await db.clubWallet.updateMany({
    where: { id: wallet.id, lockedBalance: { gte: amount } },
    data: {
      lockedBalance: { decrement: amount },
      availableBalance: { increment: amount },
    },
  })
  if (claimed.count !== 1) {
    throw createError({ statusCode: 409, statusMessage: 'Insufficient locked club wallet balance' })
  }
  const updated = await db.clubWallet.findUniqueOrThrow({ where: { id: wallet.id } })
  await db.clubWalletTransaction.create({
    data: {
      walletId: wallet.id,
      amount,
      type: meta.type,
      withdrawRequestId: meta.withdrawRequestId,
      note: meta.note,
    },
  })
  return updated
}

async function consumeClubLocked(
  clubId: string,
  amount: number,
  meta: {
    type: ClubWalletTransactionType
    withdrawRequestId?: string
    note?: string
  },
  db: DbClient,
) {
  const wallet = await getOrCreateClubWallet(clubId, db)
  const claimed = await db.clubWallet.updateMany({
    where: { id: wallet.id, lockedBalance: { gte: amount }, balance: { gte: amount } },
    data: {
      lockedBalance: { decrement: amount },
      balance: { decrement: amount },
    },
  })
  if (claimed.count !== 1) {
    throw createError({ statusCode: 409, statusMessage: 'Insufficient locked club wallet balance' })
  }
  const updated = await db.clubWallet.findUniqueOrThrow({ where: { id: wallet.id } })
  await db.clubWalletTransaction.create({
    data: {
      walletId: wallet.id,
      amount: 0,
      type: meta.type,
      withdrawRequestId: meta.withdrawRequestId,
      note: meta.note,
    },
  })
  return updated
}

async function resolveClubIdForPayment(
  paymentId: string,
  db: DbClient,
): Promise<{ clubId: string; bookingId: string | null; classDate: string | null } | null> {
  const payment = await db.payment.findUnique({
    where: { id: paymentId },
    include: {
      booking: { include: { slot: { include: { court: true } } } },
      packageBooking: { include: { package: { select: { clubId: true, startDate: true, finishDate: true } } } },
      competitionEntry: { include: { competition: { select: { clubId: true, eventAt: true } } } },
      openMatchParticipant: {
        include: {
          openMatch: {
            select: {
              clubId: true,
              bookingId: true,
              slot: { select: { date: true } },
            },
          },
        },
      },
    },
  })
  if (!payment || payment.purpose === 'topup') return null
  if (payment.booking?.slot?.court?.clubId) {
    let classDate: string | null = payment.booking.slot.date || null
    const meta = parseSeriesPaymentMeta(payment.metadataJson)
    if (isSeriesPaymentGroup(meta)) {
      const primaryId = meta.groupPrimaryBookingId || meta.coveredByBookingId || payment.booking.id
      const ids = [...new Set([
        primaryId,
        ...(meta.groupSiblingBookingIds || []),
        payment.booking.id,
      ].filter((id): id is string => Boolean(id)))]
      if (ids.length > 1) {
        const slots = await db.booking.findMany({
          where: { id: { in: ids } },
          select: { slot: { select: { date: true } } },
        })
        classDate = lastSessionDate(
          slots.map((row, i) => ({
            bookingId: String(i),
            date: row.slot.date,
            sessionPrice: 1,
            cancelled: false,
          })),
        ) || classDate
      }
    }
    return {
      clubId: payment.booking.slot.court.clubId,
      bookingId: payment.booking.id,
      classDate,
    }
  }
  if (payment.packageBooking?.package?.clubId) {
    const pkg = payment.packageBooking.package
    const classDate = (pkg.startDate || pkg.finishDate || '').trim() || null
    return {
      clubId: pkg.clubId,
      bookingId: payment.packageBookingId,
      classDate,
    }
  }
  if (payment.competitionEntry?.competition?.clubId) {
    const competition = payment.competitionEntry.competition
    const classDate = competition.eventAt
      ? localDateString(competition.eventAt)
      : null
    return {
      clubId: competition.clubId,
      bookingId: payment.competitionEntry.id,
      classDate,
    }
  }
  // Open-match shares / tooling: resolve club via participant → match (settlement still uses booking-linked row).
  const om = payment.openMatchParticipant?.openMatch
  if (om?.clubId) {
    return {
      clubId: om.clubId,
      bookingId: om.bookingId,
      classDate: om.slot?.date || null,
    }
  }
  const meta = parsePaymentMetadata(payment.metadataJson)
  if (meta.openMatchId) {
    const match = await db.openMatch.findUnique({
      where: { id: String(meta.openMatchId) },
      select: { clubId: true, bookingId: true, slot: { select: { date: true } } },
    })
    if (match?.clubId) {
      return {
        clubId: match.clubId,
        bookingId: match.bookingId,
        classDate: match.slot?.date || null,
      }
    }
  }
  return null
}

async function resolveCoachForLessonPayment(
  paymentId: string,
  db: DbClient,
): Promise<{ coachId: string; userId: string; coachSessionId: string; classDate: string | null } | null> {
  const payment = await db.payment.findUnique({
    where: { id: paymentId },
    include: {
      coachSession: { include: { coach: { select: { id: true, userId: true } } } },
    },
  })
  if (!payment?.coachSessionId || !payment.coachSession) return null
  const userId = payment.coachSession.coach.userId
  if (!userId) return null
  return {
    coachId: payment.coachSession.coach.id,
    userId,
    coachSessionId: payment.coachSessionId,
    classDate: payment.coachSession.date || null,
  }
}

/**
 * Credit payee net-after-commission when a payment becomes PAID.
 * - Coach lesson fees → coach user wallet (COACH_COMMISSION_BPS / platform default 0%).
 * - Club bookings / packages / competition entries / coach-lesson-court → club wallet
 *   (coach lesson-court uses coachCourtCommissionBps / half default).
 * Court/coach class settlements store classDate; cashout opens the Tehran day after.
 * Idempotent on paymentId via SettlementLedgerEntry unique constraint.
 */
export async function creditOwnerForPaidPayment(
  paymentId: string,
  previousStatus?: string,
  db: DbClient = prisma,
) {
  if (previousStatus === 'PAID') {
    return { credited: false as const, reason: 'already_paid' as const }
  }

  const payment = await db.payment.findUnique({ where: { id: paymentId } })
  if (!payment || payment.status !== 'PAID' || payment.purpose === 'topup') {
    return { credited: false as const, reason: 'not_paid_booking' as const }
  }
  await finalizeGiftVoucherForPaidPayment(paymentId, db)
  // Athlete open-match shares settle once on match confirm (see settleOpenMatchOnConfirm).
  if (payment.purpose === 'open_match') {
    const meta = parsePaymentMetadata(payment.metadataJson)
    if (meta.openMatchSettlement !== true) {
      return { credited: false as const, reason: 'deferred_open_match' as const }
    }
  }
  // Desk cash / complimentary never entered platform float — do not create withdrawable liability.
  if (payment.method === 'CASH') {
    return { credited: false as const, reason: 'cash_not_settled' as const }
  }
  // Manual/desk IPG+PAID without a verified (or simulated) capture must not credit the club or coach wallet.
  if (payment.method === 'IPG' && !canSettleOwnerForPaidPayment(payment)) {
    return { credited: false as const, reason: 'ipg_unverified' as const }
  }

  const platformSettings = await loadPlatformCommissionSettings(db)
  const platformCommissionBps = platformSettings.commissionBps

  const existing = await db.settlementLedgerEntry.findUnique({ where: { paymentId } })
  if (existing) {
    return {
      credited: false as const,
      reason: 'already_settled' as const,
      entry: existing,
    }
  }

  // Lesson fee paid by athlete → coach receives net after platform commission.
  if (payment.coachSessionId) {
    const coachPayee = await resolveCoachForLessonPayment(paymentId, db)
    if (!coachPayee) {
      return { credited: false as const, reason: 'no_coach_user' as const }
    }
    const split = splitSettlement(payment.amount, resolveCoachCommissionBps(undefined, platformCommissionBps))
    const lockUntilClass = Boolean(coachPayee.classDate)

    const runCoach = async (tx: Prisma.TransactionClient) => {
      const raced = await tx.settlementLedgerEntry.findUnique({ where: { paymentId } })
      if (raced) return { credited: false as const, reason: 'already_settled' as const, entry: raced }

      const entry = await tx.settlementLedgerEntry.create({
        data: {
          coachId: coachPayee.coachId,
          paymentId,
          bookingId: coachPayee.coachSessionId,
          classDate: coachPayee.classDate,
          gross: split.gross,
          commissionBps: split.commissionBps,
          commission: split.commission,
          ownerNet: split.ownerNet,
        },
      })

      if (split.ownerNet > 0) {
        await creditWallet(coachPayee.userId, split.ownerNet, {
          type: 'SETTLEMENT_CREDIT',
          paymentId,
          bookingId: coachPayee.coachSessionId,
          note: `Coach lesson settlement net (commission ${split.commission})`,
          locked: lockUntilClass,
        }, tx)
      }

      return { credited: true as const, reason: 'ok' as const, entry, split, payee: 'coach' as const }
    }

    if (db === prisma) {
      return prisma.$transaction(runCoach)
    }
    return runCoach(db as Prisma.TransactionClient)
  }

  const resolved = await resolveClubIdForPayment(paymentId, db)
  if (!resolved) {
    return { credited: false as const, reason: 'no_club' as const }
  }

  // Coach lesson-court: coach wallet was debited gross; club settlement uses a lower commission
  // than athlete court bookings (default half of club rate). Forge guard: linked CoachSession required.
  const metaSource = parsePaymentMetaSource(payment.metadataJson)
  const club = await db.club.findUnique({
    where: { id: resolved.clubId },
    select: { commissionBps: true, coachCourtCommissionBps: true },
  })
  let coachLessonCourt = false
  if (metaSource === 'coach-lesson-court' && payment.bookingId) {
    const linked = await db.coachSession.findFirst({
      where: { courtBookingId: payment.bookingId },
      select: { id: true },
    })
    coachLessonCourt = Boolean(linked)
  }
  const bps = coachLessonCourt
    ? resolveCoachCourtCommissionBps({
        clubCommissionBps: club?.commissionBps,
        platformCommissionBps,
        platformCoachCourtCommissionBps: platformSettings.coachCourtCommissionBps,
        clubCoachCourtCommissionBps: club?.coachCourtCommissionBps,
      })
    : resolveClubCommissionBps(club?.commissionBps, platformCommissionBps)
  const paymentMeta = parsePaymentMetadata(payment.metadataJson)
  const settlementGross = settlementGrossWithGiftVoucher(payment.amount, paymentMeta)
  const split = splitSettlement(settlementGross, bps)
  const lockUntilClass = Boolean(resolved.classDate)
  const giftVoucherId = typeof paymentMeta[GIFT_VOUCHER_META_ID_KEY] === 'string'
    ? paymentMeta[GIFT_VOUCHER_META_ID_KEY]
    : ''
  const giftVoucherAmount = giftVoucherAmountFromMeta(paymentMeta)

  const run = async (tx: Prisma.TransactionClient) => {
    const raced = await tx.settlementLedgerEntry.findUnique({ where: { paymentId } })
    if (raced) return { credited: false as const, reason: 'already_settled' as const, entry: raced }

    const entry = await tx.settlementLedgerEntry.create({
      data: {
        clubId: resolved.clubId,
        paymentId,
        bookingId: resolved.bookingId,
        classDate: resolved.classDate,
        gross: split.gross,
        commissionBps: split.commissionBps,
        commission: split.commission,
        ownerNet: split.ownerNet,
      },
    })

    if (split.ownerNet > 0) {
      await creditClubWallet(resolved.clubId, split.ownerNet, {
        type: 'BOOKING_CREDIT',
        paymentId,
        bookingId: resolved.bookingId || undefined,
        note: `Settlement net (commission ${split.commission})`,
        locked: lockUntilClass,
      }, tx)
    }

    if (giftVoucherId && giftVoucherAmount > 0) {
      const code = await tx.giftVoucherCode.findUnique({
        where: { id: giftVoucherId },
        select: { id: true, campaignId: true },
      })
      if (code) {
        await ensureGiftVoucherMarketingLedger(tx, {
          giftVoucherCodeId: code.id,
          paymentId,
          campaignId: code.campaignId,
          amountToman: giftVoucherAmount,
        })
      }
    }

    return { credited: true as const, reason: 'ok' as const, entry, split, payee: 'club' as const }
  }

  if (db === prisma) {
    return prisma.$transaction(run)
  }
  return run(db as Prisma.TransactionClient)
}

/**
 * SPLIT_ONLINE: credit the club once for slotTotalPrice when the match confirms.
 * Creates (or reuses) a booking-linked settlement payment, then runs normal club settle.
 * Athlete share payments (purpose=open_match) stay deferred until this runs.
 */
export async function settleOpenMatchOnConfirm(
  openMatchId: string,
  db: DbClient = prisma,
  opts?: { allowPreConfirm?: boolean },
) {
  const match = await db.openMatch.findUnique({
    where: { id: openMatchId },
    include: {
      booking: { include: { payment: true, slot: { select: { date: true } } } },
      slot: { select: { date: true } },
    },
  })
  if (!match || match.paymentMode !== 'SPLIT_ONLINE') {
    return { settled: false as const, reason: 'not_split' as const }
  }
  const statusOk = match.status === 'CONFIRMED'
    || match.status === 'COMPLETED'
    || (opts?.allowPreConfirm === true && (match.status === 'FULL' || match.status === 'OPEN'))
  if (!statusOk) {
    return { settled: false as const, reason: 'not_confirmed' as const }
  }

  const amount = Math.max(0, Math.floor(match.slotTotalPrice))
  if (amount <= 0) {
    return { settled: false as const, reason: 'zero_amount' as const }
  }

  const settleMeta = {
    openMatchSettlement: true as const,
    openMatchId: match.id,
    walletCheckout: true as const,
  }
  const settleIdempotencyKey = openMatchSettlementIdempotencyKey(match.id)

  // Prefer an existing settlement payment for this match (idempotent retries).
  const existingSettlement = await db.payment.findFirst({
    where: {
      OR: [
        { idempotencyKey: settleIdempotencyKey },
        {
          bookingId: match.bookingId,
          status: 'PAID',
        },
      ],
    },
    orderBy: { createdAt: 'asc' },
  })
  const creditAndEnqueueSettlement = async (paymentId: string) => {
    const credit = await creditOwnerForPaidPayment(paymentId, undefined, db)
    // Settlement-flagged open_match / booking rows can retry via money-jobs if credit lagged.
    try {
      const { enqueueMoneyJobsForPaidPayment } = await import('./moneyJobs')
      await enqueueMoneyJobsForPaidPayment(paymentId, db)
    }
    catch (err) {
      console.error('[openMatch:settleEnqueue]', match.id, err)
    }
    return {
      settled: credit.credited || credit.reason === 'already_settled',
      reason: credit.reason,
      paymentId,
    }
  }

  if (existingSettlement) {
    const meta = parsePaymentMetadata(existingSettlement.metadataJson)
    if (meta.openMatchSettlement === true && existingSettlement.status === 'PAID') {
      return creditAndEnqueueSettlement(existingSettlement.id)
    }
  }

  let settlementPaymentId = match.booking.payment?.id || null
  if (settlementPaymentId) {
    const existingMeta = parsePaymentMetadata(match.booking.payment?.metadataJson)
    if (existingMeta.openMatchSettlement === true && match.booking.payment?.status === 'PAID') {
      return creditAndEnqueueSettlement(settlementPaymentId)
    }
    // Non-settlement row on the booking (placeholder / stray). Unlink if not PAID so we can attach.
    // If PAID (unexpected on SPLIT), leave it alone and settle via a booking-free settlement row.
    if (match.booking.payment && existingMeta.openMatchSettlement !== true) {
      const foreign = match.booking.payment
      if (foreign.status === 'PAID') {
        settlementPaymentId = null
      }
      else {
        await db.payment.update({
          where: { id: foreign.id },
          data: {
            bookingId: null,
            status: ['PENDING_ONLINE', 'PENDING_AT_CLUB', 'PAY_AT_CLUB'].includes(foreign.status)
              ? 'SUPERSEDED'
              : foreign.status,
            metadataJson: JSON.stringify({
              ...existingMeta,
              supersededForOpenMatchSettlement: true,
              openMatchId: match.id,
            }),
          },
        })
        settlementPaymentId = null
      }
    }
  }

  const bookingTakenByForeignPaid = Boolean(
    match.booking.payment
    && parsePaymentMetadata(match.booking.payment.metadataJson).openMatchSettlement !== true
    && match.booking.payment.status === 'PAID',
  )

  if (!settlementPaymentId) {
    try {
      const created = await db.payment.create({
        data: {
          amount,
          method: 'PAID',
          status: 'PAID',
          provider: 'pay_at_club',
          purpose: bookingTakenByForeignPaid ? 'open_match' : 'booking',
          // When booking already has a PAID foreign payment, settle without bookingId and
          // resolve the club via openMatchId metadata / participant.
          bookingId: bookingTakenByForeignPaid ? null : match.bookingId,
          idempotencyKey: settleIdempotencyKey,
          metadataJson: JSON.stringify(settleMeta),
        },
      })
      settlementPaymentId = created.id
    }
    catch (err) {
      // Unique idempotency race — reuse existing settlement row.
      const raced = await db.payment.findUnique({ where: { idempotencyKey: settleIdempotencyKey } })
      if (!raced) throw err
      settlementPaymentId = raced.id
    }
  }
  else {
    await db.payment.update({
      where: { id: settlementPaymentId },
      data: {
        amount,
        method: 'PAID',
        status: 'PAID',
        provider: 'pay_at_club',
        idempotencyKey: settleIdempotencyKey,
        metadataJson: JSON.stringify(settleMeta),
      },
    })
  }

  await db.booking.update({
    where: { id: match.bookingId },
    data: { paymentStatus: 'PAID', paymentMethod: 'PAID' },
  })

  return creditAndEnqueueSettlement(settlementPaymentId)
}

/**
 * Reverse payee credit after cancel/refund. Idempotent via clawedBackAt.
 * Club: allows negative club balance. Coach: allows negative user wallet.
 */
export async function clawbackOwnerForPayment(paymentId: string, db: DbClient = prisma) {
  const entry = await db.settlementLedgerEntry.findUnique({ where: { paymentId } })
  if (!entry) {
    return { clawed: false as const, reason: 'no_entry' as const }
  }
  if (entry.clawedBackAt) {
    return { clawed: false as const, reason: 'already_clawed' as const, entry }
  }

  const run = async (tx: Prisma.TransactionClient) => {
    const current = await tx.settlementLedgerEntry.findUnique({ where: { paymentId } })
    if (!current || current.clawedBackAt) {
      return { clawed: false as const, reason: 'already_clawed' as const, entry: current }
    }

    // Conditional claim: a concurrent clawback that already set clawedBackAt must not debit twice.
    const claimed = await tx.settlementLedgerEntry.updateMany({
      where: { id: current.id, clawedBackAt: null },
      data: {
        clawedBackAt: new Date(),
        // Athlete is refunded gross elsewhere. This records the platform slice
        // (gross - ownerNet) so the two liabilities add up. Does not change the clawback amount.
        commissionReversed: current.commission,
      },
    })
    if (claimed.count !== 1) {
      return { clawed: false as const, reason: 'already_clawed' as const, entry: current }
    }

    // Payee returns only what it was credited (platform refunds its own commission from float),
    // minus whatever series-session partial clawbacks already took.
    const prior = current.coachId
      ? await tx.walletTransaction.aggregate({
          where: { paymentId, type: 'SETTLEMENT_CLAWBACK' },
          _sum: { amount: true },
        })
      : await tx.clubWalletTransaction.aggregate({
          where: { paymentId, type: 'CLAWBACK' },
          _sum: { amount: true },
        })
    const clawbackAmount = Math.max(0, current.ownerNet - Math.abs(prior._sum.amount || 0))

    if (clawbackAmount > 0 && current.coachId) {
      const coach = await tx.coach.findUnique({
        where: { id: current.coachId },
        select: { userId: true },
      })
      if (coach?.userId) {
        await debitWallet(coach.userId, clawbackAmount, {
          type: 'SETTLEMENT_CLAWBACK',
          paymentId,
          bookingId: current.bookingId || undefined,
          note: 'Coach lesson cancel clawback',
          allowNegative: true,
        }, tx)
      }
    }
    else if (clawbackAmount > 0 && current.clubId) {
      await debitClubWallet(current.clubId, clawbackAmount, {
        type: 'CLAWBACK',
        paymentId,
        bookingId: current.bookingId || undefined,
        note: 'Cancel clawback',
        allowNegative: true,
      }, tx)
    }

    return { clawed: true as const, reason: 'ok' as const, entry: current }
  }

  if (db === prisma) {
    return prisma.$transaction(run)
  }
  return run(db as Prisma.TransactionClient)
}

/**
 * Pro-rata clawback for series session refunds. Append-only; sets clawedBackAt only when
 * cumulative clawbacks reach ownerNet. Idempotent on (paymentId, bookingId, CLAWBACK type).
 */
export async function clawbackOwnerPartialForPayment(opts: {
  paymentId: string
  grossRefundAmount: number
  bookingId: string
  db?: DbClient
}) {
  const db = opts.db || prisma
  const entry = await db.settlementLedgerEntry.findUnique({ where: { paymentId: opts.paymentId } })
  if (!entry) {
    return { clawed: false as const, reason: 'no_entry' as const, amount: 0 }
  }
  if (entry.clawedBackAt) {
    return { clawed: false as const, reason: 'already_clawed' as const, amount: 0, entry }
  }
  if (entry.gross <= 0 || opts.grossRefundAmount <= 0) {
    return { clawed: false as const, reason: 'zero' as const, amount: 0, entry }
  }

  const run = async (tx: Prisma.TransactionClient) => {
    const current = await tx.settlementLedgerEntry.findUnique({ where: { paymentId: opts.paymentId } })
    if (!current || current.clawedBackAt) {
      return { clawed: false as const, reason: 'already_clawed' as const, amount: 0, entry: current }
    }

    if (current.clubId) {
      const existing = await tx.clubWalletTransaction.findFirst({
        where: {
          paymentId: opts.paymentId,
          bookingId: opts.bookingId,
          type: 'CLAWBACK',
        },
      })
      if (existing) {
        return { clawed: false as const, reason: 'already_session' as const, amount: 0, entry: current }
      }
    }
    else if (current.coachId) {
      const coach = await tx.coach.findUnique({
        where: { id: current.coachId },
        select: { userId: true },
      })
      if (coach?.userId) {
        const wallet = await tx.wallet.findUnique({ where: { userId: coach.userId } })
        if (wallet) {
          const existing = await tx.walletTransaction.findFirst({
            where: {
              walletId: wallet.id,
              paymentId: opts.paymentId,
              bookingId: opts.bookingId,
              type: 'SETTLEMENT_CLAWBACK',
            },
          })
          if (existing) {
            return { clawed: false as const, reason: 'already_session' as const, amount: 0, entry: current }
          }
        }
      }
    }

    const priorClub = current.clubId
      ? await tx.clubWalletTransaction.findMany({
          where: { paymentId: opts.paymentId, type: 'CLAWBACK' },
          select: { amount: true },
        })
      : []
    const priorCoach = current.coachId
      ? await tx.walletTransaction.findMany({
          where: { paymentId: opts.paymentId, type: 'SETTLEMENT_CLAWBACK' },
          select: { amount: true },
        })
      : []
    const alreadyClawed = [...priorClub, ...priorCoach].reduce((sum, row) => sum + Math.abs(row.amount), 0)
    const clawCap = current.ownerNet
    const remaining = Math.max(0, clawCap - alreadyClawed)
    if (remaining <= 0) {
      await tx.settlementLedgerEntry.update({
        where: { id: current.id },
        data: { clawedBackAt: new Date() },
      })
      return { clawed: false as const, reason: 'already_clawed' as const, amount: 0, entry: current }
    }

    const proportional = Math.floor((current.ownerNet * opts.grossRefundAmount) / current.gross)
    const net = Math.min(remaining, Math.max(0, proportional))
    if (net <= 0) {
      return { clawed: false as const, reason: 'zero' as const, amount: 0, entry: current }
    }

    if (current.coachId) {
      const coach = await tx.coach.findUnique({
        where: { id: current.coachId },
        select: { userId: true },
      })
      if (coach?.userId) {
        await debitWallet(coach.userId, net, {
          type: 'SETTLEMENT_CLAWBACK',
          paymentId: opts.paymentId,
          bookingId: opts.bookingId,
          note: 'Series session cancel clawback',
          allowNegative: true,
        }, tx)
      }
    }
    else if (current.clubId) {
      await debitClubWallet(current.clubId, net, {
        type: 'CLAWBACK',
        paymentId: opts.paymentId,
        bookingId: opts.bookingId,
        note: 'Series session cancel clawback',
        allowNegative: true,
      }, tx)
    }

    const fullyClawed = alreadyClawed + net >= clawCap
    await tx.settlementLedgerEntry.update({
      where: { id: current.id },
      data: fullyClawed
        ? { clawedBackAt: new Date(), commissionReversed: current.commission }
        : { commissionReversed: { increment: Math.max(0, opts.grossRefundAmount - net) } },
    })

    return { clawed: true as const, reason: 'ok' as const, amount: net, entry: current }
  }

  if (db === prisma) {
    return prisma.$transaction(run)
  }
  return run(db as Prisma.TransactionClient)
}

/**
 * Move club funds that already exist (available, then locked settlement) to pay a
 * competition wallet prize. Rejects when balance cannot cover the prize. Never goes negative.
 */
export async function debitClubWalletForPrize(
  clubId: string,
  amount: number,
  note: string,
  db: DbClient,
) {
  if (amount <= 0) return { debited: false as const }
  const wallet = await getOrCreateClubWallet(clubId, db)
  const fromLocked = Math.min(wallet.lockedBalance, amount)
  const fromAvailable = amount - fromLocked
  if (wallet.balance < amount || fromAvailable > wallet.availableBalance) {
    throw createError({ statusCode: 409, statusMessage: 'PRIZE_UNFUNDED' })
  }
  const claimed = await db.clubWallet.updateMany({
    where: {
      id: wallet.id,
      balance: { gte: amount },
      lockedBalance: { gte: fromLocked },
      availableBalance: { gte: fromAvailable },
    },
    data: {
      balance: { decrement: amount },
      lockedBalance: { decrement: fromLocked },
      availableBalance: { decrement: fromAvailable },
    },
  })
  if (claimed.count !== 1) {
    throw createError({ statusCode: 409, statusMessage: 'PRIZE_UNFUNDED' })
  }
  await db.clubWalletTransaction.create({
    data: {
      walletId: wallet.id,
      amount: -amount,
      type: 'ADJUSTMENT',
      note,
    },
  })
  return { debited: true as const, amount }
}

export async function requestClubWithdraw(options: {
  clubId: string
  amount: number
  sheba: string | null | undefined
  note?: string
  idempotencyKey?: string | null
}) {
  const amount = Math.floor(Number(options.amount))
  if (!Number.isFinite(amount) || amount <= 0) {
    throw createError({ statusCode: 400, statusMessage: 'Withdraw amount must be positive' })
  }
  const sheba = options.sheba?.trim() || null
  if (!sheba) {
    throw createError({ statusCode: 400, statusMessage: 'SHEBA is required before withdraw' })
  }
  const idempotencyKey = options.idempotencyKey?.trim() || null

  const club = await prisma.club.findUnique({
    where: { id: options.clubId },
    select: { status: true },
  })
  if (!club || club.status !== 'ACTIVE') {
    throw createError({ statusCode: 403, statusMessage: 'CLUB_NOT_ACTIVE' })
  }

  return prisma.$transaction(async (tx) => {
    if (idempotencyKey) {
      const byKey = await tx.withdrawRequest.findFirst({
        where: { clubId: options.clubId, idempotencyKey },
        orderBy: { createdAt: 'desc' },
      })
      if (byKey) return { request: byKey, created: false as const }
    }

    // Retry dedupe before balance gates — the first request's hold already moved available → locked.
    const dedupeSince = new Date(Date.now() - 2 * 60 * 1000)
    const existing = await tx.withdrawRequest.findFirst({
      where: {
        clubId: options.clubId,
        amount,
        status: 'PENDING',
        createdAt: { gte: dedupeSince },
      },
      orderBy: { createdAt: 'desc' },
    })
    if (existing) return { request: existing, created: false as const }

    // Same math the finance page shows (incl. partial series clawbacks) — never a looser gate.
    const balances = await getClubWithdrawableBalance(options.clubId, new Date(), tx)
    if (balances.availableBalance < amount) {
      throw createError({ statusCode: 409, statusMessage: 'Insufficient club wallet balance' })
    }
    if (balances.withdrawableBalance < amount) {
      throw createError({ statusCode: 409, statusMessage: 'Owner withdraw amount exceeds withdrawable balance' })
    }

    const request = await tx.withdrawRequest.create({
      data: {
        clubId: options.clubId,
        amount,
        shebaSnapshot: sheba,
        status: 'PENDING',
        note: options.note || null,
        idempotencyKey,
      },
    })

    await lockClubAvailable(options.clubId, amount, {
      type: 'WITHDRAW_HOLD',
      withdrawRequestId: request.id,
      note: 'Withdraw request hold',
    }, tx)

    return { request, created: true as const }
  }).then(async ({ request, created }) => {
    if (!created) return request
    scheduleAdminWithdrawRequestAlert({
      kind: 'club',
      amount: request.amount,
      sheba: request.shebaSnapshot,
      requestId: request.id,
      clubId: options.clubId,
    })
    return request
  })
}

export async function markWithdrawPaid(requestId: string, note?: string) {
  let newlyPaid = false
  const result = await prisma.$transaction(async (tx) => {
    const request = await tx.withdrawRequest.findUnique({
      where: { id: requestId },
      include: { club: { select: { status: true } } },
    })
    if (!request) throw createError({ statusCode: 404, statusMessage: 'Withdraw request not found' })
    if (request.status === 'PAID') return request
    if (request.status !== 'PENDING') {
      throw createError({ statusCode: 409, statusMessage: 'Withdraw request is not pending' })
    }
    if (request.club.status === 'SUSPENDED') {
      throw createError({ statusCode: 409, statusMessage: 'CLUB_SUSPENDED' })
    }

    const updated = await tx.withdrawRequest.update({
      where: { id: requestId },
      data: {
        status: 'PAID',
        paidAt: new Date(),
        note: note ?? request.note,
      },
    })

    await consumeClubLocked(request.clubId, request.amount, {
      type: 'WITHDRAW_PAID',
      withdrawRequestId: request.id,
      note: note || 'Marked paid by admin',
    }, tx)

    newlyPaid = true
    return updated
  })
  if (newlyPaid) await notifyClubWithdrawPaid(result)
  return result
}

/** Reject all PENDING club withdraws (e.g. on SUSPENDED). */
export async function rejectPendingClubWithdraws(clubId: string, note = 'Club suspended — withdraw frozen') {
  const pending = await prisma.withdrawRequest.findMany({
    where: { clubId, status: 'PENDING' },
    select: { id: true },
  })
  const rejected: string[] = []
  for (const row of pending) {
    await rejectWithdrawRequest(row.id, note)
    rejected.push(row.id)
  }
  return { rejected }
}

export async function rejectWithdrawRequest(requestId: string, note?: string) {
  return prisma.$transaction(async (tx) => {
    const request = await tx.withdrawRequest.findUnique({ where: { id: requestId } })
    if (!request) throw createError({ statusCode: 404, statusMessage: 'Withdraw request not found' })
    if (request.status !== 'PENDING') {
      throw createError({ statusCode: 409, statusMessage: 'Withdraw request is not pending' })
    }

    const updated = await tx.withdrawRequest.update({
      where: { id: requestId },
      data: {
        status: 'REJECTED',
        rejectedAt: new Date(),
        note: note ?? request.note,
      },
    })

    await unlockClubLocked(request.clubId, request.amount, {
      type: 'WITHDRAW_RELEASE',
      withdrawRequestId: request.id,
      note: note || 'Withdraw rejected — balance restored',
    }, tx)

    return updated
  })
}
