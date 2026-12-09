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

export function listOnlySportSlug(credentialsJson: string | null | undefined): string | null {
  return parseClubListOnlyCredentials(credentialsJson)?.sportSlug ?? null
}

/** Prisma filter: list-only clubs for a sport slug (credentialsJson marker). */
export function listOnlyClubSportPrismaWhere(sportSlug: string): Prisma.ClubWhereInput {
  return {
    AND: [
      { courts: { none: {} } },
      { credentialsJson: { contains: '"listOnly":true' } },
      { credentialsJson: { contains: `"sportSlug":"${sportSlug}"` } },
    ],
  }
}

export function publicListOnlyFields(credentialsJson: string | null | undefined) {
  const listing = parseClubListOnlyCredentials(credentialsJson)
  if (!listing) {
    return {
      listOnly: false as const,
      listProvince: null as string | null,
      listSportSlug: null as string | null,
      listSource: null as string | null,
    }
  }
  return {
    listOnly: true as const,
    listProvince: listing.province,
    listSportSlug: listing.sportSlug,
    listSource: listing.source || null,
  }
}