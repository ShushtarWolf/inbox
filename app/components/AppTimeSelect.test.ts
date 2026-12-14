import { describe, expect, it } from 'vitest'
import { buildHourlyOptions } from '#shared/courtFacilities.ts'

/** AppTimeSelect keeps HH:mm values; UI formatting is handled by useFormatters in the component. */
describe('owner time option lists (IB-96)', () => {
  it('uses hourly steps matching default session duration', () => {
    const options = buildHourlyOptions(8, 22, 60, true)
    expect(options[0]).toBe('08:00')
    expect(options).toContain('22:00')
    expect(options).not.toContain('08:30')
  })

  it('supports 30-minute club granularity', () => {
    const options = buildHourlyOptions(8, 10, 30, true)
    expect(options).toEqual(['08:00', '08:30', '09:00', '09:30', '10:00'])
  })
})