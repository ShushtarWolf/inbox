import { describe, expect, it } from 'vitest'
import {
  buildOwnerSeasonReserveQuery,
  weeklyRuleSeedFromCalendarSlots,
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

describe('weeklyRuleSeedFromCalendarSlots', () => {
  it('merges two consecutive same-court hours into 13:00–15:00', () => {
    const selected = [
      slot('1', '13:00', '14:00'),
      slot('2', '14:00', '15:00'),
    ]
    expect(weeklyRuleSeedFromCalendarSlots({
      anchorDate: '2026-12-18',
      selected,
      anchor: selected[0],
    })).toEqual({
      courtId: 'court-a',
      weekday: 'Fri',
      startTime: '13:00',
      endTime: '15:00',
    })
  })

  it('ignores FREE slots on other courts when anchor court is set', () => {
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
  it('puts merged endTime on the season wizard URL (IB-91)', () => {
    const q = buildOwnerSeasonReserveQuery({
      anchorDate: '2026-12-18',
      selected: [
        slot('1', '13:00', '14:00'),
        slot('2', '14:00', '15:00'),
      ],
      anchor: slot('1', '13:00', '14:00'),
    })
    expect(q).toMatchObject({
      start: '2026-12-18',
      courtId: 'court-a',
      startTime: '13:00',
      endTime: '15:00',
      weekday: 'Fri',
    })
  })

  it('toolbar entry does not prefill court or times', () => {
    expect(buildOwnerSeasonReserveQuery({
      anchorDate: '2026-12-18',
      selected: [slot('1', '13:00', '14:00')],
      toolbarEntry: true,
    })).toEqual({ start: '2026-12-18' })
  })
})