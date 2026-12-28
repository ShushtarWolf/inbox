import { PUBLIC_CLUB_DIRECTORY_WHERE } from '#shared/clubDirectory.ts'
import { isListOnlyClub } from '#shared/listOnlyClub.ts'
import { DEFAULT_BOOKING_HORIZON_DAYS, isDateBeyondBookingHorizon } from '#shared/bookingHorizon.ts'
import { isPastDate, isSlotStartInPast } from '#shared/localDate.ts'
import { normalizeTod, slotMatchesTod } from '#shared/timeOfDay.ts'
import { computeMissingSlots } from '../../utils/slots'

/** Read-only summary of free sessions for directory and homepage cards. */
export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  const query = getQuery(event)
  const date = typeof query.date === 'string' && query.date ? query.date : todayDateStr()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))
    || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid date' })
  }
  const sport = typeof query.sport === 'string' ? query.sport : ''
  const tod = normalizeTod(query.tod)
  const counts: Record<string, number> = {}
  if (isPastDate(date)) return { date, counts }

  const clubs = (await prisma.club.findMany({
    where: PUBLIC_CLUB_DIRECTORY_WHERE,
    select: {
      id: true,
      credentialsJson: true,
      bookingHorizonDays: true,
      openHour: true,
      closeHour: true,
      defaultSessionDurationMinutes: true,
      courts: {
        select: {
          id: true,
          price: true,
          pricingJson: true,
          openHour: true,
          closeHour: true,
          sport: { select: { slug: true } },
        },
      },
    },
  })).filter(club => !isListOnlyClub(club))

  const courtIds = clubs.flatMap(club => club.courts.map(court => court.id))
  const [slots, external] = await Promise.all([
    prisma.slot.findMany({
      where: { courtId: { in: courtIds }, date },
      select: { courtId: true, startTime: true, displayStatus: true },
    }),
    prisma.externalOccupancySnapshot.findMany({
      where: { courtId: { in: courtIds }, date },
      select: { courtId: true, startTime: true },
    }),
  ])
  const existing = new Set(slots.map(slot => `${slot.courtId}:${slot.startTime}`))
  const blocked = new Set(external.map(slot => `${slot.courtId}:${slot.startTime.slice(0, 5)}`))

  for (const club of clubs) {
    counts[club.id] = 0
    if (isDateBeyondBookingHorizon(date, club.bookingHorizonDays ?? DEFAULT_BOOKING_HORIZON_DAYS)) continue
    const courts = club.courts.filter(court => !sport || court.sport.slug === sport)
    const ids = new Set(courts.map(court => court.id))
    const free = [
      ...slots.filter(slot => ids.has(slot.courtId) && slot.displayStatus === 'FREE'),
      ...computeMissingSlots(
        courts.map(court => ({
          courtId: court.id,
          price: court.price,
          pricingJson: court.pricingJson,
          openHour: court.openHour ?? club.openHour,
          closeHour: court.closeHour ?? club.closeHour,
          sessionDurationMinutes: club.defaultSessionDurationMinutes,
        })),
        date,
        existing,
      ),
    ]
    counts[club.id] = free.filter(slot =>
      !isSlotStartInPast(date, slot.startTime)
      && !blocked.has(`${slot.courtId}:${slot.startTime.slice(0, 5)}`)
      && slotMatchesTod(slot.startTime, tod),
    ).length
  }
  return { date, counts }
})