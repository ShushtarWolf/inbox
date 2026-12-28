import type { GuestSearchHit, GuestSearchSource } from './guestSearch.ts'
import { normalizeIranPhone } from './phone.ts'

const sourceRank: Record<GuestSearchSource, number> = {
  user: 3,
  contact: 2,
  booking: 1,
}

export function guestSearchDisplayNameKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ')
}

/** Same displayed guest: equal names and not two conflicting phones. */
export function guestSearchHitsRepresentSameGuest(a: GuestSearchHit, b: GuestSearchHit): boolean {
  const nameA = guestSearchDisplayNameKey(a.name)
  const nameB = guestSearchDisplayNameKey(b.name)
  if (!nameA || nameA !== nameB) return false
  const phoneA = normalizeIranPhone(a.mobile)
  const phoneB = normalizeIranPhone(b.mobile)
  if (phoneA && phoneB && phoneA !== phoneB) return false
  return true
}

export function preferGuestSearchHit(a: GuestSearchHit, b: GuestSearchHit): GuestSearchHit {
  const phoneA = normalizeIranPhone(a.mobile)
  const phoneB = normalizeIranPhone(b.mobile)
  const rankA = sourceRank[a.source]
  const rankB = sourceRank[b.source]

  let primary = a
  let secondary = b
  if (phoneB && !phoneA) {
    primary = b
    secondary = a
  } else if (phoneA && !phoneB) {
    primary = a
    secondary = b
  } else if (rankB > rankA) {
    primary = b
    secondary = a
  }

  return {
    ...primary,
    name: primary.name.trim() || secondary.name.trim(),
    guestName: primary.guestName.trim() || secondary.guestName.trim(),
    guestFamily: primary.guestFamily.trim() || secondary.guestFamily.trim(),
    mobile: normalizeIranPhone(primary.mobile) || normalizeIranPhone(secondary.mobile) || primary.mobile.trim() || secondary.mobile.trim(),
  }
}

/** Collapse name-only duplicates (e.g. booking with empty phone + contact with phone). */
export function dedupeGuestSearchHits(hits: GuestSearchHit[]): GuestSearchHit[] {
  const out: GuestSearchHit[] = []
  for (const hit of hits) {
    const idx = out.findIndex((existing) => guestSearchHitsRepresentSameGuest(existing, hit))
    if (idx < 0) {
      out.push(hit)
      continue
    }
    out[idx] = preferGuestSearchHit(out[idx]!, hit)
  }
  return out
}