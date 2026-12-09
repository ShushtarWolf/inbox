import { createError } from 'h3'
import { clubPublishImageMissing } from '#shared/clubPublishImages.ts'
import { parseClubImageInput } from '#shared/clubImageUrl.ts'
import {
  isListOnlyClub,
  withListOnlyPublishedFlag,
} from '#shared/listOnlyClub.ts'
import { ingestClubListingImage } from './clubListingIngestImage.ts'

export type ListingPublishClubInput = {
  id: string
  photo?: string | null
  cover?: string | null
  photoSourceUrl?: string | null
  coverSourceUrl?: string | null
}

export type ListingPublishResult = {
  dryRun: boolean
  action: 'publish' | 'unpublish'
  published: Array<{ id: string; slug: string }>
  unpublished: Array<{ id: string; slug: string }>
  rejected: Array<{
    id: string
    slug: string
    reason: string
    missing?: Array<'photo' | 'cover'>
  }>
}

async function applyStoredImageOverrides(
  clubId: string,
  overrides: ListingPublishClubInput,
  dryRun: boolean,
) {
  if (dryRun) return
  if (overrides.photo !== undefined && overrides.photo !== null) {
    const parsed = parseClubImageInput(overrides.photo)
    if (!parsed.ok || !parsed.value) {
      throw createError({ statusCode: 400, statusMessage: `Invalid photo URL for club ${clubId}` })
    }
    await ingestClubListingImage({ clubId, role: 'photo', storedUrl: parsed.value })
  }
  if (overrides.cover !== undefined && overrides.cover !== null) {
    const parsed = parseClubImageInput(overrides.cover)
    if (!parsed.ok || !parsed.value) {
      throw createError({ statusCode: 400, statusMessage: `Invalid cover URL for club ${clubId}` })
    }
    await ingestClubListingImage({ clubId, role: 'cover', storedUrl: parsed.value })
  }
  if (overrides.photoSourceUrl?.trim()) {
    await ingestClubListingImage({
      clubId,
      role: 'photo',
      sourceUrl: overrides.photoSourceUrl,
    })
  }
  if (overrides.coverSourceUrl?.trim()) {
    await ingestClubListingImage({
      clubId,
      role: 'cover',
      sourceUrl: overrides.coverSourceUrl,
    })
  }
}

export async function publishListOnlyClubs(
  clubIds: string[],
  action: 'publish' | 'unpublish',
  opts: { dryRun?: boolean; clubs?: ListingPublishClubInput[] } = {},
): Promise<ListingPublishResult> {
  if (!clubIds.length) {
    throw createError({ statusCode: 400, statusMessage: 'clubIds required' })
  }
  if (clubIds.length > 50) {
    throw createError({ statusCode: 400, statusMessage: 'At most 50 clubs per request' })
  }

  const overrideById = new Map((opts.clubs || []).map((row) => [row.id, row]))
  const dryRun = opts.dryRun === true

  const clubs = await prisma.club.findMany({
    where: { id: { in: clubIds } },
    select: {
      id: true,
      slug: true,
      nameFa: true,
      image: true,
      credentialsJson: true,
      media: { select: { url: true, sortOrder: true }, orderBy: { sortOrder: 'asc' } },
    },
  })

  const result: ListingPublishResult = {
    dryRun,
    action,
    published: [],
    unpublished: [],
    rejected: [],
  }

  const foundIds = new Set(clubs.map((c) => c.id))
  for (const id of clubIds) {
    if (!foundIds.has(id)) {
      result.rejected.push({ id, slug: '', reason: 'not_found' })
    }
  }

  for (const club of clubs) {
    if (!isListOnlyClub(club) || !club.credentialsJson) {
      result.rejected.push({ id: club.id, slug: club.slug, reason: 'not_list_only' })
      continue
    }

    const overrides = overrideById.get(club.id)
    if (overrides) {
      await applyStoredImageOverrides(club.id, overrides, dryRun)
    }

    const needsReload =
      !dryRun
      && overrides
      && (overrides.photo !== undefined
        || overrides.cover !== undefined
        || Boolean(overrides.photoSourceUrl?.trim())
        || Boolean(overrides.coverSourceUrl?.trim()))

    let refreshed = club
    if (needsReload) {
      refreshed = await prisma.club.findUniqueOrThrow({
        where: { id: club.id },
        select: {
          id: true,
          slug: true,
          image: true,
          credentialsJson: true,
          media: { select: { url: true, sortOrder: true }, orderBy: { sortOrder: 'asc' } },
        },
      })
    } else if (dryRun && overrides) {
      refreshed = {
        ...club,
        image: overrides.photo ?? club.image,
        media: overrides.cover
          ? [{ url: overrides.cover, sortOrder: 0 }, ...club.media.slice(1)]
          : club.media,
      }
    }

    if (action === 'publish') {
      const missing = clubPublishImageMissing(refreshed, refreshed.media)
      if (missing.length) {
        result.rejected.push({
          id: club.id,
          slug: club.slug,
          reason: 'missing_images',
          missing,
        })
        continue
      }
      if (!dryRun) {
        await prisma.club.update({
          where: { id: club.id },
          data: {
            credentialsJson: withListOnlyPublishedFlag(club.credentialsJson, true),
          },
        })
      }
      result.published.push({ id: club.id, slug: club.slug })
    } else {
      if (!dryRun) {
        await prisma.club.update({
          where: { id: club.id },
          data: {
            credentialsJson: withListOnlyPublishedFlag(club.credentialsJson, false),
          },
        })
      }
      result.unpublished.push({ id: club.id, slug: club.slug })
    }
  }

  return result
}