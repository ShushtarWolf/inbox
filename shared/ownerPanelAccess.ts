import { hasRole, type RolesUser } from './roles.ts'
import { roleDashboardPath } from './returnTo.ts'

/** When the user holds CLUB_ADMIN but has no listed owner-club memberships (auth/me). */
export function fallbackPathWithoutListedOwnerClub(user: RolesUser): string {
  if (hasRole(user, 'COACH')) return roleDashboardPath('COACH')
  if (hasRole(user, 'ATHLETE')) return roleDashboardPath('ATHLETE')
  return '/clubs'
}