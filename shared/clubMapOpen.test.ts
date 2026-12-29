import { describe, expect, it } from 'vitest'
import { PILOT_CLUB_SLUG } from '#shared/pilotClub.ts'
import {
  buildClubGoogleMapsSearchUrl,
  buildClubMapExternalUrl,
  buildClubMapGeocodeQuery,
  buildClubOsmPinUrl,
  resolveClubMapCoordinates,
} from '#shared/clubMapOpen.ts'

const IUST_ADDRESS = 'رسالت- میدان الغدیر- خیابان الغدیر- تقاطع تکاوران- درب ۸ دانشگاه علم و صنعت'

describe('clubMapOpen', () => {
  it('resolves coordinates from nested object, lat/lng, or pilot slug', () => {
    expect(resolveClubMapCoordinates({ coordinates: { lat: 35.1, lng: 51.2 } })).toEqual({ lat: 35.1, lng: 51.2 })
    expect(resolveClubMapCoordinates({ lat: 35.7, lng: 51.5 })).toEqual({ lat: 35.7, lng: 51.5 })
    expect(resolveClubMapCoordinates({ slug: PILOT_CLUB_SLUG })).toEqual({ lat: 35.7448, lng: 51.5049 })
    expect(resolveClubMapCoordinates({ slug: 'club-73e479' })).toBeNull()
  })

  it('opens OSM at map pin when coordinates exist', () => {
    const url = buildClubMapExternalUrl(
      { coordinates: { lat: 35.7448, lng: 51.5049 } },
      IUST_ADDRESS,
    )
    expect(url).toBe(buildClubOsmPinUrl({ lat: 35.7448, lng: 51.5049 }))
    expect(url).toContain('mlat=35.7448')
    expect(url).not.toContain('openstreetmap.org/search')
  })

  it('without coordinates opens Google Maps with the same query as the embed', () => {
    const club = { slug: 'club-73e479', city: 'تهران', district: null as string | null }
    const query = buildClubMapGeocodeQuery(club, IUST_ADDRESS)
    expect(query).toContain('تهران')
    const url = buildClubMapExternalUrl(club, IUST_ADDRESS)
    expect(url).toMatch(/^https:\/\/www\.google\.com\/maps\/search/)
    expect(url).toBe(buildClubGoogleMapsSearchUrl(query))
    expect(url).not.toContain('openstreetmap.org')
    expect(decodeURIComponent(url!)).toContain('دانشگاه علم و صنعت')
  })
})