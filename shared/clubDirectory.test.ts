import { describe, expect, it } from 'vitest'
import {
  OWNER_AUTH_ME_MEMBERSHIP_WHERE,
  OWNER_PANEL_STAFF_MEMBERSHIP_WHERE,
  PUBLIC_CLUB_DIRECTORY_WHERE,
} from './clubDirectory.ts'

describe('OWNER_AUTH_ME_MEMBERSHIP_WHERE', () => {
  it('excludes admin-unlisted clubs from auth/me staff rows', () => {
    expect(OWNER_AUTH_ME_MEMBERSHIP_WHERE).toEqual({
      active: true,
      club: { isUnlisted: false },
    })
  })
})

describe('OWNER_PANEL_STAFF_MEMBERSHIP_WHERE', () => {
  it('matches auth/me listed-club rule and desk staff roles', () => {
    expect(OWNER_PANEL_STAFF_MEMBERSHIP_WHERE).toEqual({
      active: true,
      club: { isUnlisted: false },
      role: { in: ['OWNER', 'MANAGER', 'ANALYST', 'FRONT_DESK', 'COACH'] },
    })
  })
})

describe('PUBLIC_CLUB_DIRECTORY_WHERE', () => {
  it('requires active, listed, and published list-only clubs', () => {
    expect(PUBLIC_CLUB_DIRECTORY_WHERE).toMatchObject({
      status: 'ACTIVE',
      isUnlisted: false,
    })
    expect(PUBLIC_CLUB_DIRECTORY_WHERE.AND).toBeDefined()
  })
})