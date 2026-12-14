/** Persian city labels used for club/coach pickers (keys map to `clubs.cityOptions.*` i18n). */
export const IRAN_CITY_OPTIONS = [
  { value: 'تهران', key: 'tehran' },
  { value: 'اصفهان', key: 'isfahan' },
  { value: 'شیراز', key: 'shiraz' },
] as const

export type IranCityValue = (typeof IRAN_CITY_OPTIONS)[number]['value']

export function normalizeCoachCity(raw?: string | null): string | null {
  const trimmed = raw?.trim()
  return trimmed || null
}