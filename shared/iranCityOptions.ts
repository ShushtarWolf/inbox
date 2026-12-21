import { IRAN_CITY_VALUES } from './iranCityValues.data.ts'

export { IRAN_CITY_VALUES }
export type { IranCityValue } from './iranCityValues.data.ts'
export { filterIranCityValues, iranCitySearchIncludes, isKnownIranCityValue } from './iranCitySearch.ts'

/** @deprecated Use IRAN_CITY_VALUES — kept for legacy i18n keys on club filter chips. */
export const IRAN_CITY_OPTIONS = [
  { value: 'تهران', key: 'tehran' },
  { value: 'اصفهان', key: 'isfahan' },
  { value: 'شیراز', key: 'shiraz' },
] as const

export function normalizeCoachCity(raw?: string | null): string | null {
  const trimmed = raw?.trim()
  return trimmed || null
}