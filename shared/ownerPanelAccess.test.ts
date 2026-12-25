import { describe, expect, it } from 'vitest'
import { fallbackPathWithoutListedOwnerClub } from './ownerPanelAccess.ts'

describe('fallbackPathWithoutListedOwnerClub', () => {
  it('prefers coach dashboard when user holds COACH', () => {
    expect(fallbackPathWithoutListedOwnerClub({
      role: 'COACH',
      secondaryRole: 'CLUB_ADMIN',
      tertiaryRole: 'ATHLETE',
    })).toBe('/coach')
  })

  it('falls back to athlete when only athlete role is held', () => {
    expect(fallbackPathWithoutListedOwnerClub({
      role: 'ATHLETE',
      secondaryRole: 'CLUB_ADMIN',
      tertiaryRole: null,
    })).toBe('/athlete')
  })

  it('uses clubs catalog when no other platform role fits', () => {
    expect(fallbackPathWithoutListedOwnerClub({
      role: 'CLUB_ADMIN',
      secondaryRole: null,
      tertiaryRole: null,
    })).toBe('/clubs')
  })
})