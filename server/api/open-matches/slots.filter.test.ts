import { describe, expect, it } from 'vitest'
import { minutesUntilSlotStart } from '#shared/localDate.ts'

/** Mirrors server/api/open-matches/slots.get.ts future-slot filter. */
function filterFutureFreeSlots<T extends { date: string, startTime: string }>(
  rows: T[],
  take: number,
): T[] {
  return rows
    .filter((s) => minutesUntilSlotStart(s.date, s.startTime) > 0)
    .slice(0, take)
}

describe('open-matches slots future filter', () => {
  it('drops past morning slots and keeps evening / multi-day', () => {
    const pastMorning = { id: 'past', date: '2020-01-01', startTime: '08:00' }
    const farFuture = { id: 'future', date: '2099-06-15', startTime: '20:00' }
    const nextDay = { id: 'next', date: '2099-06-16', startTime: '09:00' }

    const slots = filterFutureFreeSlots([pastMorning, farFuture, nextDay], 40)
    expect(slots.map((s) => s.id)).toEqual(['future', 'next'])
  })

  it('respects take limit after filtering', () => {
    const rows = Array.from({ length: 5 }, (_, i) => ({
      id: `s${i}`,
      date: '2099-07-01',
      startTime: `${10 + i}:00`.padStart(5, '0'),
    }))
    expect(filterFutureFreeSlots(rows, 2)).toHaveLength(2)
  })
})
