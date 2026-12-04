import { normalizeTod, type TimeOfDayPref } from './timeOfDay.ts'

export type HomeSearchHandoff = {
  sport?: string
  city?: string
  date?: string
  tod?: TimeOfDayPref | ''
}

/** Query params for `/clubs/:slug` from home/athlete search chips (matches See All handoff). */
export function buildHomeClubDetailQuery(handoff: HomeSearchHandoff): Record<string, string> {
  const query: Record<string, string> = {}
  if (handoff.sport) query.sport = handoff.sport
  if (handoff.city) query.city = handoff.city
  if (handoff.date) query.date = handoff.date
  const todQuery = normalizeTod(handoff.tod || '')
  if (todQuery) query.tod = todQuery
  return query
}