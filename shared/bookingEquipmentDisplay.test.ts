import { describe, expect, it } from 'vitest'
import {
  formatBookingEquipmentLine,
  summarizeBookingEquipmentLines,
  summarizeBookingEquipmentText,
} from './bookingEquipmentDisplay.ts'

describe('bookingEquipmentDisplay', () => {
  it('shows quantity multiplier when qty > 1', () => {
    expect(formatBookingEquipmentLine('راکت', 2)).toBe('راکت ×۲')
    expect(formatBookingEquipmentLine('راکت', 1)).toBe('راکت')
  })

  it('summarizes rows with names', () => {
    const rows = [
      { quantity: 2, equipment: { nameFa: 'راکت پدل' } },
      { quantity: 1, equipment: { nameFa: 'توپ' } },
    ]
    expect(
      summarizeBookingEquipmentLines(rows, (row) => row.equipment?.nameFa || ''),
    ).toEqual(['راکت پدل ×۲', 'توپ'])
    expect(
      summarizeBookingEquipmentText(rows, (row) => row.equipment?.nameFa || ''),
    ).toBe('راکت پدل ×۲, توپ')
  })
})