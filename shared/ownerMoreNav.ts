import {
  canAccessOwnerNav,
  defaultPermissionsForRole,
  parsePermissions,
} from './ownerPermissions.ts'

export const OWNER_MORE_TILE_DEFS = [
  { path: '/owner/bookings', labelKey: 'owner.bookings', icon: 'receipt_long' },
  { path: '/owner/crm', labelKey: 'owner.crm', icon: 'contacts' },
  { path: '/owner/packages', labelKey: 'owner.packages', icon: 'inventory_2' },
  { path: '/owner/reserve/package', labelKey: 'owner.packageReserve', icon: 'event_available' },
  { path: '/owner/equipments', labelKey: 'owner.equipments', icon: 'campaign' },
  { path: '/owner/discounts', labelKey: 'owner.discounts', icon: 'percent' },
  { path: '/owner/competitions', labelKey: 'owner.competitions', icon: 'emoji_events' },
  { path: '/owner/support', labelKey: 'owner.support', icon: 'headset_mic' },
  { path: '/owner/workers', labelKey: 'owner.workers', icon: 'id_card' },
] as const

export type OwnerMoreNavMembership = {
  role?: string
  permissionsJson?: string | null
  club?: { slug?: string | null }
}

export type OwnerMoreTileFlags = {
  packagesEnabled: boolean
  ownerStaffEnabled: boolean
  competitionsVisible: boolean
}

/** Desk staff rows sometimes ship with empty JSON — apply role defaults except OWNER (full access). */
export function resolveStaffPermissionsForNav(
  role: string | undefined,
  permissionsJson: string | null | undefined,
): string[] {
  const parsed = parsePermissions(permissionsJson)
  if (role === 'OWNER') return parsed
  if (parsed.length) return parsed
  return role ? defaultPermissionsForRole(role) : []
}

export function filterOwnerMoreTilePaths(
  membership: OwnerMoreNavMembership | undefined,
  flags: OwnerMoreTileFlags,
): string[] {
  const role = membership?.role
  const permissions = resolveStaffPermissionsForNav(role, membership?.permissionsJson)
  const isOwner = role === 'OWNER'

  return OWNER_MORE_TILE_DEFS.filter((item) => {
    if (item.path === '/owner/workers' && (!isOwner || !flags.ownerStaffEnabled)) return false
    if ((item.path === '/owner/packages' || item.path === '/owner/reserve/package') && !flags.packagesEnabled) return false
    if (item.path === '/owner/competitions' && !flags.competitionsVisible) return false
    if (item.path === '/owner/reserve/package' && !canAccessOwnerNav('/owner/packages', permissions, isOwner)) return false
    if (item.path === '/owner/reserve/package') return true
    return canAccessOwnerNav(item.path, permissions, isOwner)
  }).map((item) => item.path)
}