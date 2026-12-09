import { parseClubImageInput } from './clubImageUrl.ts'

export type ClubImageRole = 'photo' | 'cover'

const PLACEHOLDER_PREFIX = '/placeholders/'

/** Logo / card image (`Club.image`). */
export function isValidClubPhotoUrl(url: string | null | undefined): boolean {
  if (!url?.trim()) return false
  if (url.includes(PLACEHOLDER_PREFIX)) return false
  const parsed = parseClubImageInput(url)
  return parsed.ok && Boolean(parsed.value)
}

/** Hero gallery cover — first `ClubMedia` by sort order. */
export function isValidClubCoverUrl(url: string | null | undefined): boolean {
  return isValidClubPhotoUrl(url)
}

export type ClubPublishImageMissing = 'photo' | 'cover'

export function clubPublishImageMissing(
  club: { image: string | null },
  media: Array<{ url: string; sortOrder?: number }>,
): ClubPublishImageMissing[] {
  const missing: ClubPublishImageMissing[] = []
  if (!isValidClubPhotoUrl(club.image)) missing.push('photo')
  const cover = [...media].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))[0]?.url
  if (!isValidClubCoverUrl(cover)) missing.push('cover')
  return missing
}