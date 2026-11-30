import { isOnlinePaymentsEnabled, isPaidPaymentStatus, isUnpaidPaymentStatus } from '#shared/bookingPayment.ts'
import { resolveLinkedGuestDisplayName } from '#shared/guestName.ts'
import { formatSmsJalaliLongDate, formatSmsTime, toPersianDigits } from '#shared/jalali.ts'
import { bookingTrackingCode, parseReceiptToken } from '#shared/receiptToken.ts'
import {
  isSeasonPaymentSeries,
  parseSeriesPaymentMeta,
  receiptLinePrice,
} from '#shared/athleteSeason.ts'
import { parseFacilitiesJson } from '#shared/courtFacilities.ts'
import { receiptAmenities, receiptPolicyLines } from '#shared/seasonReceipt.ts'
import { receiptSigningSecret } from '../../utils/receipt'
import { loadSeriesGroupForBooking } from '../../utils/seriesCancelRefund'
import { expandPackageSessions } from '../../utils/packages'

function paymentStatusFa(status: string, bookingStatus: string) {
  if (bookingStatus === 'CANCELLED') return 'لغو شده'
  if (isPaidPaymentStatus(status)) return 'پرداخت شده'
  return 'منتظر پرداخت'
}

function paymentMethodFa(method: string | null | undefined, source: string) {
  if (source === 'CLUB') return 'لینک باشگاه'
  if (method === 'IPG') return 'پرداخت آنلاین'
  if (method === 'CASH') return 'نقدی در باشگاه'
  if (method === 'PAID') return 'کیف پول'
  return method || '—'
}

type SessionOut = {
  iso: string
  date: string
  startTime: string
  endTime: string
  courtName: string
  price: number
}

function sessionFromBooking(booking: {
  payment: { amount: number; metadataJson: string | null } | null
  slot: {
    date: string
    startTime: string
    endTime: string | null
    price: number
    court: { nameFa: string; nameEn: string }
  }
}): SessionOut {
  const meta = parseSeriesPaymentMeta(booking.payment?.metadataJson)
  const price = receiptLinePrice({
    meta,
    paymentAmount: booking.payment?.amount,
    slotPrice: booking.slot.price,
  })
  return {
    iso: booking.slot.date,
    date: formatSmsJalaliLongDate(booking.slot.date),
    startTime: formatSmsTime(booking.slot.startTime),
    endTime: booking.slot.endTime ? formatSmsTime(booking.slot.endTime) : '',
    courtName: toPersianDigits((booking.slot.court.nameFa || booking.slot.court.nameEn || '').trim()),
    price,
  }
}

function stringArray(raw: string | null | undefined): string[] {
  if (!raw) return []
  try {
    const value: unknown = JSON.parse(raw)
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
  }
  catch {
    return []
  }
}

async function coachReceipt(coachSessionId: string) {
  const row = await prisma.coachSession.findUnique({
    where: { id: coachSessionId },
    include: {
      payment: true,
      athlete: { select: { name: true, nameFamily: true, phone: true } },
      coach: { include: { club: true } },
    },
  })
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Not found' })

  const club = row.coach.club
  const date = formatSmsJalaliLongDate(row.date)
  const payStatus = row.payment?.status || row.paymentStatus
  const payMethod = row.payment?.method
  const coachName = (row.coach.nameFa || row.coach.nameEn || '').trim()
  const clubName = (club?.nameFa || club?.nameEn || coachName).trim() || 'باشگاه'
  const amount = row.payment?.amount ?? row.price

  return {
    trackingCode: toPersianDigits(bookingTrackingCode(row.id)),
    guestName: resolveLinkedGuestDisplayName({
      userName: row.athlete.name,
      userNameFamily: row.athlete.nameFamily,
    }),
    mobile: row.athlete.phone ? toPersianDigits(row.athlete.phone) : '',
    clubName,
    clubSlug: club?.slug || '',
    clubAddress: club?.addressFa || club?.addressEn || '',
    clubPhone: club?.receiptPhone || club?.phone || '',
    reserveDate: date,
    paymentStatus: paymentStatusFa(payStatus, row.status),
    paymentMethod: paymentMethodFa(payMethod, 'ATHLETE'),
    session: {
      iso: row.date,
      date,
      startTime: formatSmsTime(row.startTime),
      endTime: formatSmsTime(row.endTime),
      courtName: toPersianDigits(coachName),
      price: amount,
    },
    amount,
    unpaid: row.status !== 'CANCELLED' && isUnpaidPaymentStatus(payStatus),
    cancelled: row.status === 'CANCELLED',
    canPayOnline: false,
    kind: 'single' as const,
    clubImage: club?.image || null,
    amenities: club ? receiptAmenities(parseFacilitiesJson(club.amenitiesJson)) : [],
    policies: club ? receiptPolicyLines(club.policiesJson) : [],
    cancellationWindowHours: club?.cancellationWindowHours,
    rescheduleWindowHours: club?.rescheduleWindowHours,
  }
}

