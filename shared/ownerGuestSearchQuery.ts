import { toAsciiDigits } from './digits.ts'
import { normalizeIranPhone } from './phone.ts'
import type { GuestSearchHit } from './guestSearch.ts'

export type OwnerGuestSearchField = 'name' | 'family' | 'mobile'

export function parseOwnerGuestSearchField(raw: string | null | undefined): OwnerGuestSearchField {
  const fieldRaw = String(raw ?? 'name').trim().toLowerCase()
  return fieldRaw === 'family' || fieldRaw === 'mobile' ? fieldRaw : 'name'
}

/** Normalize owner guest search `q` (Persian digits → Latin) before DB match. */
export function normalizeOwnerGuestSearchQuery(raw: string): string {
  return toAsciiDigits(String(raw ?? '')).trim()
}

/** Partial or full phone needle for `contains` / exact user lookup. */
export function ownerGuestSearchPhoneHint(raw: string): string {
  const q = toAsciiDigits(String(raw ?? '')).trim()
  const normalized = normalizeIranPhone(q)
  if (normalized) return normalized
  const digits = q.replace(/\D/g, '')
  return digits.length >= 3 ? digits : ''
}

/** Auto-fill desk name when mobile search returns one guest with the same normalized mobile. */
export function exactMobileGuestSearchPick(q: string, guests: GuestSearchHit[]): GuestSearchHit | null {
  if (guests.length !== 1) return null
  const normalized = normalizeIranPhone(q)
  if (!normalized) return null
  const hit = guests[0]
  if (!hit?.mobile) return null
  return normalizeIranPhone(hit.mobile) === normalized ? hit : null
}