import { toPersianDigits } from './jalali.ts'

export type BookingEquipmentDisplayRow = {
  quantity?: number | null
  equipment?: { nameFa: string; nameEn?: string } | null
}

/** One equipment line for owner desk / calendar (FA digits). Omits "×1". */
export function formatBookingEquipmentLine(name: string, quantity?: number | null): string {
  const trimmed = name.trim()
  if (!trimmed) return ''
  const qty = Math.max(1, Math.round(Number(quantity) || 0) || 1)
  const displayName = toPersianDigits(trimmed)
  if (qty > 1) return `${displayName} ×${toPersianDigits(String(qty))}`
  return displayName
}

export function summarizeBookingEquipmentLines(
  rows: BookingEquipmentDisplayRow[],
  nameForRow: (row: BookingEquipmentDisplayRow) => string,
): string[] {
  return rows
    .map((row) => formatBookingEquipmentLine(nameForRow(row), row.quantity))
    .filter(Boolean)
}

export function summarizeBookingEquipmentText(
  rows: BookingEquipmentDisplayRow[],
  nameForRow: (row: BookingEquipmentDisplayRow) => string,
  separator = ', ',
): string | null {
  const lines = summarizeBookingEquipmentLines(rows, nameForRow)
  return lines.length ? lines.join(separator) : null
}