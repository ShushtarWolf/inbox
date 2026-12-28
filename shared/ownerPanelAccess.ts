import { pickDefaultOwnerClubId, type OwnerClubPickMembership } from './ownerClubSelection.ts'
import { hasRole, type RolesUser } from './roles.ts'
import { roleDashboardPath } from './returnTo.ts'

/** When the user holds CLUB_ADMIN but has no listed owner-club memberships (auth/me). */
export function fallbackPathWithoutListedOwnerClub(user: RolesUser): string {
  if (hasRole(user, 'COACH')) return roleDashboardPath('COACH')
  if (hasRole(user, 'ATHLETE')) return roleDashboardPath('ATHLETE')
  return '/clubs'
}

/**
 * auth/me memberships are listed clubs only — rewrite a stale owner_club_id (hidden club) to a visible club.
 */
export function syncListedOwnerClubCookieValue(
  memberships: OwnerClubPickMembership[] | null | undefined,
  selectedClubId?: string | null,
): string | null {
  if (!memberships?.length) return null
  return pickDefaultOwnerClubId(memberships, selectedClubId)
}