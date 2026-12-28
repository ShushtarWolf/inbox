import { classifyUnblockCandidate } from './blockWeekly.ts'
import { isPaidPaymentStatus, isUnpaidPaymentStatus } from './bookingPayment.ts'
import { slotActiveBooking } from './slotActiveBooking.ts'
import { formatGuestDisplayName } from './guestName.ts'
import { normalizeIranPhone } from './phone.ts'

/** Multi-court / multi-hour slot basket helpers (same club; may span dates). */

/**
 * Keep slot payloads in the basket so selection survives per-day slot fetches.
 * Updates cache from `knownSlots`, then drops ids no longer selected.
 */
export function upsertBasketSlots<T extends { id: string }>(
  basket: Record<string, T>,
  selectedIds: string[],
  knownSlots: T[],
): Record<string, T> {
  const next: Record<string, T> = { ...basket }
  const known = new Map(knownSlots.map((slot) => [slot.id, slot]))
  for (const id of selectedIds) {
    const slot = known.get(id)
    if (slot) next[id] = slot
  }
  for (const id of Object.keys(next)) {
    if (!selectedIds.includes(id)) delete next[id]
  }
  return next
}

/** Prefer live `knownSlots`, else cached basket payload (other calendar days). */
export function resolveBasketSlots<T extends { id: string }>(
  selectedIds: string[],
  basket: Record<string, T>,
  knownSlots: T[],
): T[] {
  const known = new Map(knownSlots.map((slot) => [slot.id, slot]))
  const out: T[] = []
  for (const id of selectedIds) {
    const slot = known.get(id) || basket[id]
    if (slot) out.push(slot)
  }
  return out
}

export type SelectableCourtSlot = {
  id: string
  startTime: string
  displayStatus?: string | null
  courtId?: string | null
  court?: { id?: string | null } | null
}

export type BookedSlotGuest = {
  status?: string | null
  guestMobile?: string | null
  guestName?: string | null
  guestFamily?: string | null
}

export type BookedSlotPayment = BookedSlotGuest & {
  payment?: { status?: string | null; method?: string | null } | null
  paymentStatus?: string | null
  paymentMethod?: string | null
}

const BOOKED_CANCEL_STATUSES = new Set(['RESERVED', 'PENDING'])

export function slotCourtId(slot: {
  courtId?: string | null
  court?: { id?: string | null } | null
}): string {
  return slot.courtId || slot.court?.id || ''
}

export function isSlotFree(slot: { displayStatus?: string | null }): boolean {
  return !slot.displayStatus || slot.displayStatus === 'FREE'
}

export type DeskReserveSelectionIssue = 'unavailable'

/** Why a desk selection cannot start a new reserve (past FREE slots are allowed). */
export function deskReserveSelectionIssue<T extends { displayStatus?: string | null }>(
  slots: T[],
): DeskReserveSelectionIssue | null {
  if (!slots.length) return null
  if (slots.some((slot) => !isSlotFree(slot))) return 'unavailable'
  return null
}

export function toggleId(ids: string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]
}

export function uniqueOrdered<T>(items: T[]): T[] {
  const seen = new Set<T>()
  const out: T[] = []
  for (const item of items) {
    if (seen.has(item)) continue
    seen.add(item)
    out.push(item)
  }
  return out
}

/** Persian-style list: «الف و ب» / «الف، ب و پ». */
export function joinWithAnd(items: string[], andWord = 'و'): string {
  const clean = items.map((item) => item.trim()).filter(Boolean)
  if (!clean.length) return ''
  if (clean.length === 1) return clean[0]!
  if (clean.length === 2) return `${clean[0]} ${andWord} ${clean[1]}`
  return `${clean.slice(0, -1).join('، ')} ${andWord} ${clean[clean.length - 1]}`
}

export function clockTime(value: string): string {
  return String(value || '').slice(0, 5)
}

export function sortSlotsByTimeThenCourt<T extends {
  startTime: string
  date?: string | null
  courtId?: string | null
  court?: { id?: string | null } | null
}>(slots: T[], courtOrder: string[] = []): T[] {
  const indexOf = (slot: T) => {
    const id = slotCourtId(slot)
    const idx = courtOrder.indexOf(id)
    return idx < 0 ? Number.MAX_SAFE_INTEGER : idx
  }
  return [...slots].sort((a, b) => {
    const date = String(a.date || '').localeCompare(String(b.date || ''))
    if (date) return date
    const time = clockTime(a.startTime).localeCompare(clockTime(b.startTime))
    if (time) return time
    return indexOf(a) - indexOf(b)
  })
}

/** Basket slot ids whose clock time matches `startTime`. */
export function selectedSlotIdsAtHour(
  selectedSlotIds: string[],
  slots: SelectableCourtSlot[],
  startTime: string,
): string[] {
  const hour = clockTime(startTime)
  if (!hour) return []
  const byId = new Map(slots.map((slot) => [slot.id, slot]))
  return selectedSlotIds.filter((id) => {
    const slot = byId.get(id)
    return slot != null && clockTime(slot.startTime) === hour
  })
}

