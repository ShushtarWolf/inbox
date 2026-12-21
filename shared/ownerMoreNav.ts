import {
  canAccessOwnerNav,
  defaultPermissionsForRole,
  parsePermissions,
} from './ownerPermissions.ts'

/** Primary owner bottom-nav tabs (before «بیشتر»). */
export const OWNER_PRIMARY_NAV_DEFS = [
  { path: '/owner/calendar', labelKey: 'owner.calendarShort', icon: 'calendar_month' },
  { path: '/owner/finance', labelKey: 'owner.finance', icon: 'attach_money' },
  { path: '/owner/settings', labelKey: 'owner.settings', icon: 'person' },
] as const

/** «بیشتر» sheet grid — same items on desktop sidebar after primary tabs. */
export const OWNER_MORE_TILE_DEFS = [
  { path: '/owner/bookings', labelKey: 'owner.bookingsNav', icon: 'confirmation_number' },
  { path: '/owner/chats', labelKey: 'owner.chats', icon: 'chat' },
  { path: '/owner/crm', labelKey: 'owner.crm', icon: 'contacts' },
  { path: '/owner/packages', labelKey: 'owner.packages', icon: 'inventory_2' },
  { path: '/owner/reserve/package', labelKey: 'owner.packageReserve', icon: 'event_available' },
  { path: '/owner/equipments', labelKey: 'owner.equipments', icon: 'campaign' },
  { path: '/owner/discounts', labelKey: 'owner.discounts', icon: 'percent' },
  { path: '/owner/competitions', labelKey: 'owner.competitions', icon: 'emoji_events' },
  { path: '/owner/reviews', labelKey: 'reviews.owner.title', icon: 'rate_review' },
  { path: '/owner/support', labelKey: 'owner.support', icon: 'headset_mic' },
  { path: '/owner/workers', labelKey: 'owner.workers', icon: 'id_card' },
  { path: '/owner/coaches', labelKey: 'owner.coachesNav', icon: 'sports' },
] as const

export type OwnerNavDef = {
  path: string
  labelKey: string
  icon: string
}

const OWNER_NAV_DEF_BY_PATH: Record<string, OwnerNavDef> = Object.fromEntries(
  [...OWNER_PRIMARY_NAV_DEFS, ...OWNER_MORE_TILE_DEFS].map((item) => [item.path, item]),
)

export type OwnerMoreNavMembership = {
  role?: string
  permissionsJson?: string | null
  club?: { slug?: string | null }
}

export type OwnerNavFlags = {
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

function membershipContext(membership: OwnerMoreNavMembership | undefined) {
  const role = membership?.role
  const permissions = resolveStaffPermissionsForNav(role, membership?.permissionsJson)
  const isOwner = role === 'OWNER'
  return { role, permissions, isOwner }
}

function isOwnerMoreTilePathVisible(
  path: string,
  membership: OwnerMoreNavMembership | undefined,
  flags: OwnerNavFlags,
): boolean {
  const { permissions, isOwner } = membershipContext(membership)
  if (path === '/owner/workers' && (!isOwner || !flags.ownerStaffEnabled)) return false
  if ((path === '/owner/packages' || path === '/owner/reserve/package') && !flags.packagesEnabled) return false
  if (path === '/owner/competitions' && !flags.competitionsVisible) return false
  if (path === '/owner/reserve/package' && !canAccessOwnerNav('/owner/packages', permissions, isOwner)) return false
  if (path === '/owner/reserve/package') return true
  return canAccessOwnerNav(path, permissions, isOwner)
}

export function filterOwnerPrimaryNavPaths(
  membership: OwnerMoreNavMembership | undefined,
  _flags: OwnerNavFlags = {
    packagesEnabled: true,
    ownerStaffEnabled: true,
    competitionsVisible: true,
  },
): string[] {
  if (!membership) return []
  const { permissions, isOwner } = membershipContext(membership)
  return OWNER_PRIMARY_NAV_DEFS.filter((item) =>
    canAccessOwnerNav(item.path, permissions, isOwner),
  ).map((item) => item.path)
}

export function filterOwnerMoreTilePaths(
  membership: OwnerMoreNavMembership | undefined,
  flags: OwnerNavFlags,
): string[] {
  if (!membership) return []
  return OWNER_MORE_TILE_DEFS.filter((item) =>
    isOwnerMoreTilePathVisible(item.path, membership, flags),
  ).map((item) => item.path)
}

/** Desktop sidebar: primary tabs then more-sheet items, same order and visibility as mobile. */
export function filterOwnerDesktopNavPaths(
  membership: OwnerMoreNavMembership | undefined,
  flags: OwnerNavFlags,
): string[] {
  return [
    ...filterOwnerPrimaryNavPaths(membership, flags),
    ...filterOwnerMoreTilePaths(membership, flags),
  ]
}

export function ownerNavDefsForPaths(paths: string[]): OwnerNavDef[] {
  return paths.map((path) => {
    const def = OWNER_NAV_DEF_BY_PATH[path]
    if (!def) throw new Error(`Unknown owner nav path: ${path}`)
    return def
  })
}

/** Mobile «بیشتر» + bottom tabs paths in display order (excludes the «بیشتر» pseudo-tab). */
export function ownerMobileNavPaths(
  membership: OwnerMoreNavMembership | undefined,
  flags: OwnerNavFlags,
): string[] {
  return [
    ...filterOwnerPrimaryNavPaths(membership, flags),
    ...filterOwnerMoreTilePaths(membership, flags),
  ]
}