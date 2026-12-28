import { describe, expect, it } from 'vitest'
import { PILOT_CLUB_SLUG } from '#shared/pilotClub.ts'
import {
  buildClubOsmExternalUrl,
  buildClubOsmPinUrl,
  resolveClubMapCoordinates,
} from '#shared/clubMapOpen.ts'

describe('clubMapOpen', () => {
  it('resolves coordinates from nested object, lat/lng, or pilot slug', () => {
    expect(resolveClubMapCoordinates({ coordinates: { lat: 35.1, lng: 51.2 } })).toEqual({ lat: 35.1, lng: 51.2 })
    expect(resolveClubMapCoordinates({ lat: 35.7, lng: 51.5 })).toEqual({ lat: 35.7, lng: 51.5 })
    expect(resolveClubMapCoordinates({ slug: PILOT_CLUB_SLUG })).toEqual({ lat: 35.7448, lng: 51.5049 })
  })

  it('opens OSM at map pin when coordinates exist', () => {
    const url = buildClubOsmExternalUrl(
      { coordinates: { lat: 35.7448, lng: 51.5049 } },
      'طولانی‌ترین آدرس ممکن',
    )
    expect(url).toBe(buildClubOsmPinUrl({ lat: 35.7448, lng: 51.5049 }))
    expect(url).toContain('mlat=35.7448')
    expect(url).not.toContain('/search?query=')
  })
})