import type { Equipment, Prisma } from '@prisma/client'
import { isSellEquipmentCategory } from '#shared/equipmentAvailability.ts'
import {
  availableSellEquipment,
  minAvailableEquipmentAcrossTimes,
  type EquipmentSlotContext,
} from './equipmentAvailability'

export type EquipmentRow = Pick<Equipment, 'id' | 'price' | 'category'>

/** Equipment line for a booking: unit price fields + booked quantity. */
export type EquipmentBookingItem = EquipmentRow & {
  quantity: number
}

export type EquipmentSelectionInput = {
  id: string
  quantity: number
}

export function equipmentPriceAtBooking(item: EquipmentRow): number {
  if (item.category === 'CLUB') return 0
  return item.price
}

export function equipmentLineTotal(item: EquipmentBookingItem): number {
  return equipmentPriceAtBooking(item) * Math.max(1, item.quantity || 1)
}

export function sumEquipmentPrices(items: EquipmentBookingItem[]): number {
  return items.reduce((sum, item) => sum + equipmentLineTotal(item), 0)
}

/** RENTAL/SERVICE (and free CLUB) bill each booked session; SELL bills once per checkout. */
export function isEquipmentPricedPerSession(category?: string | null): boolean {
  return !isSellEquipmentCategory(category)
}

export function sumEquipmentPricesForSessions(
  items: EquipmentBookingItem[],
  sessionCount: number,
): number {
  const sessions = Math.max(1, Math.round(Number(sessionCount) || 0) || 1)
  return items.reduce((sum, item) => {
    const line = equipmentLineTotal(item)
    return sum + (isEquipmentPricedPerSession(item.category) ? line * sessions : line)
  }, 0)
}

/** Equipment lines stored on a specific slot booking inside a multi-slot group. */
export function equipmentItemsForBookingSlot(
  items: EquipmentBookingItem[],
  slotIndex: number,
): EquipmentBookingItem[] {
  return items.filter((item) => isEquipmentPricedPerSession(item.category) || slotIndex === 0)
}

export function equipmentNonCourtPartForSlot(
  items: EquipmentBookingItem[],
  slotIndex: number,
): number {
  return sumEquipmentPrices(equipmentItemsForBookingSlot(items, slotIndex))
}

export function calculateSessionTotal(opts: {
  courtPrice: number
  equipmentPrices?: number[]
  coachPrice?: number
}): number {
  const equipmentTotal = (opts.equipmentPrices || []).reduce((sum, price) => sum + price, 0)
  return opts.courtPrice + equipmentTotal + (opts.coachPrice || 0)
}

/** Normalize API body into unique id + quantity (>= 1) selections. */
export function parseEquipmentSelections(
  equipmentIds?: string[],
  equipmentQuantities?: Record<string, number> | null,
): EquipmentSelectionInput[] {
  const ids = [...new Set((equipmentIds || []).filter(Boolean))]
  return ids.map((id) => {
    const raw = equipmentQuantities?.[id]
    const parsed = Number(raw)
    const quantity = Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 1
    return { id, quantity: Math.max(1, quantity) }
  })
}

export async function loadEquipmentForBooking(
  clubId: string,
  selections: EquipmentSelectionInput[],
  slotContext?: EquipmentSlotContext | EquipmentSlotContext[],
): Promise<EquipmentBookingItem[]> {
  if (!selections.length) return []
  const slotContexts = slotContext
    ? (Array.isArray(slotContext) ? slotContext : [slotContext])
    : []
  const rows = await prisma.equipment.findMany({
    where: { clubId, id: { in: selections.map((s) => s.id) } },
    select: { id: true, price: true, category: true, quantity: true },
  })
  const byId = new Map(rows.map((row) => [row.id, row]))
  const items: EquipmentBookingItem[] = []
  for (const selection of selections) {
    const row = byId.get(selection.id)
    if (!row) continue
    const stock = Math.max(0, row.quantity ?? 1)
    let maxQty = stock
    const excludeBookingId = slotContexts.find((ctx) => ctx.excludeBookingId)?.excludeBookingId
    if (isSellEquipmentCategory(row.category)) {
      // SELL: permanent inventory — depletes across all bookings, not per session.
      maxQty = await availableSellEquipment({
        clubId,
        equipmentId: row.id,
        totalStock: stock,
        excludeBookingId,
      })
    }
    else if (slotContexts.length) {
      const startTimes = slotContexts.map((ctx) => ctx.startTime)
      const date = slotContexts[0]!.date
      maxQty = await minAvailableEquipmentAcrossTimes({
        clubId,
        equipmentId: row.id,
        date,
        startTimes,
        totalStock: stock,
        excludeBookingId,
        category: row.category,
      })
    }
    if (maxQty < 1) {
      throw createError({ statusCode: 400, statusMessage: 'Equipment out of stock' })
    }
    if (selection.quantity > maxQty) {
      throw createError({ statusCode: 400, statusMessage: 'Equipment quantity exceeds stock' })
    }
    items.push({
      id: row.id,
      price: row.price,
      category: row.category,
      quantity: selection.quantity,
    })
  }
  return items
}

export async function syncBookingEquipments(
  tx: Prisma.TransactionClient,
  bookingId: string,
  items: EquipmentBookingItem[],
) {
  await tx.bookingEquipment.deleteMany({ where: { bookingId } })
  if (!items.length) return
  await tx.bookingEquipment.createMany({
    data: items.map((item) => ({
      bookingId,
      equipmentId: item.id,
      quantity: Math.max(1, item.quantity || 1),
      priceAtBooking: equipmentPriceAtBooking(item),
    })),
  })
}
