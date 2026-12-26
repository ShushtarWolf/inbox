import { iranCitySearchIncludes } from './iranCitySearch.ts'

export type CoachClubSearchRow = {
  id: string
  nameFa: string
  nameEn: string
  city: string
}

export function coachClubMatchesSearch(club: CoachClubSearchRow, query: string): boolean {
  const q = query.trim()
  if (!q) return true
  return (
    iranCitySearchIncludes(club.nameFa, q)
    || iranCitySearchIncludes(club.nameEn, q)
    || iranCitySearchIncludes(club.city, q)
  )
}

export function filterCoachClubOptions(
  clubs: CoachClubSearchRow[],
  query: string,
  limit = 80,
): CoachClubSearchRow[] {
  const q = query.trim()
  if (!q) return clubs.slice(0, limit)
  const out: CoachClubSearchRow[] = []
  for (const club of clubs) {
    if (coachClubMatchesSearch(club, q)) {
      out.push(club)
      if (out.length >= limit) break
    }
  }
  return out
}