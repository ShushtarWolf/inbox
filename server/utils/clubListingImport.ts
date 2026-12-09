import { createError } from 'h3'
import {
  buildClubListOnlyCredentials,
  normalizeClubListingKey,
  parseClubListOnlyCredentials,
  parseSportSlugFromFa,
  sportFaFromSlug,
} from '#shared/listOnlyClub.ts'
import { uniqueClubSlug } from './slug'

export type ClubListingImportRow = {
  name: string
  sport: string
  province: string
  city: string
  address: string
  source: string
}

export type ClubListingSkipReason = 'invalid_row' | 'invalid_sport' | 'duplicate'

export type ClubListingImportResult = {
  created: Array<{ id: string; slug: string; name: string }>
  skipped: Array<{ name: string; reason: ClubListingSkipReason }>
}

function listingKeyForExistingClub(club: {
  nameFa: string
  city: string
  credentialsJson: string | null
}): string {
  return normalizeClubListingKey(club.nameFa, club.city)
}

export async function importClubListings(
  rows: ClubListingImportRow[],
  opts: { dryRun?: boolean } = {},
): Promise<ClubListingImportResult> {
  const created: ClubListingImportResult['created'] = []
  const skipped: ClubListingImportResult['skipped'] = []

  const cities = [...new Set(rows.map((r) => r.city?.trim()).filter(Boolean))]
  const existingByCity = new Map<string, Map<string, true>>()

  for (const city of cities) {
    const clubs = await prisma.club.findMany({
      where: { city },
      select: { nameFa: true, city: true, credentialsJson: true },
    })
    const keys = new Map<string, true>()
    for (const club of clubs) {
      keys.set(listingKeyForExistingClub(club), true)
    }
    existingByCity.set(city, keys)
  }

  const pendingKeys = new Set<string>()

  for (const row of rows) {
    const name = row.name?.replace(/\u200c/g, '').replace(/\s+/g, ' ').trim() ?? ''
    const city = row.city?.replace(/\u200c/g, '').replace(/\s+/g, ' ').trim() ?? ''
    const province = row.province?.replace(/\u200c/g, '').replace(/\s+/g, ' ').trim() ?? ''
    const address = row.address?.replace(/\u200c/g, '').replace(/\s+/g, ' ').trim() ?? ''
    const source = row.source?.replace(/\u200c/g, '').replace(/\s+/g, ' ').trim() ?? ''

    if (!name || !city || !province || !address) {
      skipped.push({ name: name || row.name || '', reason: 'invalid_row' })
      continue
    }

    const sportSlug = parseSportSlugFromFa(row.sport || '')
    if (!sportSlug) {
      skipped.push({ name, reason: 'invalid_sport' })
      continue
    }

    const key = normalizeClubListingKey(name, city)
    const cityKeys = existingByCity.get(city) ?? new Map()
    if (cityKeys.has(key) || pendingKeys.has(key)) {
      skipped.push({ name, reason: 'duplicate' })
      continue
    }

    pendingKeys.add(key)
    cityKeys.set(key, true)
    existingByCity.set(city, cityKeys)

    if (opts.dryRun) {
      created.push({ id: `dry-${created.length}`, slug: `dry-run-${created.length}`, name })
      continue
    }

    const slug = await uniqueClubSlug(name)
    const credentialsJson = buildClubListOnlyCredentials({ sportSlug, province, source })
    const sportLabel = sportFaFromSlug(sportSlug)

    const club = await prisma.club.create({
      data: {
        slug,
        nameFa: name,
        nameEn: name,
        addressFa: address,
        addressEn: address,
        city,
        district: province,
        status: 'ACTIVE',
        ownerId: null,
        priceFrom: 0,
        priceTo: null,
        credentialsJson,
        descriptionFa: `${sportLabel} · ${province}`,
        descriptionEn: `${sportSlug} · ${province}`,
        openHour: 8,
        closeHour: 22,
        waitlistEnabled: false,
        allowCashAtClub: false,
      },
      select: { id: true, slug: true, nameFa: true },
    })

    created.push({ id: club.id, slug: club.slug, name: club.nameFa })
  }

  return { created, skipped }
}

export function assertClubIsListOnlyForClaim(club: {
  credentialsJson: string | null
  ownerId: string | null
}) {
  const listing = parseClubListOnlyCredentials(club.credentialsJson)
  if (!listing) {
    throw createError({ statusCode: 409, statusMessage: 'Club is not a list-only listing' })
  }
  if (club.ownerId) {
    throw createError({ statusCode: 409, statusMessage: 'Club already has an owner' })
  }
  return listing
}