async function packageReceipt(packageBookingId: string) {
  const row = await prisma.packageBooking.findUnique({
    where: { id: packageBookingId },
    include: {
      payment: true,
      athlete: { select: { name: true, nameFamily: true, phone: true } },
      package: {
        include: { club: true, court: true, coach: true },
      },
    },
  })
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Not found' })

  const pkg = row.package
  const club = pkg.club
  const schedule = (pkg.startDate && pkg.finishDate)
    ? expandPackageSessions({
        startDate: pkg.startDate,
        finishDate: pkg.finishDate,
        days: stringArray(row.daysJson ?? pkg.daysJson),
        daysJson: row.daysJson ?? pkg.daysJson,
        timesJson: row.timesJson ?? pkg.timesJson,
      }, club.defaultSessionDurationMinutes || 60, new Date(0))
    : []
  const amount = row.payment?.amount ?? row.price
  const firstDate = pkg.startDate || row.createdAt.toISOString().slice(0, 10)
  const formattedStart = formatSmsJalaliLongDate(firstDate)
  const receiptSchedule = schedule.length
    ? schedule
    : [{ date: firstDate, startTime: '', endTime: '' }]
  const baseLineAmount = Math.floor(amount / receiptSchedule.length)
  const sessions: SessionOut[] = receiptSchedule.map((item, index) => ({
    iso: item.date,
    date: formatSmsJalaliLongDate(item.date),
    startTime: item.startTime ? formatSmsTime(item.startTime) : '',
    endTime: item.endTime ? formatSmsTime(item.endTime) : '',
    courtName: toPersianDigits(pkg.title.trim()),
    price: index === receiptSchedule.length - 1
      ? amount - (baseLineAmount * (receiptSchedule.length - 1))
      : baseLineAmount,
  }))
  const payStatus = row.payment?.status || row.paymentStatus

  return {
    trackingCode: toPersianDigits(bookingTrackingCode(row.id)),
    guestName: resolveLinkedGuestDisplayName({
      userName: row.athlete.name,
      userNameFamily: row.athlete.nameFamily,
    }),
    mobile: row.athlete.phone ? toPersianDigits(row.athlete.phone) : '',
    clubName: (club.nameFa || club.nameEn || '').trim() || 'باشگاه',
    clubSlug: club.slug || '',
    clubAddress: (club.addressFa || club.addressEn || '').trim(),
    clubPhone: (club.receiptPhone || club.phone || '').trim(),
    reserveDate: formattedStart,
    paymentStatus: paymentStatusFa(payStatus, row.status),
    paymentMethod: paymentMethodFa(row.payment?.method, 'ATHLETE'),
    session: sessions[0]!,
    sessions,
    amount,
    unpaid: row.status !== 'CANCELLED' && isUnpaidPaymentStatus(payStatus),
    cancelled: row.status === 'CANCELLED',
    canPayOnline: false,
    kind: 'single' as const,
    clubImage: club.image || null,
    amenities: receiptAmenities(parseFacilitiesJson(club.amenitiesJson)),
    policies: receiptPolicyLines(club.policiesJson),
    cancellationWindowHours: club.cancellationWindowHours,
    rescheduleWindowHours: club.rescheduleWindowHours,
  }
}

