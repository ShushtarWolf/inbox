import { isoToJalaali, jalaaliDaysInMonth, jalaaliToIso } from './jalali.ts'

/**
 * ISO date for the seed athlete court booking used in review / history e2e.
 * Must be strictly before `today` and visible in the default Jalali month view
 * (athlete bookings list scopes cards to the visible calendar month).
 */
export function demoAthleteReviewBookingDate(today: string): string {
  const j = isoToJalaali(today)
  if (j.jd > 1) {
    return jalaaliToIso(j.jy, j.jm, j.jd - 1)
  }
  const prevJm = j.jm === 1 ? 12 : j.jm - 1
  const prevJy = j.jm === 1 ? j.jy - 1 : j.jy
  const lastDay = jalaaliDaysInMonth(prevJy, prevJm)
  return jalaaliToIso(prevJy, prevJm, lastDay)
}