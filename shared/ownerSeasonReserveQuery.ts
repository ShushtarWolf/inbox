import { clockTime, sortSlotsByTimeThenCourt } from './courtSlotSelection.ts'
import { isEndAfterStart, timeToMinutes, timesInRange, weekdayNameFromDate } from './recurringSessions.ts'

/** Latest bookable end for merged hourly season rules (inclusive close at 24:00). */
export const SEASON_RESERVE_MAX_END_TIME = '24:00'

export type SeasonReserveCalendarSlot = {
  id?: string
  date?: string | null
  courtId?: string | null
  startTime: string
  endTime: string
  displayStatus?: string | null
}

export type WeeklyRuleSeed = {
  weekday: string
  courtIds: string[]
  startTime: string
  endTime: string
}

/** Pick FREE slots for season wizard prefill (multi-court or anchor court only). */
export function seasonReserveSlotsForPrefill(
  selected: SeasonReserveCalendarSlot[],
  anchor: SeasonReserveCalendarSlot | null | undefined,
  multiCourt = true,
): SeasonReserveCalendarSlot[] {
  if (!anchor) return []
  const courtId = anchor.courtId || ''
  const free = selected.filter((slot) => String(slot.displayStatus || 'FREE') === 'FREE')
  const onCourt = courtId
    ? free.filter((slot) => slot.courtId === courtId)
    : []
  const pool = multiCourt
    ? (free.length ? free : [anchor])
    : (onCourt.length ? onCourt : (free.length ? free : [anchor]))
  const courtOrder = courtId ? [courtId] : uniqueOrdered(free.map((s) => s.courtId || '').filter(Boolean))
  return sortSlotsByTimeThenCourt(pool, courtOrder)
}

function uniqueOrdered(values: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const v of values) {
    if (!v || seen.has(v)) continue
    seen.add(v)
    out.push(v)
  }
  return out
}

function groupKey(weekday: string, courtId: string) {
  return `${weekday}\0${courtId}`
}

/** Split same-day same-court slots into contiguous hour runs (13–14 + 14–15 → one run). */
function contiguousRuns(slots: SeasonReserveCalendarSlot[]): Array<{ startTime: string; endTime: string }> {
  const sorted = [...slots].sort((a, b) =>
    clockTime(a.startTime).localeCompare(clockTime(b.startTime)),
  )
  const runs: Array<{ start: string; end: string }> = []
  for (const slot of sorted) {
    const start = clockTime(slot.startTime)
    const end = clockTime(slot.endTime)
    const last = runs[runs.length - 1]
    if (last && last.end === start) {
      last.end = end
    }
    else {
      runs.push({ start, end })
    }
  }
  return runs.map((r) => ({ startTime: r.start, endTime: r.end }))
}

function normalizeRunTimes(startTime: string, endTime: string): { startTime: string; endTime: string } | null {
  const start = clockTime(startTime)
  let end = clockTime(endTime)
  if (timeToMinutes(start) >= timeToMinutes(SEASON_RESERVE_MAX_END_TIME)) return null
  if (timeToMinutes(end) > timeToMinutes(SEASON_RESERVE_MAX_END_TIME)) {
    end = SEASON_RESERVE_MAX_END_TIME
  }
  if (!isEndAfterStart(start, end)) {
    const hour = Number.parseInt(start.slice(0, 2), 10) + 1
    end = `${String(hour).padStart(2, '0')}:00`
    if (timeToMinutes(end) > timeToMinutes(SEASON_RESERVE_MAX_END_TIME)) {
      end = SEASON_RESERVE_MAX_END_TIME
    }
  }
  if (!isEndAfterStart(start, end)) return null
  return { startTime: start, endTime: end }
}

