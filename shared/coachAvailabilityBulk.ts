import { addDaysToIsoDate, daysBetweenCalendarDates } from './localDate.ts'
import { isEndAfterStart } from './recurringSessions.ts'

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const HHMM = /^\d{2}:\d{2}$/

export const COACH_AVAILABILITY_BULK_MAX_DAYS = 366

export type CoachAvailabilityRow = {
  id: string
  dayOfWeek: number
  startTime: string
  endTime: string
}

export type CoachAvailabilityBulkConflict =
  | {
      kind: 'availability_overlap'
      dayOfWeek: number
      existingId: string
      startTime: string
      endTime: string
    }
  | {
      kind: 'session_uncovered'
      date: string
      startTime: string
      endTime: string
      sessionId: string
    }
  | {
      kind: 'court_booking_overlap'
      date: string
      startTime: string
      endTime: string
      bookingId: string
    }

export type CoachAvailabilityBulkInput = {
  startDate: string
  finishDate: string
  /** JS Date.getDay() values 0–6 */
  weekdays: number[]
  startTime: string
  endTime: string
  confirmOverride: boolean
}

function padTime(value: string) {
  return value.trim().slice(0, 5)
}

export function timeIntervalsOverlap(
  existingStart: string,
  existingEnd: string,
  requestedStart: string,
  requestedEnd: string,
): boolean {
  return existingStart < requestedEnd && existingEnd > requestedStart
}

function availabilityCoversSession(
  windows: Array<{ dayOfWeek: number; startTime: string; endTime: string }>,
  dayOfWeek: number,
  sessionStart: string,
  sessionEnd: string,
) {
  return windows.some((item) =>
    item.dayOfWeek === dayOfWeek
    && item.startTime <= sessionStart
    && item.endTime >= sessionEnd,
  )
}

export function datesForDayOfWeekInRange(
  startDate: string,
  finishDate: string,
  dayOfWeeks: number[],
): string[] {
  const wanted = new Set(dayOfWeeks.filter((n) => n >= 0 && n <= 6))
  if (!wanted.size || !ISO_DATE.test(startDate) || !ISO_DATE.test(finishDate) || finishDate < startDate) {
    return []
  }
  const span = daysBetweenCalendarDates(startDate, finishDate)
  if (span > COACH_AVAILABILITY_BULK_MAX_DAYS) return []

  const dates: string[] = []
  for (let i = 0; i <= span; i++) {
    const date = addDaysToIsoDate(startDate, i)
    const dow = new Date(`${date}T12:00:00Z`).getUTCDay()
    if (wanted.has(dow)) dates.push(date)
  }
  return dates
}

export function normalizeCoachAvailabilityBulkInput(raw: Partial<CoachAvailabilityBulkInput>) {
  const startDate = String(raw.startDate || '').trim()
  const finishDate = String(raw.finishDate || '').trim()
  const startTime = padTime(String(raw.startTime || ''))
  const endTime = padTime(String(raw.endTime || ''))
  const weekdays = Array.isArray(raw.weekdays)
    ? [...new Set(raw.weekdays.map((n) => Math.trunc(Number(n))).filter((n) => n >= 0 && n <= 6))]
    : []
  const confirmOverride = Boolean(raw.confirmOverride)

  if (!ISO_DATE.test(startDate) || !ISO_DATE.test(finishDate) || finishDate < startDate) {
    throw new Error('Invalid date range')
  }
  if (daysBetweenCalendarDates(startDate, finishDate) > COACH_AVAILABILITY_BULK_MAX_DAYS) {
    throw new Error('Date range too long')
  }
  if (!HHMM.test(startTime) || !HHMM.test(endTime) || !isEndAfterStart(startTime, endTime)) {
    throw new Error('Invalid hours')
  }
  if (!weekdays.length) throw new Error('Select at least one weekday')

  return { startDate, finishDate, startTime, endTime, weekdays, confirmOverride }
}

