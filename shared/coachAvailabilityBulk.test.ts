import { describe, expect, it } from 'vitest'
import {
  datesForDayOfWeekInRange,
  previewCoachAvailabilityBulk,
  simulateAvailabilityAfterBulk,
} from './coachAvailabilityBulk'

describe('datesForDayOfWeekInRange', () => {
  it('lists Mondays between two dates', () => {
    const dates = datesForDayOfWeekInRange('2025-01-06', '2025-01-20', [1])
    expect(dates).toEqual(['2025-01-06', '2025-01-13', '2025-01-20'])
  })
})

describe('previewCoachAvailabilityBulk', () => {
  const existing = [{ id: 'a1', dayOfWeek: 1, startTime: '09:00', endTime: '12:00' }]

  it('flags overlapping availability when override is off', () => {
    const conflicts = previewCoachAvailabilityBulk({
      existing,
      input: {
        startDate: '2025-02-01',
        finishDate: '2025-02-28',
        weekdays: [1],
        startTime: '11:00',
        endTime: '17:00',
        confirmOverride: false,
      },
      sessions: [],
      courtBookings: [],
    })
    expect(conflicts.some((c) => c.kind === 'availability_overlap')).toBe(true)
  })

  it('flags session uncovered when override replaces a covering window', () => {
    const conflicts = previewCoachAvailabilityBulk({
      existing,
      input: {
        startDate: '2025-02-03',
        finishDate: '2025-02-03',
        weekdays: [1],
        startTime: '11:00',
        endTime: '17:00',
        confirmOverride: true,
      },
      sessions: [{
        id: 's1',
        date: '2025-02-03',
        startTime: '10:00',
        endTime: '11:00',
      }],
      courtBookings: [],
    })
    expect(conflicts.some((c) => c.kind === 'session_uncovered')).toBe(true)
  })
})

describe('simulateAvailabilityAfterBulk', () => {
  it('removes overlapping rows when override is on', () => {
    const simulated = simulateAvailabilityAfterBulk(
      [{ id: 'a1', dayOfWeek: 1, startTime: '09:00', endTime: '12:00' }],
      {
        startDate: '2025-01-01',
        finishDate: '2025-12-31',
        weekdays: [1],
        startTime: '11:00',
        endTime: '17:00',
        confirmOverride: true,
      },
    )
    expect(simulated).toEqual([{
      id: expect.stringMatching(/^new-/),
      dayOfWeek: 1,
      startTime: '11:00',
      endTime: '17:00',
    }])
  })
})