/** True when selected FREE hours on a court/day are not one contiguous run (gaps → multiple weekly rows). */
export function calendarSelectionHasScheduleGap(opts: {
  anchorDate: string
  selected: SeasonReserveCalendarSlot[]
  anchor?: SeasonReserveCalendarSlot | null
}): boolean {
  const anchor = opts.anchor
    || sortSlotsByTimeThenCourt(opts.selected, [])[0]
    || null
  if (!anchor) return false
  const pool = seasonReserveSlotsForPrefill(opts.selected, anchor, true)
  const anchorDate = anchor.date || opts.anchorDate
  const byGroup = new Map<string, SeasonReserveCalendarSlot[]>()
  for (const slot of pool) {
    const courtId = slot.courtId || anchor.courtId || ''
    if (!courtId) continue
    const weekday = weekdayNameFromDate(slot.date || anchorDate)
    const key = groupKey(weekday, courtId)
    const list = byGroup.get(key) || []
    list.push(slot)
    byGroup.set(key, list)
  }
  for (const groupSlots of byGroup.values()) {
    if (contiguousRuns(groupSlots).length > 1) return true
  }
  return false
}

/** Hour count covered by a merged run (13:00–15:00 → 2). */
export function hourlySlotCountForRun(startTime: string, endTime: string): number {
  return timesInRange(clockTime(startTime), clockTime(endTime)).length
}

/**
 * Build weekly rule seeds from calendar selection: per (weekday, court) merge contiguous
 * hours; same weekday + time range across courts → one seed with multiple courtIds.
 */
export function weeklyRuleSeedsFromCalendarSlots(opts: {
  anchorDate: string
  selected: SeasonReserveCalendarSlot[]
  anchor?: SeasonReserveCalendarSlot | null
  /** Season handoff uses all selected courts; anchor-only when false. */
  multiCourt?: boolean
}): WeeklyRuleSeed[] {
  const anchor = opts.anchor
    || sortSlotsByTimeThenCourt(opts.selected, [])[0]
    || null
  if (!anchor) return []

  const multiCourt = opts.multiCourt !== false
  const pool = seasonReserveSlotsForPrefill(opts.selected, anchor, multiCourt)
  if (!pool.length) return []

  const anchorDate = anchor.date || opts.anchorDate
  const byGroup = new Map<string, SeasonReserveCalendarSlot[]>()
  for (const slot of pool) {
    const courtId = slot.courtId || anchor.courtId || ''
    if (!courtId) continue
    const weekday = weekdayNameFromDate(slot.date || anchorDate)
    const key = groupKey(weekday, courtId)
    const list = byGroup.get(key) || []
    list.push(slot)
    byGroup.set(key, list)
  }

  const raw: WeeklyRuleSeed[] = []
  for (const [, groupSlots] of byGroup) {
    const weekday = weekdayNameFromDate(groupSlots[0]?.date || anchorDate)
    const courtId = groupSlots[0]?.courtId || anchor.courtId || ''
    for (const run of contiguousRuns(groupSlots)) {
      const norm = normalizeRunTimes(run.startTime, run.endTime)
      if (!norm || !courtId) continue
      raw.push({
        weekday,
        courtIds: [courtId],
        startTime: norm.startTime,
        endTime: norm.endTime,
      })
    }
  }

  const merged = new Map<string, WeeklyRuleSeed>()
  for (const seed of raw) {
    const key = `${seed.weekday}\0${seed.startTime}\0${seed.endTime}`
    const existing = merged.get(key)
    if (existing) {
      existing.courtIds = uniqueOrdered([...existing.courtIds, ...seed.courtIds])
    }
    else {
      merged.set(key, {
        weekday: seed.weekday,
        courtIds: [...seed.courtIds],
        startTime: seed.startTime,
        endTime: seed.endTime,
      })
    }
  }

  return [...merged.values()].sort((a, b) =>
    a.weekday.localeCompare(b.weekday)
      || a.startTime.localeCompare(b.startTime)
      || (a.courtIds[0] || '').localeCompare(b.courtIds[0] || ''),
  )
}