/** Rows after bulk apply (no writes). */
export function simulateAvailabilityAfterBulk(
  existing: CoachAvailabilityRow[],
  input: CoachAvailabilityBulkInput,
): CoachAvailabilityRow[] {
  const { weekdays, startTime, endTime, confirmOverride } = input
  const weekdaySet = new Set(weekdays)
  const next: CoachAvailabilityRow[] = []

  for (const row of existing) {
    if (
      confirmOverride
      && weekdaySet.has(row.dayOfWeek)
      && timeIntervalsOverlap(row.startTime, row.endTime, startTime, endTime)
    ) {
      continue
    }
    next.push(row)
  }

  for (const dayOfWeek of weekdays) {
    const duplicate = next.find((row) =>
      row.dayOfWeek === dayOfWeek
      && row.startTime === startTime
      && row.endTime === endTime,
    )
    if (duplicate) continue
    next.push({
      id: `new-${dayOfWeek}-${startTime}-${endTime}`,
      dayOfWeek,
      startTime,
      endTime,
    })
  }

  return next.sort((a, b) =>
    a.dayOfWeek - b.dayOfWeek
    || a.startTime.localeCompare(b.startTime)
    || a.endTime.localeCompare(b.endTime))
}

export function previewCoachAvailabilityBulk(opts: {
  existing: CoachAvailabilityRow[]
  input: CoachAvailabilityBulkInput
  sessions: Array<{ id: string; date: string; startTime: string; endTime: string }>
  courtBookings: Array<{ id: string; date: string; startTime: string; endTime: string }>
}): CoachAvailabilityBulkConflict[] {
  const { existing, input, sessions, courtBookings } = opts
  const conflicts: CoachAvailabilityBulkConflict[] = []
  const { weekdays, startTime, endTime, confirmOverride, startDate, finishDate } = input
  const weekdaySet = new Set(weekdays)

  if (!confirmOverride) {
    for (const row of existing) {
      if (!weekdaySet.has(row.dayOfWeek)) continue
      if (timeIntervalsOverlap(row.startTime, row.endTime, startTime, endTime)) {
        conflicts.push({
          kind: 'availability_overlap',
          dayOfWeek: row.dayOfWeek,
          existingId: row.id,
          startTime: row.startTime,
          endTime: row.endTime,
        })
      }
    }
  }

  const dates = datesForDayOfWeekInRange(startDate, finishDate, weekdays)
  const dateSet = new Set(dates)
  const simulated = simulateAvailabilityAfterBulk(existing, input)

  for (const session of sessions) {
    if (!dateSet.has(session.date)) continue
    const dayOfWeek = new Date(`${session.date}T12:00:00Z`).getUTCDay()
    if (!weekdaySet.has(dayOfWeek)) continue
    const sStart = padTime(session.startTime)
    const sEnd = padTime(session.endTime)
    if (!availabilityCoversSession(simulated, dayOfWeek, sStart, sEnd)) {
      conflicts.push({
        kind: 'session_uncovered',
        date: session.date,
        startTime: sStart,
        endTime: sEnd,
        sessionId: session.id,
      })
    }
  }

  for (const booking of courtBookings) {
    if (!dateSet.has(booking.date)) continue
    const dayOfWeek = new Date(`${booking.date}T12:00:00Z`).getUTCDay()
    if (!weekdaySet.has(dayOfWeek)) continue
    const bStart = padTime(booking.startTime)
    const bEnd = padTime(booking.endTime)
    if (timeIntervalsOverlap(startTime, endTime, bStart, bEnd)) {
      conflicts.push({
        kind: 'court_booking_overlap',
        date: booking.date,
        startTime: bStart,
        endTime: bEnd,
        bookingId: booking.id,
      })
    }
  }

  const seen = new Set<string>()
  return conflicts.filter((c) => {
    const key = JSON.stringify(c)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
