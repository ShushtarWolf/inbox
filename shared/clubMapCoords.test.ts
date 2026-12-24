import { describe, expect, it } from 'vitest'
import {
  clubsForHomeMap,
  projectHomeMapPin,
  resolvePublicClubCoordinates,
} from './clubMapCoords.ts'
import { PILOT_CLUB_LAT, PILOT_CLUB_LNG } from './pilotClub.ts'

describe('clubMapCoords', () => {
  it('prefers stored coordinates over the public pin catalog', () => {
    expect(resolvePublicClubCoordinates({
      nameFa: 'دانشگاه علم و صنعت',
      city: 'تهران',
      lat: 35.7,
      lng: 51.4,
    })).toEqual({ lat: 35.7, lng: 51.4 })
  })

  it('fills the IUST pin when the live directory slug has no coordinates', () => {
    expect(resolvePublicClubCoordinates({
      slug: 'club-73e479',
      nameFa: 'دانشگاه علم و صنعت',
      city: 'تهران',
      lat: null,
      lng: null,
    })).toEqual({ lat: PILOT_CLUB_LAT, lng: PILOT_CLUB_LNG })
  })

  it('looks up list-only clubs by name and city', () => {
    const point = resolvePublicClubCoordinates({
      nameFa: 'باشگاه تنیس پیام',
      city: 'تهران',
      lat: null,
      lng: null,
    })
    expect(point?.lat).toBeCloseTo(35.7416, 3)
    expect(point?.lng).toBeCloseTo(51.4532, 3)
  })

  it('filters home map pins by city and sport', () => {
    const clubs = [
      { id: '1', slug: 'a', nameFa: 'دانشگاه علم و صنعت', city: 'تهران', sports: ['tennis'], lat: null, lng: null },
      { id: '2', slug: 'b', nameFa: 'پدل هتل میراژ', city: 'کیش', sports: ['padel'], listOnly: true, lat: null, lng: null },
      { id: '3', slug: 'c', nameFa: 'باشگاه بی‌مکان', city: 'تهران', sports: ['tennis'], lat: null, lng: null },
    ]
    expect(clubsForHomeMap(clubs, { city: 'تهران', sport: 'tennis' }).map((club) => club.id)).toEqual(['1'])
    expect(clubsForHomeMap(clubs, { sport: 'padel' }).map((club) => club.id)).toEqual(['2'])
  })

  it('projects IUST onto the desktop Iran snapshot near the mockup pin', () => {
    const pin = projectHomeMapPin(PILOT_CLUB_LAT, PILOT_CLUB_LNG, 'iran-d')
    expect(pin.visible).toBe(true)
    expect(pin.xPct).toBeCloseTo((529.8 / 1132) * 100, 0)
    expect(pin.yPct).toBeCloseTo((112.7 / 620) * 100, 0)
  })
})