/**
 * Merge multi-selected same-court FREE hours into one weekly rule seed
 * (min start → max end), matching in-calendar `computeNarrowedSelectionToAnchorCourt`.
 * @deprecated Prefer `weeklyRuleSeedsFromCalendarSlots`; kept for narrow single-court tests.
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
  const seeds = weeklyRuleSeedsFromCalendarSlots({ ...opts, multiCourt: false })
  const anchorCourt = opts.anchor?.courtId
  const pick = anchorCourt
    ? seeds.find((s) => s.courtIds.includes(anchorCourt)) || seeds[0]
    : seeds[0]
  if (!pick?.courtIds[0]) return null
  return {
    courtId: pick.courtIds[0],
    weekday: pick.weekday,
    startTime: pick.startTime,
    endTime: pick.endTime,
  }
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

const RULES_QUERY_KEY = 'rules'

export function encodeSeasonReserveRuleSeedsToQuery(
  seeds: WeeklyRuleSeed[],
  base: Record<string, string>,
): Record<string, string> {
  if (!seeds.length) return base

  const first = seeds[0]!
  base.courtId = first.courtIds[0] || ''
  base.startTime = first.startTime
  base.endTime = first.endTime
  base.weekday = first.weekday

  if (seeds.length === 1 && first.courtIds.length > 1) {
    base.courtIds = first.courtIds.join(',')
  }
  else if (seeds.length > 1) {
    base[RULES_QUERY_KEY] = JSON.stringify(seeds.map((s) => ({
      weekday: s.weekday,
      courtIds: s.courtIds,
      startTime: s.startTime,
      endTime: s.endTime,
    })))
  }

  return base
}

/** Parse season wizard weekly rules from route query (calendar handoff or share URL). */
export function parseSeasonReserveRulesFromQuery(
  q: Record<string, unknown>,
): WeeklyRuleSeed[] {
  const rulesRaw = String(q[RULES_QUERY_KEY] || '').trim()
  if (rulesRaw) {
    try {
      const parsed = JSON.parse(rulesRaw) as unknown
      if (Array.isArray(parsed)) {
        return parsed
          .map((row) => {
            if (!row || typeof row !== 'object') return null
            const r = row as Record<string, unknown>
            const courtIds = Array.isArray(r.courtIds)
              ? r.courtIds.map((id) => String(id).trim()).filter(Boolean)
              : String(r.courtId || '').trim()
                ? [String(r.courtId).trim()]
                : []
            const weekday = String(r.weekday || '').trim()
            const startTime = String(r.startTime || '').trim().slice(0, 5)
            const endTime = String(r.endTime || '').trim().slice(0, 5)
            if (!courtIds.length || !weekday || !startTime || !endTime) return null
            return { weekday, courtIds, startTime, endTime } satisfies WeeklyRuleSeed
          })
          .filter((s): s is WeeklyRuleSeed => Boolean(s))
      }
    }
    catch {
      /* fall through to flat params */
    }
  }

  const courtIdsFromList = String(q.courtIds || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  const courtId = String(q.courtId || '').trim()
  const courtIds = courtIdsFromList.length
    ? courtIdsFromList
    : (courtId ? [courtId] : [])
  const startTime = String(q.startTime || '').trim().slice(0, 5)
  const endTimeRaw = String(q.endTime || '').trim().slice(0, 5)
  const weekday = String(q.weekday || '').trim()
  const start = String(q.start || q.date || '').trim()

  if (!courtIds.length && !startTime) return []

  const endTime = endTimeRaw || (startTime
    ? `${String(Number.parseInt(startTime.slice(0, 2), 10) + 1).padStart(2, '0')}:00`
    : '19:00')

  return [{
    weekday: weekday || (start ? weekdayNameFromDate(start) : 'Sat'),
    courtIds,
    startTime: startTime || '18:00',
    endTime,
  }]
}

/** Build `/owner/reserve/season` query from owner calendar selection. */
export function buildOwnerSeasonReserveQuery(opts: SeasonReserveQueryInputs): Record<string, string> {
  const query: Record<string, string> = { start: opts.anchorDate }
  if (opts.toolbarEntry) return query

  const seeds = weeklyRuleSeedsFromCalendarSlots({
    anchorDate: opts.anchorDate,
    selected: opts.selected,
    anchor: opts.anchor,
    multiCourt: true,
  })
  encodeSeasonReserveRuleSeedsToQuery(seeds, query)
  if (calendarSelectionHasScheduleGap({
    anchorDate: opts.anchorDate,
    selected: opts.selected,
    anchor: opts.anchor,
  })) {
    query.scheduleGap = '1'
  }

  if (opts.guestName?.trim()) query.guestName = opts.guestName.trim()
  if (opts.guestMobile?.trim()) query.guestMobile = opts.guestMobile.trim()
  if (opts.comments?.trim()) query.comments = opts.comments.trim()

  return query
}