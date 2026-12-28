import { BOOKABLE_EQUIPMENT_CATEGORIES } from '#shared/equipmentAvailability.ts'
import { clubReviewPublicWhere } from '#shared/clubReview.ts'
import { parseJsonValue, reviewSummary } from '../../utils/catalog'
import { parseFacilitiesJson } from '#shared/courtFacilities.ts'
import { resolveClubSlugAlias } from '#shared/clubSlugAliases.ts'
import { isOfficialPilotClub, PILOT_CLUB_LAT, PILOT_CLUB_LNG } from '#shared/pilotClub.ts'
import { clubCatalogPriceRange } from '#shared/clubReadiness.ts'
import { sortCourtsByOrdinal } from '#shared/courtDisplay.ts'
import { PUBLIC_CLUB_SELECT, PUBLIC_REVIEW_SELECT } from '#shared/publicClub.ts'
import {
  isListOnlyClubHiddenFromPublic,
  listOnlySportSlug,
  publicListOnlyFields,
} from '#shared/listOnlyClub.ts'

export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  const slug = resolveClubSlugAlias(getRouterParam(event, 'slug') || '')
  // Public, unauthenticated: explicit allowlist only. Never add sheba / ownerId / commission /
  // admin notes / private SMS numbers here — those stay on owner/admin endpoints.
  const club = await prisma.club.findUnique({
    where: { slug },
    select: {
      ...PUBLIC_CLUB_SELECT,
      credentialsJson: true,
      // Reuse the receipt contact on the public booking page without exposing
      // the private receiptPhone field in the response.
      receiptPhone: true,
      courts: { include: { sport: true }, orderBy: { nameFa: 'asc' } },
      media: { orderBy: { sortOrder: 'asc' } },
      reviews: {
        where: { hiddenAt: null },
        orderBy: { publishedAt: 'desc' },
        take: 6,
        select: PUBLIC_REVIEW_SELECT,
      },
      equipment: {
        where: { category: { in: [...BOOKABLE_EQUIPMENT_CATEGORIES] } },
        orderBy: { nameFa: 'asc' },
        select: { id: true, nameFa: true, nameEn: true, category: true, price: true, quantity: true },
      },
      coaches: {
        where: { isBookable: true, approvalStatus: 'APPROVED' },
        take: 4,
        orderBy: [{ featured: 'desc' }, { rating: 'desc' }],
        select: {
          id: true,
          nameFa: true,
          nameEn: true,
          photo: true,
          rating: true,
          headlineFa: true,
          headlineEn: true,
        },
      },
    },
  })
  if (!club || club.status !== 'ACTIVE') throw createError({ statusCode: 404, statusMessage: 'Club not found' })
  if (isListOnlyClubHiddenFromPublic(club)) {
    throw createError({ statusCode: 404, statusMessage: 'Club not found' })
  }

  const listOnlyMeta = publicListOnlyFields(club.credentialsJson, club.nameFa)
  const correctedPadel = listOnlyMeta.listOnly && listOnlyMeta.listSportSlug === 'padel'
    && listOnlySportSlug(club.credentialsJson) === 'tennis'

  // Pilot map pin fallback until DB rows are re-synced with lat/lng (incl. club-73e479 slug).
  const lat = club.lat ?? (isOfficialPilotClub(club) ? PILOT_CLUB_LAT : null)
  const lng = club.lng ?? (isOfficialPilotClub(club) ? PILOT_CLUB_LNG : null)

  const today = todayDateStr()

  const slots = listOnlyMeta.listOnly
    ? []
    : await prisma.slot.findMany({
        where: { court: { clubId: club.id }, date: today, displayStatus: 'FREE' },
        include: { court: true },
        orderBy: [{ startTime: 'asc' }],
        take: 8,
      })

  const summaryRows = await prisma.review.findMany({
    where: clubReviewPublicWhere(club.id),
    select: { rating: true, isVerified: true },
  })
  const summary = reviewSummary(summaryRows)
  const liveRange = clubCatalogPriceRange(club.courts)
  const { receiptPhone, credentialsJson: _credentialsJson, ...publicClub } = club
  const listSport = listOnlyMeta.listSportSlug || listOnlySportSlug(club.credentialsJson)
  return {
    ...publicClub,
    ...listOnlyMeta,
    ...(correctedPadel
      ? {
          descriptionFa: club.descriptionFa?.replace(/^تنیس · /, 'پدل · ') ?? null,
          descriptionEn: club.descriptionEn?.replace(/^tennis · /, 'padel · ') ?? null,
        }
      : {}),
    phone: receiptPhone?.trim() || club.phone,
    priceFrom: listOnlyMeta.listOnly ? null : (liveRange.priceFrom ?? club.priceFrom),
    priceTo: listOnlyMeta.listOnly ? null : (liveRange.priceTo ?? club.priceTo),
    // Schema default is 4.5 — only expose a score when reviews exist.
    rating: summary.count > 0 ? club.rating : 0,
    courts: listOnlyMeta.listOnly
      ? []
      : sortCourtsByOrdinal(club.courts).map((court) => ({
          ...court,
          facilities: parseFacilitiesJson(court.facilitiesJson),
        })),
    equipment: listOnlyMeta.listOnly ? [] : club.equipment,
    coaches: listOnlyMeta.listOnly ? [] : club.coaches,
    listSports: listSport ? [listSport] : undefined,
    amenities: parseJsonValue<string[]>(club.amenitiesJson, []),
    pricing: listOnlyMeta.listOnly
      ? []
      : parseJsonValue<Array<Record<string, unknown>>>(club.pricingJson, []),
    policies: parseJsonValue<Array<Record<string, unknown>>>(club.policiesJson, []),
    media: club.media.map((item) => ({
      id: item.id,
      url: item.url,
      captionFa: item.captionFa,
      captionEn: item.captionEn,
    })),
    reviewSummary: summary,
    testimonials: club.reviews.slice(0, 3),
    lat,
    lng,
    coordinates: lat != null && lng != null ? { lat, lng } : null,
    nextSlots: slots.map((s) => ({
      id: s.id,
      date: s.date,
      startTime: s.startTime,
      endTime: s.endTime,
      price: s.price,
      courtNameFa: s.court.nameFa,
      courtNameEn: s.court.nameEn,
    })),
  }
})
