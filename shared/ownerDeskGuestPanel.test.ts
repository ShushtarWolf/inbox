import { describe, expect, it } from 'vitest'
import { resolveOwnerDeskGuestSearchSurface } from './ownerDeskGuestPanel.ts'

describe('resolveOwnerDeskGuestSearchSurface', () => {
  it('maps walk-in reserve and block slot panels', () => {
    expect(resolveOwnerDeskGuestSearchSurface('reserve')).toBe('walkInReserve')
    expect(resolveOwnerDeskGuestSearchSurface('block')).toBe('blockSlot')
  })

  it('ignores panels without guest search', () => {
    expect(resolveOwnerDeskGuestSearchSurface('package')).toBeNull()
    expect(resolveOwnerDeskGuestSearchSurface('cancel')).toBeNull()
    expect(resolveOwnerDeskGuestSearchSurface(null)).toBeNull()
  })
})