/** Public club rows from GET /api/clubs (list-only vs bookable on Inbox). */

export type ClubCatalogListItem = {
  id: string
  listOnly?: boolean
  sports?: string[]
}

export function isBookableClubListing(club: { listOnly?: boolean }): boolean {
  return !club.listOnly
}

/** Bookable directory entries sort before imported list-only listings. */
export function compareClubsBookableFirst(
  left: { listOnly?: boolean },
  right: { listOnly?: boolean },
): number {
  const leftRank = left.listOnly ? 1 : 0
  const rightRank = right.listOnly ? 1 : 0
  return leftRank - rightRank
}

export function bookableClubsFirst<T extends { listOnly?: boolean }>(clubs: readonly T[]): T[] {
  return [...clubs].sort(compareClubsBookableFirst)
}

/** Home / athlete quick-reserve rails: never surface list-only clubs. */
export function pickBookableHomeRailClubs<T extends ClubCatalogListItem>(
  clubs: readonly T[] | null | undefined,
  options: {
    sportSlug?: string
    excludeIds?: Iterable<string>
    limit?: number
  } = {},
): T[] {
  const limit = options.limit ?? 4
  const exclude = new Set(options.excludeIds ?? [])
  const sportSlug = options.sportSlug
  const list = clubs ?? []
  const picked: T[] = []
  for (const club of list) {
    if (!isBookableClubListing(club)) continue
    if (exclude.has(club.id)) continue
    if (sportSlug && !club.sports?.includes(sportSlug)) continue
    picked.push(club)
    if (picked.length >= limit) break
  }
  return picked
}