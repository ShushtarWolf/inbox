import { slotActiveBooking } from './slotActiveBooking.ts'

/** Normalize slot times to HH:MM for comparison. Accepts HH:MM strings or bare hour numbers. */
export function normalizeSlotTime(time: string | number): string {
  if (typeof time === 'number' && Number.isFinite(time)) {
    return `${Math.floor(time).toString().padStart(2, '0')}:00`
  }
  const trimmed = String(time ?? '').trim()
  const match = trimmed.match(/^(\d{1,2}):(\d{2})/)
  if (match) {
    return `${Number(match[1]).toString().padStart(2, '0')}:${match[2]}`
  }
  const hourOnly = trimmed.match(/^(\d{1,2})$/)
  if (hourOnly) {
    return `${Number(hourOnly[1]).toString().padStart(2, '0')}:00`
  }
  return trimmed
}

export type EquipmentBookingRow = {
  equipmentId: string
  quantity?: number | null
}

export type SlotEquipmentSnapshot = {
  date?: string
  startTime: string
  booking?: {
    id?: string
    status?: string | null
    bookingEquipments?: EquipmentBookingRow[]
  } | null
}

/** Sum equipment already booked on active slots at the same date + start time. */
export function sumBookedEquipmentFromSlots(
  slots: SlotEquipmentSnapshot[],
  equipmentId: string,
  date: string,
  startTime: string,
  excludeBookingId?: string,
): number {
  const normTime = normalizeSlotTime(startTime)
  let sum = 0
  for (const slot of slots) {
    const slotDate = slot.date || date
    if (slotDate !== date) continue
    if (normalizeSlotTime(slot.startTime) !== normTime) continue
    const booking = slotActiveBooking(slot)
    if (!booking || booking.status === 'CANCELLED') continue
    if (excludeBookingId && booking.id === excludeBookingId) continue
    for (const row of booking.bookingEquipments || []) {
      if (row.equipmentId === equipmentId) {
        sum += Math.max(1, row.quantity || 1)
      }
    }
  }
  return sum
}

export function availableEquipmentQty(totalStock: number, booked: number): number {
  const stock = Math.max(0, totalStock)
  return Math.max(0, stock - Math.max(0, booked))
}

/** True when quantity is permanent inventory (sale), not concurrent rental capacity. */
export function isSellEquipmentCategory(category?: string | null): boolean {
  return category === 'SELL'
}

/** Paid add-ons athletes and desk can attach to a booking (excludes free CLUB amenities). */
export const BOOKABLE_EQUIPMENT_CATEGORIES = ['RENTAL', 'SELL', 'SERVICE'] as const

export function isBookableEquipmentCategory(category?: string | null): boolean {
  return category === 'RENTAL' || category === 'SELL' || category === 'SERVICE'
}

/** Owner calendar walk-in / reserve sheet — CLUB amenities plus paid add-ons. */
export function isOwnerDeskEquipmentPickerCategory(category?: string | null): boolean {
  return category === 'CLUB' || isBookableEquipmentCategory(category)
}

/**
 * Sum units already sold (non-cancelled) across any date/time.
 * Used for SELL stock — items do not return after a session.
 */
export function sumSoldEquipmentFromSlots(
  slots: SlotEquipmentSnapshot[],
  equipmentId: string,
  excludeBookingId?: string,
): number {
  let sum = 0
  const seenBookings = new Set<string>()
  for (const slot of slots) {
    const booking = slotActiveBooking(slot)
    if (!booking || booking.status === 'CANCELLED') continue
    if (excludeBookingId && booking.id === excludeBookingId) continue
    if (booking.id) {
      if (seenBookings.has(booking.id)) continue
      seenBookings.add(booking.id)
    }
    for (const row of booking.bookingEquipments || []) {
      if (row.equipmentId === equipmentId) {
        sum += Math.max(1, row.quantity || 1)
      }
    }
  }
  return sum
}

/** Remaining sellable units from catalog stock minus lifetime sold. */
export function availableSellEquipmentQty(totalStock: number, sold: number): number {
  return availableEquipmentQty(totalStock, sold)
}

/** Minimum available across one or more time slices (strictest for multi-slot picks). */
export function minAvailableEquipmentAcrossTimes(
  slots: SlotEquipmentSnapshot[],
  equipmentId: string,
  date: string,
  startTimes: string[],
  totalStock: number,
  excludeBookingId?: string,
): number {
  const stock = Math.max(0, totalStock)
  if (stock < 1 || !startTimes.length) return stock
  let min = stock
  const seen = new Set<string>()
  for (const time of startTimes) {
    const norm = normalizeSlotTime(time)
    if (seen.has(norm)) continue
    seen.add(norm)
    const booked = sumBookedEquipmentFromSlots(slots, equipmentId, date, time, excludeBookingId)
    min = Math.min(min, availableEquipmentQty(stock, booked))
  }
  return min
}
