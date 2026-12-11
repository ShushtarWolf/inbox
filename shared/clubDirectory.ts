import type { Prisma } from '@prisma/client'
import { publicListOnlyDirectoryVisibilityOr } from './listOnlyClub.ts'

/** Active clubs shown on catalog, search, homepage rails, sitemap, and llms.txt. */
export const PUBLIC_CLUB_DIRECTORY_WHERE: Prisma.ClubWhereInput = {
  status: 'ACTIVE',
  isUnlisted: false,
  AND: [publicListOnlyDirectoryVisibilityOr()],
}

/**
 * GET /api/auth/me staff rows — hide admin-unlisted test clubs from the owner switcher
 * while still returning every active row for listed clubs (IB-86 dual OWNER/COACH dedupe is client-side).
 */
export const OWNER_AUTH_ME_MEMBERSHIP_WHERE: Prisma.StaffMembershipWhereInput = {
  active: true,
  club: { isUnlisted: false },
}