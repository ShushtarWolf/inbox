import {
  buildSeasonRegisteredSessionCountMaps,
  isSeriesPaymentGroup,
  parseSeriesPaymentMeta,
  resolveSeasonSessionCountForDisplay,
  seriesRegisteredSessionCount,
} from '#shared/athleteSeason.ts'
import { countsTowardRevenue, financeSessionValue, isUnpaidPaymentStatus } from '#shared/bookingPayment.ts'
import { seriesSessionIncomeShare } from '#shared/ownerSlotIncome.ts'
import { financeLedgerIncomeAmount } from '#shared/financeLedgerIncome.ts'
import { parsePaymentMetadata, readDeskCashReturn } from '#shared/cancelRefund.ts'
import { resolveFinanceDiscount } from '#shared/financeDiscount.ts'
import { resolveLinkedGuestDisplayName } from '#shared/guestName.ts'
import { isoToJalaali, jalaaliToIso, toPersianDigits } from '#shared/jalali.ts'
import { localDateString, localTimeString } from '#shared/localDate.ts'
import { summarizeCashBook, summarizeOnlineOpen } from '#shared/dualRailBooks.ts'
import { computePaymentMethodBreakdown, isChargedPaidCheckout, summarizeCollectedRevenue, type RevenueRow } from '#shared/ownerRevenue.ts'
import { isClubDeskHoldBooking } from '#shared/deskHoldBooking.ts'
import { isOwnerRecurringBooking } from '#shared/recurringReserve.ts'
import { countPackageSessionsForDraft } from '../../utils/packages'

