import { describe, expect, it } from 'vitest'
import { demoAthleteReviewBookingDate } from './demoAthleteReviewSeedDate.ts'
import { isoToJalaali } from './jalali.ts'
import { addDaysToIsoDate } from './localDate.ts'

function monthKey(iso: string) {
  const j = isoToJalaali(iso)
  return `${j.jy}-${String(j.jm).padStart(2, '0')}`
}

describe('demoAthleteReviewBookingDate', () => {
  it('returns a date strictly before today in the same Jalali month when not day 1', () => {
    const today = '2026-12-25'
    const booking = demoAthleteReviewBookingDate(today)
    expect(booking < today).toBe(true)
    expect(monthKey(booking)).toBe(monthKey(today))
  })

  it('uses the previous Jalali month on the first day of a Jalali month (CI regression)', () => {
    const today = '2026-12-22' // 1405/10/01
    const booking = demoAthleteReviewBookingDate(today)
    expect(booking < today).toBe(true)
    expect(monthKey(booking)).toBe('1405-09')
    expect(booking).not.toBe(addDaysToIsoDate(today, -14))
  })
})