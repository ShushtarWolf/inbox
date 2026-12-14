import { clockTime, sortSlotsByTimeThenCourt } from './courtSlotSelection.ts'
import { isEndAfterStart, weekdayNameFromDate } from './recurringSessions.ts'

export type SeasonReserveCalendarSlot = {
  id?: string
  date?: string | null
  courtId?: string | null
  startTime: string
  endTime: string
  displayStatus?: string | null
}

/** Pick FREE slots on the anchor court (fallback: anchor only) for season wizard prefill. */
export function seasonReserveSlotsForPrefill(
  selected: SeasonReserveCalendarSlot[],
  anchor: SeasonReserveCalendarSlot | null | undefined,
): SeasonReserveCalendarSlot[] {
  if (!anchor) return []
  const courtId = anchor.courtId || ''
  const free = selected.filter((slot) => String(slot.displayStatus || 'FREE') === 'FREE')
  const onCourt = courtId
    ? free.filter((slot) => slot.courtId === courtId)
  : []
  const pool = onCourt.length ? onCourt : (free.length ? free : [anchor])
  const courtOrder = courtId ? [courtId] : []
  return sortSlotsByTimeThenCourt(pool, courtOrder)
}

/**
 * Merge multi-selected same-court FREE hours into one weekly rule seed
 * (min start → max end), matching in-calendar `computeNarrowedSelectionToAnchorCourt`.
 */
export function weeklyRuleSeedFromCalendarSlots(opts: {
  anchorDate: string
  selected: SeasonReserveCalendarSlot[]
  anchor?: SeasonReserveCalendarSlot | null
}): {
  courtId: string
  weekday: string
  startTime: string
  endTime: string
} | null {
  const anchor = opts.anchor
    || sortSlotsByTimeThenCourt(opts.selected, [])[0]
    || null
  if (!anchor) return null

  const pool = seasonReserveSlotsForPrefill(opts.selected, anchor)
  if (!pool.length) return null

  const anchorDate = anchor.date || opts.anchorDate
  const weekday = weekdayNameFromDate(anchorDate)
  const starts = pool.map((slot) => clockTime(slot.startTime)).filter(Boolean).sort()
  const ends = pool.map((slot) => clockTime(slot.endTime)).filter(Boolean).sort()
  const startTime = starts[0] || clockTime(anchor.startTime) || '12:00'
  let endTime = ends[ends.length - 1] || clockTime(anchor.endTime) || '13:00'
  if (!isEndAfterStart(startTime, endTime)) {
    const hour = Number.parseInt(startTime.slice(0, 2), 10) + 1
    endTime = `${String(hour).padStart(2, '0')}:00`
  }

  const courtId = anchor.courtId || pool[0]?.courtId || ''
  if (!courtId) return null

  return { courtId, weekday, startTime, endTime }
}

export type SeasonReserveQueryInputs = {
  anchorDate: string
  selected: SeasonReserveCalendarSlot[]
  anchor?: SeasonReserveCalendarSlot | null
  guestName?: string
  guestMobile?: string
  comments?: string
  toolbarEntry?: boolean
}

/** Build `/owner/reserve/season` query from owner calendar selection. */
export function buildOwnerSeasonReserveQuery(opts: SeasonReserveQueryInputs): Record<string, string> {
  const query: Record<string, string> = { start: opts.anchorDate }
  if (opts.toolbarEntry) return query

  const seed = weeklyRuleSeedFromCalendarSlots({
    anchorDate: opts.anchorDate,
    selected: opts.selected,
    anchor: opts.anchor,
  })
  if (seed) {
    query.courtId = seed.courtId
    query.startTime = seed.startTime
    query.endTime = seed.endTime
    query.weekday = seed.weekday
  }

  if (opts.guestName?.trim()) query.guestName = opts.guestName.trim()
  if (opts.guestMobile?.trim()) query.guestMobile = opts.guestMobile.trim()
  if (opts.comments?.trim()) query.comments = opts.comments.trim()

  return query
}