/** Drop every basket slot that belongs to `courtId`. */
export function removeSlotsForCourt(
  selectedSlotIds: string[],
  courtId: string,
  slots: SelectableCourtSlot[],
): string[] {
  if (!courtId) return selectedSlotIds
  const byId = new Map(slots.map((slot) => [slot.id, slot]))
  return selectedSlotIds.filter((id) => {
    const slot = byId.get(id)
    if (!slot) return true
    return slotCourtId(slot) !== courtId
  })
}

/**
 * Toggle one clock hour onto every selected court that has a FREE slot then.
 * Booked courts are skipped (the pick does not fail). Same-court multi-hour is
 * unchanged: a single selected court toggles only that court's slot.
 *
 * Cancel: if the clicked slot is already in the basket (green hour), remove
 * every basket slot at that clock time — including other courts — so the user
 * does not need to deselect court chips first.
 */
export function toggleHourOnCourts(opts: {
  selectedSlotIds: string[]
  selectedCourtIds: string[]
  startTime: string
  slots: SelectableCourtSlot[]
  /** When set and already selected, clears the whole hour from the basket. */
  clickedSlotId?: string
}): string[] {
  const hour = clockTime(opts.startTime)
  if (!hour) return opts.selectedSlotIds

  const basketAtHour = selectedSlotIdsAtHour(opts.selectedSlotIds, opts.slots, hour)
  if (opts.clickedSlotId && opts.selectedSlotIds.includes(opts.clickedSlotId)) {
    const drop = new Set(basketAtHour)
    return opts.selectedSlotIds.filter((id) => !drop.has(id))
  }

  const courtSet = new Set(opts.selectedCourtIds.filter(Boolean))
  if (!courtSet.size) {
    // No courts selected: still allow clearing orphaned basket hours.
    if (basketAtHour.length) {
      const drop = new Set(basketAtHour)
      return opts.selectedSlotIds.filter((id) => !drop.has(id))
    }
    return opts.selectedSlotIds
  }

  const candidates = opts.slots.filter((slot) => {
    if (!isSlotFree(slot)) return false
    if (!courtSet.has(slotCourtId(slot))) return false
    return clockTime(slot.startTime) === hour
  })
  if (!candidates.length) {
    if (basketAtHour.length) {
      const drop = new Set(basketAtHour)
      return opts.selectedSlotIds.filter((id) => !drop.has(id))
    }
    return opts.selectedSlotIds
  }

  const candidateIds = candidates.map((slot) => slot.id)
  const allOn = candidateIds.every((id) => opts.selectedSlotIds.includes(id))
  if (allOn) {
    // Clear the hour across the whole basket (selected + orphan courts).
    const drop = new Set(basketAtHour.length ? basketAtHour : candidateIds)
    return opts.selectedSlotIds.filter((id) => !drop.has(id))
  }
  const next = new Set(opts.selectedSlotIds)
  for (const id of candidateIds) next.add(id)
  return [...next]
}

export function courtIdsFromSlots(slots: SelectableCourtSlot[]): string[] {
  return uniqueOrdered(slots.map((slot) => slotCourtId(slot)).filter(Boolean))
}

export function timesFromSlots(slots: { startTime: string }[]): string[] {
  return uniqueOrdered(slots.map((slot) => clockTime(slot.startTime)).filter(Boolean))
}

/** Live RESERVED/PENDING booking that desk cancel may target (not FREE/BLOCKED/CLOSED). */
export function isCancellableBookedSlot(slot: {
  displayStatus?: string | null
  booking?: BookedSlotGuest | null
}): boolean {
  if (!BOOKED_CANCEL_STATUSES.has(String(slot.displayStatus || ''))) return false
  const booking = slotActiveBooking(slot)
  if (!booking || booking.status === 'CANCELLED') return false
  return true
}

/** Booked grid cell the owner may multi-select to block (single or season session on this day). */
export function isMultiSelectBookedSlot(slot: {
  displayStatus?: string | null
  booking?: BookedSlotGuest | null
}): boolean {
  const status = String(slot.displayStatus || '')
  if (status === 'FREE' || status === 'BLOCKED' || status === 'CLOSED' || status === 'CANCELLED') return false
  const booking = slotActiveBooking(slot)
  if (!booking || booking.status === 'CANCELLED') return false
  return true
}

/** Club (or empty) BLOCKED cell the owner may multi-select to unblock. */
export function isMultiSelectBlockedSlot(slot: {
  displayStatus?: string | null
  booking?: (BookedSlotGuest & { source?: string | null }) | null
}): boolean {
  return classifyUnblockCandidate({
    displayStatus: slot.displayStatus,
    bookingSource: slotActiveBooking(slot)?.source,
    bookingStatus: slotActiveBooking(slot)?.status,
  }) === 'UNBLOCKABLE'
}

