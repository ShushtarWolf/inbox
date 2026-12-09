/** Pick active owner club context (cookie + multi-club defaults). */

export type OwnerClubPickMembership = {
  isPrimary?: boolean
  role?: string
  club: { id: string; status?: string | null }
}

/** Lowest rank wins — OWNER beats COACH (client desk UI only; not server auth). */
const STAFF_ROLE_RANK: Record<string, number> = {
  OWNER: 0,
  MANAGER: 1,
  ANALYST: 2,
  FRONT_DESK: 3,
  COACH: 4,
}

export function staffRoleRank(role: string | null | undefined): number {
  if (!role) return 50
  return STAFF_ROLE_RANK[role] ?? 50
}

export function pickStrongestStaffMembership<T extends { role?: string }>(rows: readonly T[]): T {
  if (!rows.length) {
    throw new Error('pickStrongestStaffMembership: empty list')
  }
  if (rows.length === 1) return rows[0]!
  return rows.reduce((best, cur) =>
    staffRoleRank(cur.role) < staffRoleRank(best.role) ? cur : best,
  )
}

function clubIdOf<T extends OwnerClubPickMembership & { clubId?: string }>(m: T): string {
  return m.clubId ?? m.club.id
}

/** One row per club — prefer OWNER/MANAGER over desk COACH (client UI only). */
export function dedupeStaffMembershipsByClub<T extends OwnerClubPickMembership & { clubId?: string; role?: string }>(
  memberships: readonly T[],
): T[] {
  const byClub = new Map<string, T[]>()
  for (const m of memberships) {
    const id = clubIdOf(m)
    const list = byClub.get(id)
    if (list) list.push(m)
    else byClub.set(id, [m])
  }
  return [...byClub.values()].map((rows) => pickStrongestStaffMembership(rows))
}

export function pickDefaultOwnerClubId(
  memberships: OwnerClubPickMembership[],
  selectedClubId?: string | null,
): string | null {
  if (!memberships.length) return null
  if (selectedClubId && memberships.some((m) => m.club.id === selectedClubId)) {
    return selectedClubId
  }
  const active = memberships.filter((m) => m.club.status === 'ACTIVE')
  if (active.length) {
    return (active.find((m) => m.isPrimary) || active[0])!.club.id
  }
  return (memberships.find((m) => m.isPrimary) || memberships[0])!.club.id
}

export function ownerHasActiveClub(memberships: OwnerClubPickMembership[]): boolean {
  return memberships.some((m) => m.club.status === 'ACTIVE')
}

/**
 * Server + shared club defaulting — unchanged from main.
 * First membership row matching the selected club wins (array order matters).
 */
export function pickOwnerMembership<T extends OwnerClubPickMembership & { clubId?: string }>(
  memberships: T[],
  selectedClubId?: string | null,
): T {
  if (selectedClubId) {
    const hit = memberships.find(
      (m) => m.club.id === selectedClubId || m.clubId === selectedClubId,
    )
    if (hit) return hit
  }
  const active = memberships.filter((m) => m.club.status === 'ACTIVE')
  if (active.length) {
    return (active.find((m) => m.isPrimary) || active[0])!
  }
  return (memberships.find((m) => m.isPrimary) || memberships[0])!
}

/**
 * Owner desk nav / More sheet only — when multiple staff rows share a club, prefer OWNER.
 */
export function pickOwnerMembershipForDeskUi<T extends OwnerClubPickMembership & { clubId?: string; role?: string }>(
  memberships: T[],
  selectedClubId?: string | null,
): T {
  if (!memberships.length) {
    throw new Error('pickOwnerMembershipForDeskUi: no memberships')
  }
  if (selectedClubId) {
    const forClub = memberships.filter(
      (m) => m.club.id === selectedClubId || m.clubId === selectedClubId,
    )
    if (forClub.length) {
      return pickStrongestStaffMembership(forClub)
    }
  }
  const list = dedupeStaffMembershipsByClub(memberships)
  return pickOwnerMembership(list, selectedClubId)
}