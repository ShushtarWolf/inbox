import { describe, expect, it } from 'vitest'
import { fallbackPathWithoutListedOwnerClub, syncListedOwnerClubCookieValue } from './ownerPanelAccess.ts'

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

describe('syncListedOwnerClubCookieValue', () => {
  const listed = [
    { isPrimary: false, club: { id: 'visible-new', status: 'ACTIVE' as const } },
    { isPrimary: false, club: { id: 'visible-old', status: 'ACTIVE' as const } },
  ]

  it('rewrites stale cookie that pointed at a hidden club id', () => {
    expect(syncListedOwnerClubCookieValue(listed, 'hidden-iust-id')).toBe('visible-new')
  })

  it('keeps cookie when it already matches a listed membership', () => {
    expect(syncListedOwnerClubCookieValue(listed, 'visible-old')).toBe('visible-old')
  })

  it('returns null when auth/me has no listed memberships', () => {
    expect(syncListedOwnerClubCookieValue([], 'hidden')).toBeNull()
  })
})