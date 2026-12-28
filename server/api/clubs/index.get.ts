import { clubRankingScore, getQueryNumber, haversineKm, parseJsonArray } from '../../utils/catalog'
import { PUBLIC_CLUB_DIRECTORY_WHERE } from '#shared/clubDirectory.ts'
import { compareClubsBookableFirst } from '#shared/clubCatalogUi.ts'
import { clubCatalogPriceRange } from '#shared/clubReadiness.ts'
import {
  listOnlyClubSportPrismaWhere,
  listOnlySportSlug,
  publicListOnlyFields,
} from '#shared/listOnlyClub.ts'

export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  const query = getQuery(event)
  const sport = query.sport as string | undefined
  const city = query.city as string | undefined
  const district = query.district as string | undefined
  const amenity = query.amenity as string | undefined
  const verified = query.verified as string | undefined
  const minPrice = getQueryNumber(query.minPrice)
  const maxPrice = getQueryNumber(query.maxPrice)
  const lat = getQueryNumber(query.lat)
  const lng = getQueryNumber(query.lng)
  const radiusKm = getQueryNumber(query.radiusKm) || 15
  const sort = (query.sort as string | undefined) || 'rank'

  const where = {
    ...PUBLIC_CLUB_DIRECTORY_WHERE,
    ...(sport
      ? {
          OR: [
            { courts: { some: { sport: { slug: sport } } } },
            listOnlyClubSportPrismaWhere(sport),
          ],
        }
      : {}),
    ...(city ? { city } : {}),
    ...(district ? { district } : {}),
    ...(verified === 'true' ? { verifiedAt: { not: null } } : {}),
  }
  const clubs = await prisma.club.findMany({
    where,
    include: {
      courts: { include: { sport: true } },
      _count: { select: { reviews: true } },
    },
    orderBy: [{ featured: 'desc' }, { rating: 'desc' }, { priceFrom: 'asc' }],
  })

  const hydrated = clubs.map((club) => {
    const listOnlyMeta = publicListOnlyFields(club.credentialsJson, club.nameFa)
    const correctedPadel = listOnlyMeta.listOnly && listOnlyMeta.listSportSlug === 'padel'
      && listOnlySportSlug(club.credentialsJson) === 'tennis'
    const amenities = parseJsonArray(club.amenitiesJson)
    const reviewCount = club._count.reviews
    const distanceKm =
      typeof lat === 'number' && typeof lng === 'number' && club.lat && club.lng
        ? Number(haversineKm(lat, lng, club.lat, club.lng).toFixed(1))
        : null
    // Hide schema-default demo ratings (4.5) until real reviews exist.
    const rating = reviewCount > 0 ? club.rating : 0
    const liveRange = clubCatalogPriceRange(club.courts)
    const priceFrom = listOnlyMeta.listOnly ? null : (liveRange.priceFrom ?? club.priceFrom)
    const priceTo = listOnlyMeta.listOnly ? null : (liveRange.priceTo ?? club.priceTo)
    const listSport = listOnlyMeta.listSportSlug || listOnlySportSlug(club.credentialsJson)
    return {
      id: club.id,
      slug: club.slug,
      nameFa: club.nameFa,
      nameEn: club.nameEn,
      city: club.city,
      district: club.district,
      lat: club.lat,
      lng: club.lng,
      rating,
      reviewCount,
      verifiedReviewCount: 0,
      priceFrom,
      priceTo,
      image: club.image,
      descriptionFa: correctedPadel && club.descriptionFa?.startsWith('تنیس · ')
        ? club.descriptionFa.replace(/^تنیس/, 'پدل')
        : club.descriptionFa,
      descriptionEn: correctedPadel && club.descriptionEn?.startsWith('tennis · ')
        ? club.descriptionEn.replace(/^tennis/, 'padel')
        : club.descriptionEn,
      amenities,
      amenityPreview: amenities.slice(0, 3),
      verified: Boolean(club.verifiedAt),
      distanceKm,
      ...listOnlyMeta,
      sports: listSport
        ? [listSport]
        : [...new Set(club.courts.map((court) => court.sport.slug))],
      rankingScore: clubRankingScore({
        featured: club.featured,
        rating,
        reviewCount,
        priceFrom,
        distanceKm,
      }),
    }
  }).filter((club) => !amenity || club.amenities.includes(amenity))

  // Apply min/max against live court prices (Club.priceFrom can lag after owner edits).
  const priceFiltered = hydrated.filter((club) => {
    if (club.listOnly) return true
    if (typeof minPrice === 'number' && (club.priceFrom ?? 0) < minPrice) return false
    if (typeof maxPrice === 'number' && (club.priceFrom ?? 0) > maxPrice) return false
    return true
  })

  priceFiltered.sort((left, right) => {
    const bookableOrder = compareClubsBookableFirst(left, right)
    if (bookableOrder !== 0) return bookableOrder
    if (sort === 'price') {
      const leftPrice = left.listOnly ? Number.MAX_SAFE_INTEGER : (left.priceFrom ?? Number.MAX_SAFE_INTEGER)
      const rightPrice = right.listOnly ? Number.MAX_SAFE_INTEGER : (right.priceFrom ?? Number.MAX_SAFE_INTEGER)
      return leftPrice - rightPrice
    }
    if (sort === 'rating') return right.rating - left.rating
    if (sort === 'nearby') return (left.distanceKm ?? Number.MAX_SAFE_INTEGER) - (right.distanceKm ?? Number.MAX_SAFE_INTEGER)
    return right.rankingScore - left.rankingScore
  })

  return priceFiltered.filter((club) => {
    if (!lat || !lng || club.distanceKm == null) return true
    return club.distanceKm <= radiusKm
  })
})
