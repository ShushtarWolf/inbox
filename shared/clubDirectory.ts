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

/** Owner APIs + post-login routing — same listed-club rule as auth/me, with desk staff roles only. */
export const OWNER_PANEL_STAFF_MEMBERSHIP_WHERE: Prisma.StaffMembershipWhereInput = {
  ...OWNER_AUTH_ME_MEMBERSHIP_WHERE,
  role: { in: ['OWNER', 'MANAGER', 'ANALYST', 'FRONT_DESK', 'COACH'] },
}