export default defineEventHandler(async (event) => {
  const { club } = await requireOwnerClub(event, 'finance:view')
  const query = getQuery(event)
  function queryText(value: unknown) {
    return typeof value === 'string' && value.trim() ? value.trim() : undefined
  }
  function queryTxLimit(value: unknown) {
    const n = Number(value)
    if (!Number.isFinite(n) || n <= 0) return 50
    // ponytail: list cap. Older rows need a narrower txFrom/txTo, not a bigger take.
    return Math.min(1000, Math.floor(n))
  }
  function dateRange(from?: string, to?: string) {
    if (!from && !to) return undefined
    return { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) }
  }

  const from = queryText(query.from)
  const to = queryText(query.to)
  const txFrom = queryText(query.txFrom)
  const txTo = queryText(query.txTo)
  const txLimit = queryTxLimit(query.txLimit)
  const legendQuery = queryText(query.legend)
  // FREE empty hours can still be listed via legend; مسدود is calendar-only, never accounting.
  const slotLegendStatus = legendQuery === 'free' ? 'FREE' : null
  const wideList = txLimit > 50 || Boolean(txFrom || txTo)
  const statDate = dateRange(from, to)
  const listDate = dateRange(txFrom, txTo)
  const createdEvents = {
    where: { type: 'CREATED' as const },
    select: { metadataJson: true },
    take: 8,
  }
  const bookingInclude = {
    slot: { include: { court: true } },
    payment: true,
    user: { select: { name: true, nameFamily: true, phone: true } },
    coach: { select: { id: true, nameFa: true, nameEn: true } },
    bookingEquipments: { include: { equipment: true } },
    events: createdEvents,
  } as const
  const sessionInclude = {
    payment: true,
    coach: true,
    athlete: { select: { name: true, phone: true } },
    events: createdEvents,
  } as const

  function bookingWhere(range?: { gte?: string; lte?: string }) {
    return {
      slot: {
        court: { clubId: club.id },
        // Desk holds are not finance events — keep them out of list + unpaid samples.
        displayStatus: { not: 'BLOCKED' as const },
        ...(range ? { date: range } : {}),
      },
    }
  }
  function sessionWhere(range?: { gte?: string; lte?: string }) {
    return {
      coach: { clubId: club.id },
      ...(range ? { date: range } : {}),
    }
  }

  const bookings = await prisma.booking.findMany({
    where: bookingWhere(statDate),
    include: bookingInclude,
    orderBy: { createdAt: 'desc' },
    take: 50,
  })
  const listBookings = wideList
    ? await prisma.booking.findMany({
      where: bookingWhere(listDate),
      include: bookingInclude,
      orderBy: { createdAt: 'desc' },
      take: txLimit,
    })
    : bookings
  const coachSessions = await prisma.coachSession.findMany({
    where: sessionWhere(statDate),
    include: sessionInclude,
    orderBy: { createdAt: 'desc' },
    take: 50,
  })
  const listSessions = wideList
    ? await prisma.coachSession.findMany({
      where: sessionWhere(listDate),
      include: sessionInclude,
      orderBy: { createdAt: 'desc' },
      take: txLimit,
    })
    : coachSessions
  const packageBookingInclude = {
    payment: true,
    athlete: { select: { name: true, nameFamily: true, phone: true } },
    package: {
      select: {
        id: true,
        title: true,
        startDate: true,
        finishDate: true,
        coachFee: true,
        coach: { select: { id: true, nameFa: true, nameEn: true } },
      },
    },
  } as const
  // Date filter for packages uses class startDate (string YYYY-MM-DD), not createdAt.
  const packageBookings = await prisma.packageBooking.findMany({
    where: {
      package: {
        clubId: club.id,
        ...(statDate ? { startDate: statDate } : {}),
      },
    },
    include: packageBookingInclude,
    orderBy: { createdAt: 'desc' },
    take: 50,
  })
  const listPackageBookings = wideList
    ? await prisma.packageBooking.findMany({
      where: {
        package: {
          clubId: club.id,
          ...(listDate ? { startDate: listDate } : {}),
        },
      },
      include: packageBookingInclude,
      orderBy: { createdAt: 'desc' },
      take: txLimit,
    })
    : packageBookings
  const contacts = await prisma.contact.findMany({ where: { clubId: club.id } })
  const waitlistEntries = await prisma.waitlistEntry.findMany({ where: { clubId: club.id } })
  const courts = await prisma.court.findMany({ where: { clubId: club.id }, include: { slots: true } })

  function paymentStatusOf(item: { payment?: { status?: string } | null; paymentStatus?: string }) {
    return item.payment?.status || item.paymentStatus || 'PAY_AT_CLUB'
  }

  function amountOfBooking(booking: {
    status?: string
    source?: string | null
    packageDraftId?: string | null
    coachId?: string | null
    payment?: { amount: number; status?: string; method?: string; metadataJson?: string | null; id?: string } | null
    paymentStatus?: string
    slot: { price: number; displayStatus?: string | null }
  }) {
    const clubDeskHold = isClubDeskHoldBooking(booking)
    const holdOpts = {
      deskHold: booking.slot.displayStatus === 'BLOCKED',
      clubDeskHold,
    }
    return financeLedgerIncomeAmount(booking.status || '', booking.payment, booking.slot.price, holdOpts)
  }

  function amountOfSession(session: {
    status?: string
    payment?: { amount: number; status?: string; method?: string; metadataJson?: string | null } | null
    paymentStatus?: string
    price: number
  }) {
    return financeLedgerIncomeAmount(session.status || '', session.payment, session.price)
  }

  function amountOfPackageSeat(seat: {
    status?: string
    payment?: { amount: number; status?: string; method?: string; metadataJson?: string | null } | null
    paymentStatus?: string
    price: number
  }) {
    return financeLedgerIncomeAmount(seat.status || '', seat.payment, seat.price)
  }

  /**
   * Ops-only per-session value — never folded into collected income totals.
   * For PAID multi-hour groups, prefer the kept per-session share (student / partial
   * cancel) over raw list sessionPrice so the sheet matches what the guest paid.
   */
  function sessionValueOf(
    payment: { amount?: number; status?: string | null; metadataJson?: string | null } | null | undefined,
    listPrice: number,
    coverPayment?: { amount: number; status?: string | null; metadataJson?: string | null } | null,
  ) {
    const meta = parseSeriesPaymentMeta(payment?.metadataJson)
    if (payment?.status === 'PAID' && (payment.amount || 0) <= 0 && coverPayment?.status === 'PAID') {
      return seriesSessionIncomeShare(coverPayment)
    }
    if (
      payment?.status === 'PAID'
      && (payment.amount || 0) > 0
      && isSeriesPaymentGroup(meta)
      && seriesRegisteredSessionCount(meta) != null
    ) {
      return seriesSessionIncomeShare(payment as { amount: number; metadataJson?: string | null })
    }
    return financeSessionValue(meta.sessionPrice, listPrice)
  }

  function discountFields(paidAmount: number, paymentJson?: string | null, eventJson?: string | null) {
    const discount = resolveFinanceDiscount({
      paidAmount,
      paymentMetadataJson: paymentJson,
      eventMetadataJson: eventJson,
    })
    return {
      discountCode: discount?.code ?? null,
      discountPercent: discount?.percent ?? null,
      discountAmount: discount?.amount ?? 0,
      subtotalBeforeDiscount: discount?.subtotal ?? null,
      complimentary: discount?.complimentary ?? false,
    }
  }

  function isBlockedSlot(booking: (typeof bookings)[number]) {
    return booking.slot.displayStatus === 'BLOCKED'
  }

  const activeBookings = bookings.filter((booking) => booking.status !== 'CANCELLED')
  const activeSessions = coachSessions.filter((session) => session.status !== 'CANCELLED')
  // Count charged checkouts only — season siblings are PAID at amount 0.
  const paidBookings = activeBookings.filter((booking) =>
    countsTowardRevenue(booking.status, paymentStatusOf(booking))
    && isChargedPaidCheckout(booking.payment?.amount, paymentStatusOf(booking)),
  )
  const paidSessions = activeSessions.filter((session) =>
    countsTowardRevenue(session.status, paymentStatusOf(session))
    && isChargedPaidCheckout(session.payment?.amount, paymentStatusOf(session)),
  )
  // Collected money, all time — full query, not the 50-row list sample.
  // ponytail: loads every paid row for the club per request; move to a stored running total if clubs reach ~100k payments.
  const today = todayDateStr()
  const jToday = isoToJalaali(today)
  const monthStart = jalaaliToIso(jToday.jy, jToday.jm, 1)
  const [revenueBookingRows, revenueSessionRows, revenuePackageRows, detachedKeptRows, packageCoachFeeRows] = await Promise.all([
    prisma.booking.findMany({
      where: {
        slot: { court: { clubId: club.id } },
        payment: { isNot: null },
      },
      select: {
        status: true,
        slot: { select: { date: true } },
        payment: { select: { id: true, amount: true, method: true, status: true, metadataJson: true } },
      },
    }),
    prisma.coachSession.findMany({
      where: {
        coach: { clubId: club.id },
        payment: { isNot: null },
      },
      select: {
        status: true,
        date: true,
        payment: { select: { amount: true, method: true, status: true, metadataJson: true } },
      },
    }),
    prisma.packageBooking.findMany({
      where: {
        package: { clubId: club.id },
        payment: { isNot: null },
      },
      select: {
        status: true,
        package: { select: { startDate: true } },
        payment: { select: { id: true, amount: true, method: true, status: true, metadataJson: true } },
      },
    }),
    // Kept-on-cancel money whose cancelled booking was removed by a re-book (staleBooking.ts).
    prisma.payment.findMany({
      where: {
        bookingId: null,
        status: 'PAID',
        metadataJson: { contains: `"detachedClubId":"${club.id}"` },
      },
      select: { id: true, amount: true, method: true, status: true, metadataJson: true },
    }),
    // Recorded class coach wages (report) — not auto-settled to coach wallet in this slice.
    prisma.packageDraft.findMany({
      where: {
        clubId: club.id,
        status: 'OPEN',
        coachId: { not: null },
        coachFee: { gt: 0 },
      },
      select: {
        startDate: true,
        finishDate: true,
        daysJson: true,
        timesJson: true,
        coachFee: true,
        status: true,
      },
    }),
  ])
  const courtRevenueRows = [
    ...revenueBookingRows.map((row) => ({
      date: row.slot.date,
      paymentId: row.payment!.id,
      revenue: {
        amount: row.payment!.amount,
        method: row.payment!.method,
        status: row.payment!.status,
        bookingStatus: row.status,
        metadataJson: row.payment!.metadataJson,
      } satisfies RevenueRow,
    })),
    ...revenuePackageRows.map((row) => ({
      date: row.package.startDate || '',
      paymentId: row.payment!.id,
      revenue: {
        amount: row.payment!.amount,
        method: row.payment!.method,
        status: row.payment!.status,
        bookingStatus: row.status,
        metadataJson: row.payment!.metadataJson,
      } satisfies RevenueRow,
    })),
    ...detachedKeptRows
      .map((row) => ({
        date: String(parsePaymentMetadata(row.metadataJson).detachedSlotDate || ''),
        paymentId: row.id,
        revenue: {
          amount: row.amount,
          method: row.method,
          status: row.status,
          bookingStatus: 'CANCELLED',
          metadataJson: row.metadataJson,
        } satisfies RevenueRow,
      })),
  ]
  // Coach lesson fees settle to the coach wallet (online) or the coach (cash) — not club money.
  const coachFeeRows = [
    ...revenueSessionRows.map((row) => ({
      date: row.date,
      revenue: {
        amount: row.payment!.amount,
        method: row.payment!.method,
        status: row.payment!.status,
        bookingStatus: row.status,
        metadataJson: row.payment!.metadataJson,
      } satisfies RevenueRow,
    })),
    ...packageCoachFeeRows.map((row) => {
      const sessions = countPackageSessionsForDraft(
        row,
        club.defaultSessionDurationMinutes || 60,
      )
      return {
        date: row.startDate || '',
        revenue: {
          amount: (row.coachFee || 0) * sessions,
          method: 'CASH' as const,
          status: 'PAID' as const,
          bookingStatus: row.status === 'OPEN' ? 'CONFIRMED' : 'PENDING',
          metadataJson: null,
        } satisfies RevenueRow,
      }
    }),
  ]
  const totalSummary = summarizeCollectedRevenue(courtRevenueRows.map((row) => row.revenue))
  const coachFeesTotal = summarizeCollectedRevenue(coachFeeRows.map((row) => row.revenue))
  // Online net actually credited to the club wallet (after commission, minus clawbacks).
  const onlineNetTotal = (
    await prisma.settlementLedgerEntry.aggregate({
      where: { clubId: club.id, clawedBackAt: null },
      _sum: { ownerNet: true },
    })
  )._sum.ownerNet || 0
  const revenue = totalSummary.total

  const totalReservationCount = bookings.length + coachSessions.length
  const noShowCount = bookings.filter((booking) => booking.noShowAt).length + coachSessions.filter((session) => session.noShowAt).length
  const bookableSlots = courts.reduce((sum, court) => sum + court.slots.filter((slot) => slot.displayStatus !== 'CLOSED' && slot.displayStatus !== 'BLOCKED').length, 0)
  const usedSlots = courts.reduce((sum, court) => sum + court.slots.filter((slot) => slot.displayStatus !== 'FREE').length, 0)
  const activeContacts = contacts.filter((contact) => contact.inactiveDays < 7).length
  const churnRisk = contacts.filter((contact) => contact.inactiveDays >= 14).length
  const ltv = contacts.length ? Math.round(contacts.reduce((sum, contact) => sum + contact.lifetimeValue, 0) / contacts.length) : 0

  // Method-share bar: all court checkouts (counts, not money) — same scope as lifetime collected above.
  const paymentBreakdown = computePaymentMethodBreakdown(courtRevenueRows.map((row) => row.revenue))

  const funnel = {
    views: totalReservationCount + waitlistEntries.length,
    initiated: totalReservationCount + waitlistEntries.length,
    confirmed: bookings.filter((booking) => booking.status === 'CONFIRMED').length + coachSessions.filter((session) => session.status === 'CONFIRMED').length,
    paid: paidBookings.length + paidSessions.length,
    total: totalReservationCount,
  }
  const [bookingsTodayCount, sessionsTodayCount, noShowsTodayBookings, noShowsTodaySessions, cancelsMonthBookings, cancelsMonthSessions] = await Promise.all([
    prisma.booking.count({ where: { slot: { court: { clubId: club.id }, date: today } } }),
    prisma.coachSession.count({ where: { coach: { clubId: club.id }, date: today } }),
    prisma.booking.count({ where: { noShowAt: { not: null }, slot: { court: { clubId: club.id }, date: today } } }),
    prisma.coachSession.count({ where: { noShowAt: { not: null }, coach: { clubId: club.id }, date: today } }),
    prisma.booking.count({
      where: {
        status: 'CANCELLED',
        slot: { court: { clubId: club.id }, date: { gte: monthStart, lte: today } },
      },
    }),
    prisma.coachSession.count({
      where: {
        status: 'CANCELLED',
        coach: { clubId: club.id },
        date: { gte: monthStart, lte: today },
      },
    }),
  ])

  const bookingsToday = bookingsTodayCount + sessionsTodayCount
  const noShowsToday = noShowsTodayBookings + noShowsTodaySessions
  const cancellationsThisMonth = cancelsMonthBookings + cancelsMonthSessions

  // Full open receivables (all dates) — never the take:50 period list sample.
  // PaymentStatus enum only — NOT_PAID is PaymentMethod, not status (Prisma rejects it).
  const unpaidStatusIn = ['PAY_AT_CLUB', 'PENDING_AT_CLUB', 'PENDING_ONLINE', 'FAILED'] as const
  const [unpaidBookingRows, unpaidSessionRows, unpaidPackageRows] = await Promise.all([
    prisma.booking.findMany({
      where: {
        status: { not: 'CANCELLED' },
        slot: {
          court: { clubId: club.id },
          displayStatus: { not: 'BLOCKED' },
        },
        OR: [
          { payment: { status: { in: [...unpaidStatusIn] } } },
          { payment: null, paymentStatus: { in: [...unpaidStatusIn] } },
        ],
      },
      select: {
        paymentStatus: true,
        payment: { select: { amount: true, status: true } },
        slot: { select: { price: true, displayStatus: true } },
      },
    }),
    prisma.coachSession.findMany({
      where: {
        status: { not: 'CANCELLED' },
        coach: { clubId: club.id },
        OR: [
          { payment: { status: { in: [...unpaidStatusIn] } } },
          { payment: null, paymentStatus: { in: [...unpaidStatusIn] } },
        ],
      },
      select: {
        paymentStatus: true,
        price: true,
        payment: { select: { amount: true, status: true } },
      },
    }),
    prisma.packageBooking.findMany({
      where: {
        status: { not: 'CANCELLED' },
        package: { clubId: club.id },
        OR: [
          { payment: { status: { in: [...unpaidStatusIn] } } },
          { payment: null, paymentStatus: { in: [...unpaidStatusIn] } },
        ],
      },
      select: {
        paymentStatus: true,
        price: true,
        payment: { select: { amount: true, status: true } },
      },
    }),
  ])
  const unpaidBookingsOpen = unpaidBookingRows.filter((booking) => isUnpaidPaymentStatus(paymentStatusOf(booking)))
  const unpaidSessionsOpen = unpaidSessionRows.filter((session) => isUnpaidPaymentStatus(paymentStatusOf(session)))
  const unpaidPackageOpen = unpaidPackageRows.filter((seat) => isUnpaidPaymentStatus(paymentStatusOf(seat)))
  const unpaidAmount =
    unpaidBookingsOpen.reduce((sum, booking) => sum + amountOfBooking(booking), 0)
    + unpaidSessionsOpen.reduce((sum, session) => sum + amountOfSession(session), 0)
    + unpaidPackageOpen.reduce((sum, seat) => sum + amountOfPackageSeat(seat), 0)
  const unpaid = unpaidBookingsOpen.length + unpaidSessionsOpen.length + unpaidPackageOpen.length

  function reservedStamp(date: string, startTime: string) {
    const time = /^\d{2}:\d{2}/.test(startTime || '') ? startTime.slice(0, 5) : '00:00'
    return `${date}T${time}:00`
  }

  function paidStamp(status: string, createdAt?: Date | null) {
    if (status !== 'PAID' || !createdAt) return null
    return `${localDateString(createdAt)}T${localTimeString(createdAt)}:00`
  }

  function courtBookingKind(booking: { packageDraftId?: string | null; coachId?: string | null }) {
    if (booking.packageDraftId) return 'package' as const
    if (booking.coachId) return 'coach' as const
    return 'normal' as const
  }

  function seasonLedgerContext(
    payment: { metadataJson?: string | null } | null | undefined,
    seasonCountMaps: ReturnType<typeof buildSeasonRegisteredSessionCountMaps>,
  ) {
    const meta = parseSeriesPaymentMeta(payment?.metadataJson)
    const coveredByBookingId = meta.coveredByBookingId?.trim() || null
    const seasonBookingId = meta.seasonBookingId?.trim() || null
    const seasonSessionCount = seasonBookingId
      ? resolveSeasonSessionCountForDisplay(meta, seasonCountMaps)
      : seriesRegisteredSessionCount(meta)
    return { coveredByBookingId, seasonSessionCount, seasonBookingId }
  }

  const seasonCountMaps = buildSeasonRegisteredSessionCountMaps(
    listBookings.map((booking) => booking.payment),
  )
  const paymentByBookingId = new Map(
    listBookings
      .filter((booking) => booking.payment)
      .map((booking) => [booking.id, booking.payment!] as const),
  )

  const bookingTransactions = [
    ...listBookings.map((booking) => {
      const isCoachSession = Boolean(booking.coachId)
      const courtName = toPersianDigits(booking.slot.court.nameFa)
      const coachName = booking.coach?.nameFa ? toPersianDigits(booking.coach.nameFa) : ''
      const paymentStatus = paymentStatusOf(booking)
      const seriesLedger = seasonLedgerContext(booking.payment, seasonCountMaps)
      const seasonSessionCount = seriesLedger.seasonSessionCount
      const coverPayment = seriesLedger.coveredByBookingId
        ? paymentByBookingId.get(seriesLedger.coveredByBookingId) ?? null
        : null
      return {
        id: booking.id,
        guestName: resolveLinkedGuestDisplayName({
          guestName: booking.guestName,
          guestFamily: booking.guestFamily,
          userName: booking.user?.name,
          userNameFamily: booking.user?.nameFamily,
        }),
        guestMobile: booking.guestMobile || booking.user?.phone || null,
        paymentMethod: booking.payment?.method || booking.paymentMethod,
        paymentStatus,
        amount: amountOfBooking(booking),
        sessionValue: sessionValueOf(booking.payment, booking.slot.price, coverPayment),
        bookingStatus: booking.status,
        kind: 'court' as const,
        bookingKind: courtBookingKind(booking),
        sessionType: isCoachSession ? ('coach' as const) : ('free' as const),
        coachId: booking.coachId || null,
        coachName: booking.coach?.nameFa || null,
        reservationLabel: coachName ? `${courtName} · ${coachName}` : courtName,
        reservedAt: reservedStamp(booking.slot.date, booking.slot.startTime),
        paidAt: paidStamp(paymentStatus, booking.payment?.createdAt),
        displayStatus: booking.slot.displayStatus,
        comments: booking.comments,
        isRecurring: isOwnerRecurringBooking({
          packageDraftId: booking.packageDraftId,
          events: booking.events,
        }),
        coveredByBookingId: seriesLedger.coveredByBookingId,
        seasonSessionCount,
        equipmentSummary: booking.bookingEquipments
          .map((item) => {
            const qty = Math.max(1, item.quantity || 1)
            const name = toPersianDigits(item.equipment.nameFa)
            return qty > 1 ? `${name} ×${toPersianDigits(String(qty))}` : name
          })
          .join(', ') || null,
        unpaid: booking.status !== 'CANCELLED' && isUnpaidPaymentStatus(paymentStatus),
        ...discountFields(
          amountOfBooking(booking),
          booking.payment?.metadataJson,
          booking.events.find((row) => {
            const json = row.metadataJson || ''
            return json.includes('"discount') || json.includes('"complimentary"')
          })?.metadataJson,
        ),
      }
    }),
    ...listSessions.map((session) => {
      const paymentStatus = paymentStatusOf(session)
      const seriesLedger = seasonLedgerContext(session.payment, seasonCountMaps)
      return {
        id: session.id,
        guestName: session.athlete.name,
        guestMobile: session.athlete.phone || null,
        paymentMethod: session.payment?.method || null,
        paymentStatus,
        amount: amountOfSession(session),
        sessionValue: sessionValueOf(session.payment, session.price),
        bookingStatus: session.status,
        kind: 'coach' as const,
        bookingKind: 'coach' as const,
        sessionType: 'coach' as const,
        coachId: session.coachId,
        coachName: session.coach.nameFa,
        reservationLabel: toPersianDigits(session.coach.nameFa),
        reservedAt: reservedStamp(session.date, session.startTime),
        paidAt: paidStamp(paymentStatus, session.payment?.createdAt),
        displayStatus: null,
        comments: null,
        isRecurring: isOwnerRecurringBooking({ events: session.events }),
        coveredByBookingId: seriesLedger.coveredByBookingId,
        seasonSessionCount: seriesLedger.seasonSessionCount,
        unpaid: session.status !== 'CANCELLED' && isUnpaidPaymentStatus(paymentStatus),
        ...discountFields(amountOfSession(session), session.payment?.metadataJson),
      }
    }),
    ...listPackageBookings.map((seat) => {
      const paymentStatus = paymentStatusOf(seat)
      const coachName = seat.package.coach?.nameFa ? toPersianDigits(seat.package.coach.nameFa) : ''
      const title = toPersianDigits(seat.package.title)
      const coachFee = seat.package.coachFee || 0
      const packageSeatKind = seat.seatKind === 'STUDENT' ? ('STUDENT' as const) : ('OPEN' as const)
      const seatKindFa = packageSeatKind === 'STUDENT' ? 'دانشجو' : 'آزاد'
      const parts = [title, seatKindFa]
      if (coachName) parts.push(coachName)
      const reservationLabel = parts.join(' · ')
      return {
        id: seat.id,
        guestName: resolveLinkedGuestDisplayName({
          userName: seat.athlete?.name,
          userNameFamily: seat.athlete?.nameFamily,
        }),
        guestMobile: seat.athlete?.phone || null,
        paymentMethod: seat.payment?.method || null,
        paymentStatus,
        amount: amountOfPackageSeat(seat),
        sessionValue: sessionValueOf(seat.payment, seat.price),
        bookingStatus: seat.status,
        kind: 'package' as const,
        bookingKind: 'package' as const,
        packageSeatKind,
        sessionType: 'free' as const,
        coachId: seat.package.coach?.id || null,
        coachName: seat.package.coach?.nameFa || null,
        coachFee,
        reservationLabel,
        reservedAt: reservedStamp(seat.package.startDate || localDateString(seat.createdAt), '00:00'),
        paidAt: paidStamp(paymentStatus, seat.payment?.createdAt),
        displayStatus: null,
        comments: null,
        isRecurring: false,
        coveredByBookingId: null,
        seasonSessionCount: null,
        unpaid: seat.status !== 'CANCELLED' && isUnpaidPaymentStatus(paymentStatus),
        ...discountFields(amountOfPackageSeat(seat), seat.payment?.metadataJson),
      }
    }),
  ]
    .sort((a, b) => (a.reservedAt < b.reservedAt ? 1 : a.reservedAt > b.reservedAt ? -1 : 0))
    .slice(0, txLimit)

  const coveredSlotIds = new Set(
    listBookings.filter((booking) => booking.status !== 'CANCELLED').map((booking) => booking.slotId),
  )
  const legendSlotRows = (slotLegendStatus
    ? courts.flatMap((court) => court.slots
        .filter((slot) => {
          if (slot.displayStatus !== slotLegendStatus) return false
          if (coveredSlotIds.has(slot.id)) return false
          if (listDate?.gte && slot.date < listDate.gte) return false
          if (listDate?.lte && slot.date > listDate.lte) return false
          return true
        })
        .map((slot) => ({
          id: `slot-${slot.id}`,
          guestName: '',
          guestMobile: null,
          paymentMethod: null,
          paymentStatus: '',
          amount: 0,
          sessionValue: 0,
          bookingStatus: slot.displayStatus,
          kind: 'slot' as const,
          bookingKind: 'normal' as const,
          sessionType: 'free' as const,
          coachId: null,
          coachName: null,
          reservationLabel: toPersianDigits(court.nameFa),
          reservedAt: reservedStamp(slot.date, slot.startTime),
          paidAt: null,
          displayStatus: slot.displayStatus,
          comments: null,
          isRecurring: false,
          unpaid: false,
        })))
    : [])
    .sort((a, b) => (a.reservedAt < b.reservedAt ? 1 : a.reservedAt > b.reservedAt ? -1 : 0))
    .slice(0, txLimit)
  const transactions = [...bookingTransactions, ...legendSlotRows]

  // Desk cash cancels awaiting till-return ack (dual-rail: not wallet).
  const cashRefunded = await prisma.payment.findMany({
    where: {
      method: 'CASH',
      status: { in: ['REFUNDED', 'PAID'] },
      OR: [
        { booking: { slot: { court: { clubId: club.id } } } },
        {
          bookingId: null,
          metadataJson: { contains: `"detachedClubId":"${club.id}"` },
        },
      ],
    },
    orderBy: { updatedAt: 'desc' },
    take: 40,
    include: {
      booking: {
        select: {
          id: true,
          guestName: true,
          guestFamily: true,
          guestMobile: true,
          slot: { select: { date: true, startTime: true, court: { select: { nameFa: true } } } },
        },
      },
    },
  })
  const deskCashReturnsOwed = cashRefunded
    .filter((p) => readDeskCashReturn(parsePaymentMetadata(p.metadataJson)) === 'owed')
    .map((p) => {
      const meta = parsePaymentMetadata(p.metadataJson)
      const sessionRefundsTotal = Math.max(0, Math.floor(Number(meta.sessionRefundsTotal) || 0))
      const refundCreditAmount = Math.max(0, Math.floor(Number(meta.refundCreditAmount) || 0))
      const tillOwed = sessionRefundsTotal > 0
        ? sessionRefundsTotal
        : (refundCreditAmount > 0 ? refundCreditAmount : p.amount)
      return {
        paymentId: p.id,
        amount: tillOwed,
        guestName: [p.booking?.guestName, p.booking?.guestFamily].filter(Boolean).join(' ').trim(),
        guestMobile: p.booking?.guestMobile || null,
        date: p.booking?.slot.date
          || (typeof meta.detachedSlotDate === 'string' ? meta.detachedSlotDate : null),
        startTime: p.booking?.slot.startTime
          || (typeof meta.detachedSlotStart === 'string' ? meta.detachedSlotStart : null),
        courtName: p.booking?.slot.court.nameFa || null,
      }
    })

  // Open dual-rail books (not period-scoped): till vs online float still on the books.
  const openBookPayments = await prisma.payment.findMany({
    where: {
      OR: [
        { booking: { slot: { court: { clubId: club.id } } } },
        { packageBooking: { package: { clubId: club.id } } },
      ],
      status: { in: ['PAID', 'REFUNDED'] },
      method: { in: ['CASH', 'IPG', 'PAID'] },
    },
    select: { amount: true, method: true, status: true, metadataJson: true },
  })
  const cashBook = summarizeCashBook(openBookPayments)
  const onlineOpen = summarizeOnlineOpen(openBookPayments)

  return {
    /**
     * Club money collected, all time, by rail. `cash` is in the club's own till;
     * `online` (SEP + athlete wallet) settles to the club wallet as `onlineNet`.
     * Coach lesson fees are reported separately — they never belong to the club.
     */
    revenueBreakdown: {
      cash: totalSummary.cash,
      online: totalSummary.online,
      onlineNet: onlineNetTotal,
      keptOnCancel: totalSummary.keptOnCancel,
      coachFees: coachFeesTotal.total,
    },
    /** Persistent dual-rail books — never net cash into online withdrawable. */
    books: {
      cash: cashBook,
      online: {
        collectedOpen: onlineOpen.collectedOpen,
      },
    },
    stats: {
      revenue,
      unpaidAmount,
      unpaid,
      bookingsToday,
      noShowsToday,
      noShowCount,
      paidRate: totalReservationCount ? Math.round(((paidBookings.length + paidSessions.length) / totalReservationCount) * 100) : 0,
      utilization: bookableSlots ? Math.round((usedSlots / bookableSlots) * 100) : 0,
      ltv,
      churnRisk,
      noShowRate: totalReservationCount ? Math.round((noShowCount / totalReservationCount) * 100) : 0,
    },
    funnel,
    paymentBreakdown,
    transactions,
    deskCashReturnsOwed,
    segments: {
      activeContacts,
      churnRisk,
      waitlist: waitlistEntries.length,
      cancellations: cancellationsThisMonth,
      cancellationsThisMonth,
    },
  }
})
