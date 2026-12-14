import { createHash, randomBytes } from 'node:crypto'
import type { H3Event } from 'h3'
import {
  MARKETING_REF_COOKIE,
  MARKETING_REF_MAX_AGE_SEC,
  MARKETING_VISITOR_COOKIE,
  generateMarketingLinkCodeCandidate,
  isLinkPreviewBotUserAgent,
  isMarketingLinkCodeShape,
} from '#shared/clubMarketingLink.ts'
import { todayDateString } from '#shared/localDate.ts'

const LOG_PREFIX = '[club-marketing-link]'

export function logMarketingLinkError(scope: string, err: unknown) {
  const message = err instanceof Error ? err.message : String(err)
  console.warn(`${LOG_PREFIX} ${scope}: ${message}`)
}

export function newVisitorId() {
  return randomBytes(16).toString('hex')
}

export function hashVisitorKey(visitorId: string, linkId: string, day: string) {
  return createHash('sha256').update(`${visitorId}:${linkId}:${day}`).digest('hex').slice(0, 32)
}

export async function generateUniqueMarketingCode(maxAttempts = 12) {
  for (let i = 0; i < maxAttempts; i++) {
    const code = generateMarketingLinkCodeCandidate()
    if (!isMarketingLinkCodeShape(code)) continue
    const existing = await prisma.clubMarketingLink.findUnique({ where: { code }, select: { id: true } })
    if (!existing) return code
  }
  throw new Error('Could not allocate marketing link code')
}

export async function recordMarketingLinkClick(event: H3Event, linkId: string) {
  if (event.method === 'HEAD') return
  const ua = getHeader(event, 'user-agent')
  if (isLinkPreviewBotUserAgent(ua)) return

  try {
    const day = todayDateString()
    let visitorId = getCookie(event, MARKETING_VISITOR_COOKIE) || ''
    if (!visitorId) visitorId = newVisitorId()

    setCookie(event, MARKETING_VISITOR_COOKIE, visitorId, {
      path: '/',
      sameSite: 'lax',
      maxAge: 365 * 24 * 60 * 60,
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
    })
    setCookie(event, MARKETING_REF_COOKIE, linkId, {
      path: '/',
      sameSite: 'lax',
      maxAge: MARKETING_REF_MAX_AGE_SEC,
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
    })

    await prisma.$transaction(async (tx) => {
      await tx.clubMarketingLinkDayStat.upsert({
        where: { linkId_day: { linkId, day } },
        create: { linkId, day, clicks: 1, uniqueVisitors: 0 },
        update: { clicks: { increment: 1 } },
      })

      const visitorKey = hashVisitorKey(visitorId, linkId, day)
      try {
        await tx.clubMarketingLinkDayVisitor.create({
          data: { linkId, day, visitorKey },
        })
        await tx.clubMarketingLinkDayStat.update({
          where: { linkId_day: { linkId, day } },
          data: { uniqueVisitors: { increment: 1 } },
        })
      }
      catch (err: unknown) {
        const code = (err as { code?: string })?.code
        if (code !== 'P2002') throw err
      }
    })
  }
  catch (err) {
    logMarketingLinkError('recordMarketingLinkClick', err)
  }
}

export async function resolveMarketingLinkIdForClub(
  event: H3Event,
  clubId: string,
  bodyLinkId?: string | null,
): Promise<string | null> {
  try {
    const raw = getCookie(event, MARKETING_REF_COOKIE) || bodyLinkId?.trim() || ''
    if (!raw?.trim()) return null
    const link = await prisma.clubMarketingLink.findUnique({
      where: { id: raw.trim() },
      select: { id: true, clubId: true },
    })
    if (!link || link.clubId !== clubId) return null
    return link.id
  }
  catch (err) {
    logMarketingLinkError('resolveMarketingLinkIdForClub', err)
    return null
  }
}

export type MarketingLinkStatsRow = {
  id: string
  code: string
  label: string
  createdAt: string
  url: string
  totals: {
    clicks: number
    uniqueVisitors: number
    bookings: number
    paidBookings: number
    revenue: number
  }
  byDay: { day: string, clicks: number, uniqueVisitors: number }[]
}

export async function loadMarketingLinkStatsForClub(clubId: string, siteBase: string) {
  const links = await prisma.clubMarketingLink.findMany({
    where: { clubId },
    orderBy: { createdAt: 'desc' },
    include: {
      dayStats: { orderBy: { day: 'desc' }, take: 90 },
    },
  })

  const linkIds = links.map((l) => l.id)
  const bookingAgg = linkIds.length
    ? await prisma.booking.groupBy({
      by: ['clubMarketingLinkId', 'paymentStatus'],
      where: { clubMarketingLinkId: { in: linkIds } },
      _count: { _all: true },
    })
    : []

  const payments = linkIds.length
    ? await prisma.payment.findMany({
      where: {
        booking: { clubMarketingLinkId: { in: linkIds } },
        status: 'PAID',
      },
      select: {
        amount: true,
        booking: { select: { clubMarketingLinkId: true, paymentStatus: true } },
      },
    })
    : []

  const bookingCounts = new Map<string, { bookings: number, paidBookings: number }>()
  for (const row of bookingAgg) {
    const id = row.clubMarketingLinkId
    if (!id) continue
    const prev = bookingCounts.get(id) || { bookings: 0, paidBookings: 0 }
    prev.bookings += row._count._all
    if (row.paymentStatus === 'PAID') prev.paidBookings += row._count._all
    bookingCounts.set(id, prev)
  }

  const revenueByLink = new Map<string, number>()
  for (const p of payments) {
    const id = p.booking.clubMarketingLinkId
    if (!id || p.booking.paymentStatus !== 'PAID') continue
    revenueByLink.set(id, (revenueByLink.get(id) || 0) + p.amount)
  }

  return links.map((link): MarketingLinkStatsRow => {
    const dayClicks = link.dayStats.reduce((s, d) => s + d.clicks, 0)
    const dayUniques = link.dayStats.reduce((s, d) => s + d.uniqueVisitors, 0)
    const b = bookingCounts.get(link.id) || { bookings: 0, paidBookings: 0 }
    const base = siteBase.replace(/\/$/, '')
    return {
      id: link.id,
      code: link.code,
      label: link.label,
      createdAt: link.createdAt.toISOString(),
      url: `${base}${'/r/'}${encodeURIComponent(link.code)}`,
      totals: {
        clicks: dayClicks,
        uniqueVisitors: dayUniques,
        bookings: b.bookings,
        paidBookings: b.paidBookings,
        revenue: revenueByLink.get(link.id) || 0,
      },
      byDay: link.dayStats.map((d) => ({
        day: d.day,
        clicks: d.clicks,
        uniqueVisitors: d.uniqueVisitors,
      })),
    }
  })
}