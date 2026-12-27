import { isOfficialPilotClub, PILOT_CLUB_SLUG } from '#shared/pilotClub.ts'
import type { ClubMapping } from './types'
import iustTennis from '../../../mappings/iust-tennis.json'

const REGISTRY: Record<string, ClubMapping> = {
  [PILOT_CLUB_SLUG]: iustTennis as ClubMapping,
}

const PILOT_MAPPING_SLUGS = new Set([PILOT_CLUB_SLUG, 'club-73e479'])

/** Live pilot may be provisioned as club-73e479 while mapping key stays iust-tennis. */
export function externalCalendarMappingSlug(
  slug: string,
  club?: { slug?: string | null; nameFa?: string | null } | null,
): string {
  if (REGISTRY[slug]) return slug
  if (PILOT_MAPPING_SLUGS.has(slug)) return PILOT_CLUB_SLUG
  if (club && isOfficialPilotClub(club) && REGISTRY[PILOT_CLUB_SLUG]) return PILOT_CLUB_SLUG
  return slug
}

export function getClubMapping(slug: string, club?: { slug?: string | null; nameFa?: string | null } | null): ClubMapping | null {
  const key = externalCalendarMappingSlug(slug, club)
  return REGISTRY[key] ?? null
}

export function hasExternalMapping(slug: string, club?: { slug?: string | null; nameFa?: string | null } | null): boolean {
  return Boolean(getClubMapping(slug, club))
}
