import { describe, expect, it } from 'vitest'
import {
  buildOwnerSeasonReserveQuery,
  calendarSelectionHasScheduleGap,
  hourlySlotCountForRun,
  parseSeasonReserveRulesFromQuery,
  weeklyRuleSeedFromCalendarSlots,
  weeklyRuleSeedsFromCalendarSlots,
} from './ownerSeasonReserveQuery'

const slot = (
  id: string,
  startTime: string,
  endTime: string,
  overrides: Partial<{ date: string; courtId: string; displayStatus: string }> = {},
) => ({
  id,
  date: '2026-12-18',
  courtId: 'court-a',
  displayStatus: 'FREE',
  startTime,
  endTime,
  ...overrides,
})

function consecutiveSlots(n: number, startHour = 13, courtId = 'court-a') {
  const slots = []
  for (let i = 0; i < n; i += 1) {
    const h = startHour + i
    slots.push(slot(String(i + 1), `${String(h).padStart(2, '0')}:00`, `${String(h + 1).padStart(2, '0')}:00`, { courtId }))
  }
  return slots
}

describe('weeklyRuleSeedsFromCalendarSlots (N consecutive hours)', () => {
  it.each([
    { n: 1, end: '14:00', hours: 1 },
    { n: 2, end: '15:00', hours: 2 },
    { n: 3, end: '16:00', hours: 3 },
    { n: 5, end: '18:00', hours: 5 },
  ])('merges $n consecutive slots into start 13:00 → end $end', ({ n, end, hours }) => {
    const selected = consecutiveSlots(n)
    const seeds = weeklyRuleSeedsFromCalendarSlots({
      anchorDate: '2026-12-18',
      selected,
      anchor: selected[0],
    })
    expect(seeds).toHaveLength(1)
    expect(seeds[0]).toMatchObject({
      courtIds: ['court-a'],
      weekday: 'Fri',
      startTime: '13:00',
      endTime: end,
    })
    expect(hourlySlotCountForRun(seeds[0]!.startTime, seeds[0]!.endTime)).toBe(hours)
  })

  it('splits non-consecutive same-court hours into separate weekly rows', () => {
    const selected = [
      slot('1', '13:00', '14:00'),
      slot('2', '15:00', '16:00'),
    ]
    const seeds = weeklyRuleSeedsFromCalendarSlots({
      anchorDate: '2026-12-18',
      selected,
      anchor: selected[0],
    })
    expect(seeds).toHaveLength(2)
    expect(seeds.map((s) => s.endTime).sort()).toEqual(['14:00', '16:00'])
    expect(calendarSelectionHasScheduleGap({
      anchorDate: '2026-12-18',
      selected,
      anchor: selected[0],
    })).toBe(true)
  })

  it('merges each court’s contiguous run when multi-court is enabled', () => {
    const selected = [
      ...consecutiveSlots(2, 13, 'court-a'),
      ...consecutiveSlots(2, 13, 'court-b'),
    ]
    const seeds = weeklyRuleSeedsFromCalendarSlots({
      anchorDate: '2026-12-18',
      selected,
      anchor: selected[0],
    })
    expect(seeds).toHaveLength(1)
    expect(seeds[0]!.courtIds.sort()).toEqual(['court-a', 'court-b'])
    expect(seeds[0]!.endTime).toBe('15:00')
  })

  it('caps merged end at club close (24:00) without extending past it', () => {
    const selected = [
      slot('1', '22:00', '23:00'),
      slot('2', '23:00', '24:00'),
    ]
    const seeds = weeklyRuleSeedsFromCalendarSlots({
      anchorDate: '2026-12-18',
      selected,
      anchor: selected[0],
    })
    expect(seeds[0]?.endTime).toBe('24:00')
    expect(hourlySlotCountForRun(seeds[0]!.startTime, seeds[0]!.endTime)).toBe(2)
  })
})

describe('weeklyRuleSeedFromCalendarSlots (anchor court only)', () => {
  it('ignores FREE slots on other courts when multiCourt is off', () => {
    const selected = [
      slot('1', '13:00', '14:00'),
      slot('2', '14:00', '15:00', { courtId: 'court-b' }),
    ]
    expect(weeklyRuleSeedFromCalendarSlots({
      anchorDate: '2026-12-18',
      selected,
      anchor: selected[0],
    })?.endTime).toBe('14:00')
  })
})

describe('buildOwnerSeasonReserveQuery', () => {
  it('puts merged endTime on the season wizard URL for any N (IB-91)', () => {
    for (const n of [1, 2, 3, 5]) {
      const selected = consecutiveSlots(n)
      const last = selected[selected.length - 1]!
      const q = buildOwnerSeasonReserveQuery({
        anchorDate: '2026-12-18',
        selected,
        anchor: selected[0],
      })
      expect(q.startTime).toBe('13:00')
      expect(q.endTime).toBe(last.endTime.slice(0, 5))
    }
  })

  it('encodes gapped selection as rules JSON and scheduleGap', () => {
    const selected = [
      slot('1', '13:00', '14:00'),
      slot('2', '15:00', '16:00'),
    ]
    const q = buildOwnerSeasonReserveQuery({
      anchorDate: '2026-12-18',
      selected,
      anchor: selected[0],
    })
    expect(q.scheduleGap).toBe('1')
    expect(q.rules).toBeTruthy()
    const parsed = parseSeasonReserveRulesFromQuery(q)
    expect(parsed).toHaveLength(2)
  })

  it('toolbar entry does not prefill court or times', () => {
    expect(buildOwnerSeasonReserveQuery({
      anchorDate: '2026-12-18',
      selected: [slot('1', '13:00', '14:00')],
      toolbarEntry: true,
    })).toEqual({ start: '2026-12-18' })
  })
})

describe('parseSeasonReserveRulesFromQuery', () => {
  it('round-trips multi-rule JSON from calendar handoff', () => {
    const rules = [
      { weekday: 'Fri', courtIds: ['court-a'], startTime: '13:00', endTime: '14:00' },
      { weekday: 'Fri', courtIds: ['court-a'], startTime: '15:00', endTime: '16:00' },
    ]
    const fromQuery = parseSeasonReserveRulesFromQuery({
      start: '2026-12-18',
      rules: JSON.stringify(rules),
    })
    expect(fromQuery).toEqual(rules)
  })
})