import { assertPackagesEnabled } from '../../../utils/packagesGate'
import { assertCoachCourtSport, requireApprovedCoach, requireCoachBookableClub } from '../../../utils/coachClubLinks'
import { expandPackageSessions, findPackageConflicts } from '../../../utils/packages'
import {
  expandDayTimeRanges,
  type DayTimeRange,
} from '#shared/recurringSessions.ts'

export default defineEventHandler(async (event) => {
  assertPackagesEnabled(event)
  const user = await requireRole(event, 'COACH')
  const coach = await requireApprovedCoach(user.id)
  const body = await readBody<{
    clubId?: string
    courtId?: string
    startDate?: string
    finishDate?: string
    days?: string[]
    dayTimes?: Record<string, DayTimeRange>
    timesJson?: string
    excludePackageId?: string
  }>(event)

  if (!body.clubId || !body.courtId || !body.startDate || !body.finishDate || !body.days?.length) {
    throw createError({ statusCode: 400, statusMessage: 'clubId, courtId, dates, and days required' })
  }
  const club = await requireCoachBookableClub(body.clubId, coach.sportId)
  const court = await prisma.court.findFirst({
    where: { id: body.courtId, clubId: body.clubId },
    select: { sportId: true },
  })
  if (!court) throw createError({ statusCode: 404, statusMessage: 'Court not found' })
  assertCoachCourtSport(court.sportId, coach.sportId)

  const duration = club.defaultSessionDurationMinutes || 60
  const sessions = expandPackageSessions({
    startDate: body.startDate,
    finishDate: body.finishDate,
    days: body.days,
    dayTimes: body.dayTimes,
    timesJson: body.timesJson,
  }, duration)

  const conflicts = await findPackageConflicts({
    clubId: body.clubId,
    courtId: body.courtId,
    coachId: coach.id,
    sessions,
    excludePackageId: body.excludePackageId,
  })

  return {
    sessions,
    sessionCount: sessions.length,
    conflicts,
    dayTimesExpanded: body.dayTimes ? expandDayTimeRanges(body.dayTimes) : null,
  }
})
