/**
 * Owner calendar guest desk fields that support /api/owner/guests/search autocomplete.
 * Walk-in reserve and the block-slot sheet share one reactive form model but separate DOM inputs.
 */
export type OwnerDeskGuestSearchSurface = 'walkInReserve' | 'blockSlot'

export function resolveOwnerDeskGuestSearchSurface(
  activePanel: string | null | undefined,
): OwnerDeskGuestSearchSurface | null {
  if (activePanel === 'reserve') return 'walkInReserve'
  if (activePanel === 'block') return 'blockSlot'
  return null
}