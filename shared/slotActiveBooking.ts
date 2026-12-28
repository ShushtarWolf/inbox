/** Non-cancelled booking occupying a slot (desk, calendar, availability). */
export function activeSlotBooking<T extends { status: string }>(
  booking: T | T[] | null | undefined,
): T | null {
  if (!booking) return null
  if (Array.isArray(booking)) {
    return booking.find((b) => b.status !== 'CANCELLED') ?? null
  }
  if (booking.status === 'CANCELLED') return null
  return booking
}

/** Active booking on a slot payload (API may expose singular `booking` or Prisma `bookings`). */
export function slotActiveBooking<T extends { status: string }>(
  slot: { bookings?: T[] | null; booking?: T | null } | null | undefined,
): T | null {
  if (!slot) return null
  if (slot.bookings?.length) return activeSlotBooking(slot.bookings)
  return activeSlotBooking(slot.booking)
}

/** FREE slot with no live booking — cancelled history rows do not block re-book/block. */
export function isSlotOpenForOccupancy(
  displayStatus: string,
  slot: { bookings?: { status: string }[] | null; booking?: { status: string } | null } | null | undefined,
): boolean {
  if (!slot) return displayStatus === 'FREE'
  if (displayStatus !== 'FREE') return false
  return !slotActiveBooking(slot)
}