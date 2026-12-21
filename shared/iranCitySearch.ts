import { guestSearchTextIncludes, normalizeGuestSearchComparableText } from './guestSearchNormalize.ts'
import { IRAN_CITY_VALUES } from './iranCityValues.data.ts'

const IRAN_CITY_VALUE_SET = new Set<string>(IRAN_CITY_VALUES)

function collapsedComparable(raw: string): string {
  return normalizeGuestSearchComparableText(raw).replace(/\s+/g, '')
}

/** Match city labels while tolerating Arabic/Persian glyph variants, ZWNJ, and optional spaces. */
export function iranCitySearchIncludes(haystack: string, needle: string): boolean {
  if (guestSearchTextIncludes(haystack, needle)) return true
  const n = collapsedComparable(needle)
  if (!n) return true
  return collapsedComparable(haystack).includes(n)
}

export function filterIranCityValues(query: string, limit = 80): string[] {
  const q = query.trim()
  if (!q) return [...IRAN_CITY_VALUES].slice(0, limit)
  const out: string[] = []
  for (const city of IRAN_CITY_VALUES) {
    if (iranCitySearchIncludes(city, q)) {
      out.push(city)
      if (out.length >= limit) break
    }
  }
  return out
}

export function isKnownIranCityValue(value: string | null | undefined): boolean {
  const trimmed = value?.trim()
  if (!trimmed) return false
  return IRAN_CITY_VALUE_SET.has(trimmed)
}