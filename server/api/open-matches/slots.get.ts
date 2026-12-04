import { maxBookableIsoDate } from '#shared/bookingHorizon.ts'
import { minutesUntilSlotStart, todayDateString } from '#shared/localDate.ts'
import { resolveClubSlugAlias } from '#shared/clubSlugAliases.ts'
import { isOpenMatchEnabled } from '#shared/openMatch.ts'
import {
  assertOpenMatchClubAllowed,
  openMatchClubAllowlist,
} from '../../utils/openMatchClubGate'
import { todayDateStr } from '../../utils/slots'

/**
 * Future FREE slots for open-match create (not the club page's today-only nextSlots).
 * Query: club=slug|id (required when allowlist is set; otherwise first ACTIVE club needs club=).
 */
export default defineEventHandler(async (event) => {
  if (!isOpenMatchEnabled()) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }
  await requireUser(event)
  const query = getQuery(event)
  const rawClub = typeof query.club === 'string' ? query.club.trim() : ''
  if (!rawClub) {
    throw createError({ statusCode: 400, statusMessage: 'club required' })
  }

  const slugOrId = resolveClubSlugAlias(rawClub)
  const club = await prisma.club.findFirst({
    where: {
      status: 'ACTIVE',
      OR: [{ slug: slugOrId }, { id: slugOrId }],
    },
    select: {
      id: true,
      slug: true,
      nameFa: true,
      nameEn: true,
      bookingHorizonDays: true,
    },
  })
  if (!club) throw createError({ statusCode: 404, statusMessage: 'Club not found' })
  assertOpenMatchClubAllowed(club)

  const today = todayDateStr()
  const horizonEnd = maxBookableIsoDate(club.bookingHorizonDays ?? 14, today)
  const limitRaw = Number(query.limit)
  const take = Number.isFinite(limitRaw) ? Math.min(80, Math.max(1, Math.floor(limitRaw))) : 40

  const rows = await prisma.slot.findMany({
    where: {
      court: { clubId: club.id },
      displayStatus: 'FREE',
      date: { gte: today, lte: horizonEnd },
      openMatch: null,
    },
    include: {
      court: {
        select: {
          id: true,
          nameFa: true,
          nameEn: true,
          sportId: true,
          sport: { select: { id: true, slug: true, nameFa: true } },
        },
      },
    },
    orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
    take: take * 3,
  })

  const slots = rows
    .filter((s) => minutesUntilSlotStart(s.date, s.startTime) > 0)
    .slice(0, take)
    .map((s) => ({
      id: s.id,
      date: s.date,
      startTime: s.startTime,
      endTime: s.endTime,
      price: s.price,
      courtId: s.court.id,
      courtNameFa: s.court.nameFa,
      courtNameEn: s.court.nameEn,
      sportId: s.court.sport?.id || s.court.sportId,
      sportSlug: s.court.sport?.slug || '',
      sportNameFa: s.court.sport?.nameFa || '',
    }))

  return {
    club: { id: club.id, slug: club.slug, nameFa: club.nameFa, nameEn: club.nameEn },
    today: todayDateString(),
    horizonEnd,
    allowlist: openMatchClubAllowlist(),
    slots,
  }
})
