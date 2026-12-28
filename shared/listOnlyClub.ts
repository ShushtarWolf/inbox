import type { Prisma } from '@prisma/client'

/** Stored on Club.credentialsJson — no DB migration. */
export type ClubListOnlyCredentials = {
  listOnly: true
  sportSlug: 'tennis' | 'padel'
  province: string
  source: string
}

const SPORT_FA_TO_SLUG: Record<string, ClubListOnlyCredentials['sportSlug']> = {
  تنیس: 'tennis',
  پدل: 'padel',
}

export function parseSportSlugFromFa(sportFa: string): ClubListOnlyCredentials['sportSlug'] | null {
  const key = sportFa.replace(/\u200c/g, '').replace(/\s+/g, ' ').trim()
  return SPORT_FA_TO_SLUG[key] ?? null
}

export function sportFaFromSlug(slug: ClubListOnlyCredentials['sportSlug']): string {
  return slug === 'tennis' ? 'تنیس' : 'پدل'
}

export function normalizeClubListingKey(name: string, city: string): string {
  const norm = (value: string) =>
    value
      .replace(/\u200c/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase()
  return `${norm(name)}|${norm(city)}`
}

export function parseClubListOnlyCredentials(
  credentialsJson: string | null | undefined,
): ClubListOnlyCredentials | null {
  if (!credentialsJson?.trim()) return null
  try {
    const raw = JSON.parse(credentialsJson) as Record<string, unknown>
    if (raw.listOnly !== true) return null
    if (raw.sportSlug !== 'tennis' && raw.sportSlug !== 'padel') return null
    const province = typeof raw.province === 'string' ? raw.province.trim() : ''
    const source = typeof raw.source === 'string' ? raw.source.trim() : ''
    if (!province) return null
    return {
      listOnly: true,
      sportSlug: raw.sportSlug,
      province,
      source,
    }
  } catch {
    return null
  }
}

export function buildClubListOnlyCredentials(input: {
  sportSlug: ClubListOnlyCredentials['sportSlug']
  province: string
  source: string
}): string {
  const payload: ClubListOnlyCredentials = {
    listOnly: true,
    sportSlug: input.sportSlug,
    province: input.province.trim(),
    source: input.source.trim(),
  }
  return JSON.stringify(payload)
}

export function isListOnlyClub(club: { credentialsJson?: string | null }): boolean {
  return parseClubListOnlyCredentials(club.credentialsJson) != null
}

/** List-only clubs are hidden from public discovery unless `published` is explicitly true in credentialsJson. */
export function isListOnlyClubPublished(credentialsJson: string | null | undefined): boolean {
  if (!parseClubListOnlyCredentials(credentialsJson)) return false
  if (!credentialsJson?.trim()) return false
  try {
    const raw = JSON.parse(credentialsJson) as Record<string, unknown>
    return raw.published === true
  } catch {
    return false
  }
}

export function isListOnlyClubHiddenFromPublic(club: { credentialsJson?: string | null }): boolean {
  if (!isListOnlyClub(club)) return false
  return !isListOnlyClubPublished(club.credentialsJson)
}

/**
 * Prisma: include list-only rows only when published; always include non-list-only markers.
 * (Avoid `NOT: { AND: [...] }` on `credentialsJson` — Prisma/Postgres treats that as matching zero public rows.)
 */
export function publicListOnlyDirectoryVisibilityOr(): Prisma.ClubWhereInput {
  return {
    OR: [
      { credentialsJson: null },
      { NOT: { credentialsJson: { contains: '"listOnly":true' } } },
      { credentialsJson: { contains: '"published":true' } },
    ],
  }
}

export function withListOnlyPublishedFlag(credentialsJson: string, published: boolean): string {
  const raw = JSON.parse(credentialsJson) as Record<string, unknown>
  if (raw.listOnly !== true) {
    throw new Error('Club is not a list-only listing')
  }
  if (published) {
    raw.published = true
  } else {
    delete raw.published
  }
  return JSON.stringify(raw)
}

export function listOnlySportSlug(credentialsJson: string | null | undefined): string | null {
  return parseClubListOnlyCredentials(credentialsJson)?.sportSlug ?? null
}

/** Prisma filter: list-only clubs for a sport slug (credentialsJson marker). */
export function listOnlyClubSportPrismaWhere(sportSlug: string): Prisma.ClubWhereInput {
  const namedPadel: Prisma.ClubWhereInput = {
    OR: PADEL_NAME_PREFIXES.map(prefix => ({ nameFa: { startsWith: prefix } })),
  }
  const stored: Prisma.ClubWhereInput = { credentialsJson: { contains: `"sportSlug":"${sportSlug}"` } }
  return {
    AND: [
      { courts: { none: {} } },
      { credentialsJson: { contains: '"listOnly":true' } },
      sportSlug === 'padel'
        ? { OR: [stored, namedPadel] }
        : sportSlug === 'tennis'
          ? { AND: [stored, { NOT: namedPadel }] }
          : stored,
    ],
  }
}

const PADEL_NAME_PREFIXES = ['پدل ', 'Padel ', 'padel ']

/** Correct imported directory rows whose own name identifies them as padel clubs. */
export function publicListOnlyFields(
  credentialsJson: string | null | undefined,
  nameFa?: string | null,
) {
  const listing = parseClubListOnlyCredentials(credentialsJson)
  if (!listing) {
    return {
      listOnly: false as const,
      listProvince: null as string | null,
      listSportSlug: null as string | null,
      listSource: null as string | null,
    }
  }
  const namedPadel = Boolean(nameFa && PADEL_NAME_PREFIXES.some(prefix => nameFa.trim().startsWith(prefix)))
  return {
    listOnly: true as const,
    listProvince: listing.province,
    listSportSlug: (namedPadel ? 'padel' : listing.sportSlug) as string | null,
    listSource: listing.source || null,
  }
}