/**
 * Guest identity for grouping same-day hours: prefer mobile, else name+family.
 * Empty identity does not match other empty identities.
 */
export function bookedGuestKey(booking: BookedSlotGuest | null | undefined): string {
  if (!booking || booking.status === 'CANCELLED') return ''
  const mobileRaw = String(booking.guestMobile || '').trim()
  if (mobileRaw) {
    const normalized = normalizeIranPhone(mobileRaw)
    return `m:${normalized || mobileRaw}`
  }
  const name = formatGuestDisplayName(booking.guestName, booking.guestFamily)
  if (name) return `n:${name}`
  return ''
}

export type SiblingBookedSlot = {
  id: string
  date?: string | null
  startTime: string
  displayStatus?: string | null
  courtId?: string | null
  court?: { id?: string | null } | null
  booking?: BookedSlotGuest | null
}

/** Same calendar date + same guest, live club BLOCKED hours (any court). */
export function siblingBlockedSlots<T extends SiblingBookedSlot>(
  slots: T[],
  anchor: T,
  courtOrder: string[] = [],
): T[] {
  if (!isMultiSelectBlockedSlot(anchor)) return []
  const date = anchor.date || ''
  const key = bookedGuestKey(anchor.booking)
  const matched = slots.filter((slot) => {
    if (slot.id === anchor.id) return true
    if (!isMultiSelectBlockedSlot(slot)) return false
    if ((slot.date || '') !== date) return false
    if (!key) return slot.id === anchor.id
    return bookedGuestKey(slotActiveBooking(slot)) === key
  })
  return sortSlotsByTimeThenCourt(matched, courtOrder)
}

/** Checked same-day blocked siblings selected for scoped unblock. */
export function checkedBlockedSlots<T extends { id: string; displayStatus?: string | null; booking?: BookedSlotGuest | null }>(
  siblings: T[],
  selectedIds: string[],
): T[] {
  const selected = new Set(selectedIds)
  return siblings.filter((slot) => selected.has(slot.id) && isMultiSelectBlockedSlot(slot))
}

/** Same calendar date + same guest, live RESERVED/PENDING hours (any court). */
export function siblingBookedSlots<T extends SiblingBookedSlot>(
  slots: T[],
  anchor: T,
  courtOrder: string[] = [],
): T[] {
  if (!isCancellableBookedSlot(anchor)) return []
  const date = anchor.date || ''
  const key = bookedGuestKey(anchor.booking)
  const matched = slots.filter((slot) => {
    if (slot.id === anchor.id) return true
    if (!key) return false
    if (!isCancellableBookedSlot(slot)) return false
    if ((slot.date || '') !== date) return false
    return bookedGuestKey(slotActiveBooking(slot)) === key
  })
  return sortSlotsByTimeThenCourt(matched, courtOrder)
}

/** Checkbox toggle for booked cancel rows — never adds ids outside the sibling set. */
export function toggleBookedSlotSelection(
  selectedIds: string[],
  slotId: string,
  allowedIds: string[],
): string[] {
  if (!allowedIds.includes(slotId)) return selectedIds
  return toggleId(selectedIds, slotId)
}

/** Checked siblings that are still live bookings (the cancel target list). */
export function checkedBookedSlots<T extends { id: string; displayStatus?: string | null; booking?: BookedSlotGuest | null }>(
  siblings: T[],
  selectedIds: string[],
): T[] {
  const selected = new Set(selectedIds)
  return siblings.filter((slot) => selected.has(slot.id) && isCancellableBookedSlot(slot))
}

function slotBookingPaymentStatus(booking?: BookedSlotPayment | null) {
  return booking?.payment?.status || booking?.paymentStatus || null
}

function slotBookingPaymentMethod(booking?: BookedSlotPayment | null) {
  return booking?.payment?.method || booking?.paymentMethod || null
}

type PaidAwareSlot = { id: string; displayStatus?: string | null; booking?: BookedSlotPayment | null }

/** Checked siblings the desk can mark cash-paid (online-pending or pay-at-club). */
export function checkedUnpaidBookedSlots<T extends PaidAwareSlot>(
  siblings: T[],
  selectedIds: string[],
): T[] {
  return checkedBookedSlots(siblings, selectedIds).filter((slot) =>
    isUnpaidPaymentStatus(slotBookingPaymentStatus(slotActiveBooking(slot))),
  )
}

/** Checked cash/wallet PAID siblings the desk can reverse (not IPG). */
export function checkedDeskReversiblePaidSlots<T extends PaidAwareSlot>(
  siblings: T[],
  selectedIds: string[],
): T[] {
  return checkedBookedSlots(siblings, selectedIds).filter((slot) => {
    if (!isPaidPaymentStatus(slotBookingPaymentStatus(slotActiveBooking(slot)))) return false
    return slotBookingPaymentMethod(slotActiveBooking(slot)) !== 'IPG'
  })
}
