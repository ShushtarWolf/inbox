import { createError } from 'h3'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildClubListOnlyCredentials } from '#shared/listOnlyClub.ts'

const findUnique = vi.fn()

const activeClub = {
  id: 'c1',
  slug: 'hidden-listing',
  nameFa: 'باشگاه',
  nameEn: 'Club',
  addressFa: 'تهران',
  addressEn: 'Tehran',
  city: 'Tehran',
  district: null,
  lat: null,
  lng: null,
  rating: 4.5,
  priceFrom: 0,
  priceTo: null,
  image: null,
  featured: false,
  isUnlisted: false,
  status: 'ACTIVE',
  openHour: 8,
  closeHour: 22,
  defaultSessionDurationMinutes: 60,
  sessionDurationsJson: null,
  descriptionFa: null,
  descriptionEn: null,
  phone: null,
  whatsapp: null,
  instagram: null,
  telegram: null,
  website: null,
  eitaa: null,
  rubika: null,
  bale: null,
  amenitiesJson: null,
  policiesJson: null,
  pricingJson: null,
  verifiedAt: null,
  cancellationWindowHours: 12,
  insideWindowRefundBps: 10000,
  rescheduleWindowHours: 24,
  bookingHorizonDays: 14,
  waitlistEnabled: false,
  allowCashAtClub: false,
  credentialsJson: buildClubListOnlyCredentials({
    sportSlug: 'padel',
    province: 'تهران',
    source: 'import',
  }),
  receiptPhone: null,
  courts: [],
  media: [],
  reviews: [],
  equipment: [],
  coaches: [],
}

beforeAll(() => {
  vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
  vi.stubGlobal('defineCachedEventHandler', (fn: unknown) => fn)
  vi.stubGlobal('createError', createError)
  vi.stubGlobal('setHeader', () => {})
  vi.stubGlobal('getRouterParam', () => 'hidden-listing')
  vi.stubGlobal('todayDateStr', () => '2026-12-09')
  vi.stubGlobal('prisma', { club: { findUnique }, slot: { findMany: vi.fn(async () => []) } })
})

vi.mock('#shared/clubSlugAliases.ts', () => ({ resolveClubSlugAlias: (s: string) => s }))
vi.mock('#shared/pilotClub.ts', () => ({
  PILOT_CLUB_LAT: 0,
  PILOT_CLUB_LNG: 0,
  PILOT_CLUB_SLUG: 'pilot',
  isOfficialPilotClub: () => false,
}))
vi.mock('../../utils/catalog', () => ({
  parseJsonValue: () => [],
  reviewSummary: () => ({ count: 0, average: null }),
}))
vi.mock('#shared/clubReadiness.ts', () => ({ clubCatalogPriceRange: () => ({ priceFrom: null, priceTo: null }) }))
vi.mock('#shared/courtDisplay.ts', () => ({ sortCourtsByOrdinal: (c: unknown[]) => c }))
vi.mock('#shared/courtFacilities.ts', () => ({ parseFacilitiesJson: () => [] }))

describe('hidden list-only clubs', () => {
  beforeEach(() => {
    findUnique.mockResolvedValue(activeClub)
  })

  it('GET /api/clubs/[slug] returns 404', async () => {
    const handler = (await import('./[slug].get')).default as (e: unknown) => Promise<unknown>
    await expect(handler({})).rejects.toMatchObject({ statusCode: 404 })
  })
})