export default defineEventHandler(async (event) => {
  const token = getRouterParam(event, 'token') || ''
  const receiptRef = parseReceiptToken(token, receiptSigningSecret())
  if (!receiptRef) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  if (receiptRef.startsWith('coachSession:')) {
    return coachReceipt(receiptRef.slice('coachSession:'.length))
  }
  if (receiptRef.startsWith('packageBooking:')) {
    return packageReceipt(receiptRef.slice('packageBooking:'.length))
  }
  const bookingId = receiptRef

  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: {
      payment: true,
      user: { select: { name: true, nameFamily: true, phone: true } },
      slot: { include: { court: { include: { club: true } } } },
      bookingEquipments: { include: { equipment: true } },
    },
  })
  if (!booking) throw createError({ statusCode: 404, statusMessage: 'Not found' })

  const club = booking.slot.court.club
  const guestName = resolveLinkedGuestDisplayName({
    guestName: booking.guestName,
    guestFamily: booking.guestFamily,
    userName: booking.user?.name,
    userNameFamily: booking.user?.nameFamily,
  })
  const mobile = booking.guestMobile || booking.user?.phone || ''
  const clubAddress = (club.addressFa || club.addressEn || '').trim()
  const clubPhone = (club.receiptPhone || club.phone || '').trim()

  const series = await loadSeriesGroupForBooking(booking.id)

  let sessions: SessionOut[] = [sessionFromBooking(booking)]
  let amount = booking.payment?.amount ?? booking.slot.price
  let payStatus = booking.payment?.status || booking.paymentStatus
  let payMethod = booking.payment?.method || booking.paymentMethod
  let paySource = booking.source
  let equipmentRows = booking.bookingEquipments

  if (series) {
    const siblings = await prisma.booking.findMany({
      where: { id: { in: series.group.allBookingIds } },
      include: {
        payment: true,
        slot: { include: { court: true } },
        bookingEquipments: { include: { equipment: true } },
      },
      orderBy: [{ slot: { date: 'asc' } }, { slot: { startTime: 'asc' } }],
    })
    const active = siblings.filter((b) => b.status !== 'CANCELLED')
    sessions = (active.length ? active : siblings).map(sessionFromBooking)
    amount = siblings.reduce((sum, b) => sum + (b.payment?.amount ?? 0), 0)
    payStatus = series.primaryPayment.status
    const primaryBooking = siblings.find((b) => b.id === series.group.primaryBookingId) || booking
    payMethod = primaryBooking.payment?.method || primaryBooking.paymentMethod
    paySource = primaryBooking.source
    equipmentRows = (active.length ? active : siblings).flatMap((b) => b.bookingEquipments)
  }

  const equipments = equipmentRows.map((row) => ({
    name: toPersianDigits((row.equipment.nameFa || row.equipment.nameEn || '').trim()),
    quantity: row.quantity,
    price: row.priceAtBooking * row.quantity,
  }))
  const equipmentTotal = equipments.reduce((sum, item) => sum + item.price, 0)
  if (!series && equipmentTotal > 0) {
    if (!booking.payment) amount += equipmentTotal
    else if (sessions[0]!.price === booking.payment.amount) {
      sessions[0]!.price = Math.max(0, sessions[0]!.price - equipmentTotal)
    }
  }

  const unpaid = booking.status !== 'CANCELLED' && isUnpaidPaymentStatus(payStatus)
  const session = sessions[0] || sessionFromBooking(booking)

  return {
    trackingCode: toPersianDigits(bookingTrackingCode(series?.group.primaryBookingId || booking.id)),
    guestName,
    mobile: mobile ? toPersianDigits(mobile) : '',
    clubName: (club.nameFa || club.nameEn || '').trim() || 'باشگاه',
    clubSlug: club.slug || '',
    clubAddress: clubAddress ? toPersianDigits(clubAddress) : '',
    clubPhone: clubPhone ? toPersianDigits(clubPhone) : '',
    reserveDate: formatSmsJalaliLongDate(booking.slot.date),
    paymentStatus: paymentStatusFa(payStatus, booking.status),
    paymentMethod: paymentMethodFa(payMethod, paySource),
    session,
    sessions,
    equipments,
    amount,
    unpaid,
    cancelled: booking.status === 'CANCELLED',
    canPayOnline: unpaid && isOnlinePaymentsEnabled(),
    kind: series && isSeasonPaymentSeries(series.group.meta) ? 'season' : 'single',
    clubImage: club.image || null,
    amenities: receiptAmenities(parseFacilitiesJson(club.amenitiesJson)),
    policies: receiptPolicyLines(club.policiesJson),
    cancellationWindowHours: club.cancellationWindowHours,
    rescheduleWindowHours: club.rescheduleWindowHours,
  }
})
