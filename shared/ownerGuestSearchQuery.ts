import { toAsciiDigits } from './digits.ts'
import {
  guestSearchPhoneExactHint,
  normalizeGuestSearchComparableText,
  normalizeGuestSearchPhoneQuery,
} from './guestSearchNormalize.ts'
import { normalizeIranPhone } from './phone.ts'
import type { GuestSearchHit } from './guestSearch.ts'

export type OwnerGuestSearchField = 'name' | 'family' | 'mobile'

export function parseOwnerGuestSearchField(raw: string | null | undefined): OwnerGuestSearchField {
  const fieldRaw = String(raw ?? 'name').trim().toLowerCase()
  return fieldRaw === 'family' || fieldRaw === 'mobile' ? fieldRaw : 'name'
}

/** Normalize owner guest search `q` before DB / client match. */
export function normalizeOwnerGuestSearchQuery(
  raw: string,
  field: OwnerGuestSearchField = 'name',
): string {
  if (field === 'mobile') return normalizeGuestSearchPhoneQuery(raw)
  return normalizeGuestSearchComparableText(toAsciiDigits(String(raw ?? '')))
}

/** Partial or full phone needle for `contains` / exact user lookup. */
export function ownerGuestSearchPhoneHint(raw: string): string {
  const exact = guestSearchPhoneExactHint(raw)
  if (exact) return exact
  const q = normalizeGuestSearchPhoneQuery(raw)
  const digits = q.replace(/\D/g, '')
  return digits.length >= 3 ? digits : ''
}

/** Auto-fill desk name when mobile search returns one guest with the same normalized mobile. */
export function exactMobileGuestSearchPick(q: string, guests: GuestSearchHit[]): GuestSearchHit | null {
  if (guests.length !== 1) return null
  const normalized = guestSearchPhoneExactHint(q) || normalizeIranPhone(toAsciiDigits(q))
  if (!normalized) return null
  const hit = guests[0]
  if (!hit?.mobile) return null
  return normalizeIranPhone(hit.mobile) === normalized ? hit : null
}