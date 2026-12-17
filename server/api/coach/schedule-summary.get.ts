import { addDaysToIsoDate, daysBetweenCalendarDates } from '#shared/localDate.ts'

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const MAX_SUMMARY_DAYS = 62

export default defineEventHandler(async (event) => {
  assertCoachProductEnabled(event)
  const user = await requireRole(event, 'COACH')
  const coach = await prisma.coach.findUnique({
    where: { userId: user.id },
    include: { availability: true },
  })
  if (!coach) throw createError({ statusCode: 404, statusMessage: 'Coach profile not found' })

  const query = getQuery(event)
  const start = typeof query.start === 'string' && ISO_DATE.test(query.start) ? query.start : todayDateStr()
  const end = typeof query.end === 'string' && ISO_DATE.test(query.end) ? query.end : start
  if (end < start || daysBetweenCalendarDates(start, end) > MAX_SUMMARY_DAYS) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid range' })
  }

  const availabilityByDow = new Set(coach.availability.map((row) => row.dayOfWeek))

  const sessions = await prisma.coachSession.groupBy({
    by: ['date'],
    where: {
      coachId: coach.id,
      status: { not: 'CANCELLED' },
      date: { gte: start, lte: end },
    },
    _count: { _all: true },
  })
  const sessionCountByDate = new Map(sessions.map((row) => [row.date, row._count._all]))

  const days: Array<{ date: string; sessionCount: number; hasAvailability: boolean }> = []
  const span = daysBetweenCalendarDates(start, end)
  for (let i = 0; i <= span; i++) {
    const date = addDaysToIsoDate(start, i)
    const dayOfWeek = new Date(`${date}T12:00:00Z`).getUTCDay()
    days.push({
      date,
      sessionCount: sessionCountByDate.get(date) || 0,
      hasAvailability: availabilityByDow.has(dayOfWeek),
    })
  }

  return { start, end, days }
})