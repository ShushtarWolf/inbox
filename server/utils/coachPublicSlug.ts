import { slugify } from './slug'

export type CoachSlugSource = { id: string; nameEn: string }

/** Name-derived coach URL segment, or null when the slug would be empty / default `club`. */
export function coachSlugFromNameEn(nameEn: string): string | null {
  const slug = slugify(nameEn)
  if (!slug || slug === 'club') return null
  return slug
}

/**
 * Assign a stable public URL segment per coach. Unique Latin slugs are kept; collisions and
 * non-Latin names fall back to the coach id so two coaches never share a public path.
 */
export function assignPublicCoachSlugs<T extends CoachSlugSource>(coaches: T[]): Map<string, string> {
  const byNameSlug = new Map<string, string[]>()
  for (const coach of coaches) {
    const nameSlug = coachSlugFromNameEn(coach.nameEn)
    if (!nameSlug) continue
    const list = byNameSlug.get(nameSlug) || []
    list.push(coach.id)
    byNameSlug.set(nameSlug, list)
  }

  const out = new Map<string, string>()
  for (const coach of coaches) {
    const nameSlug = coachSlugFromNameEn(coach.nameEn)
    if (nameSlug && (byNameSlug.get(nameSlug)?.length === 1)) {
      out.set(coach.id, nameSlug)
    }
    else {
      out.set(coach.id, coach.id)
    }
  }
  return out
}

export function coachPublicPathSegment(coach: CoachSlugSource, slugMap: Map<string, string>): string {
  return slugMap.get(coach.id) || coach.id
}

/** Resolve a route/API segment to a coach id among the given catalog rows (no DB). */
export function resolveCoachIdFromPublicSegment(
  segment: string,
  coaches: CoachSlugSource[],
): string | null {
  const normalized = segment.trim()
  if (!normalized) return null
  if (coaches.some((c) => c.id === normalized)) return normalized
  const slugMap = assignPublicCoachSlugs(coaches)
  const match = coaches.find((c) => slugMap.get(c.id) === normalized)
  return match?.id ?? null
}