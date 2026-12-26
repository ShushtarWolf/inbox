import { beforeEach, describe, expect, it, vi } from 'vitest'
import { permissionNeedsActiveClub, postLoginRedirectPath, pathForPlatformRole, toSessionUser } from './auth'

const findMany = vi.fn()
const coachFindFirst = vi.fn()
vi.stubGlobal('prisma', {
  staffMembership: { findMany: (...args: unknown[]) => findMany(...args) },
  coach: { findFirst: (...args: unknown[]) => coachFindFirst(...args) },
})

describe('postLoginRedirectPath', () => {
  it('uses sanitized returnTo for athlete', () => {
    expect(postLoginRedirectPath({ role: 'ATHLETE', locale: 'fa' }, 'fa', '/clubs')).toBe('/clubs')
  })

  it('rejects external returnTo', () => {
    expect(postLoginRedirectPath({ role: 'ATHLETE', locale: 'fa' }, 'fa', 'https://evil.com')).toBe('/athlete')
  })

  it('always uses FA-unprefixed dashboards (FA-only launch)', () => {
    expect(postLoginRedirectPath({ role: 'COACH', locale: 'en' }, 'en')).toBe('/coach')
    expect(postLoginRedirectPath({ role: 'CLUB_ADMIN', locale: 'fa' })).toBe('/owner')
  })
})

describe('permissionNeedsActiveClub', () => {
  it('allows settings (and unspecified) while club is inactive', () => {
    expect(permissionNeedsActiveClub()).toBe(false)
    expect(permissionNeedsActiveClub('settings')).toBe(false)
  })

  it('requires ACTIVE for desk and finance permissions', () => {
    expect(permissionNeedsActiveClub('calendar')).toBe(true)
    expect(permissionNeedsActiveClub('crm')).toBe(true)
    expect(permissionNeedsActiveClub('finance:view')).toBe(true)
  })
})

describe('pathForPlatformRole CLUB_ADMIN multi-club', () => {
  beforeEach(() => {
    findMany.mockReset()
  })

  it('routes to calendar when any club is ACTIVE', async () => {
    findMany.mockResolvedValue([
      { club: { id: 'c1', status: 'PENDING' }, isPrimary: true },
      { club: { id: 'c2', status: 'ACTIVE' }, isPrimary: false },
    ])
    await expect(pathForPlatformRole({ id: 'u1', role: 'CLUB_ADMIN' }, 'CLUB_ADMIN')).resolves.toBe('/owner')
  })

  it('routes to pending when no ACTIVE club', async () => {
    findMany.mockResolvedValue([
      { club: { id: 'c1', status: 'PENDING' }, isPrimary: true },
    ])
    await expect(pathForPlatformRole({ id: 'u1', role: 'CLUB_ADMIN' }, 'CLUB_ADMIN')).resolves.toBe('/owner/pending')
  })

  it('falls back to coach when CLUB_ADMIN has no listed owner memberships', async () => {
    findMany.mockResolvedValue([])
    coachFindFirst.mockResolvedValue({ approvalStatus: 'APPROVED' })
    await expect(pathForPlatformRole({
      id: 'u1',
      role: 'COACH',
      secondaryRole: 'ATHLETE',
      tertiaryRole: 'CLUB_ADMIN',
    }, 'CLUB_ADMIN')).resolves.toBe('/coach')
  })

  it('excludes unlisted clubs from CLUB_ADMIN routing', async () => {
    findMany.mockResolvedValue([])
    await expect(pathForPlatformRole({ id: 'u1', role: 'CLUB_ADMIN' }, 'CLUB_ADMIN')).resolves.toBe('/clubs')
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ club: { isUnlisted: false } }),
    }))
  })
})

describe('toSessionUser', () => {
  it('includes avatarUrl so avatars survive a cold dashboard load', () => {
    expect(toSessionUser({
      id: 'u1',
      email: 'a@example.com',
      name: 'سیامک',
      role: 'ATHLETE',
      locale: 'fa',
      avatarUrl: 'https://cdn.example/a.webp',
    }).avatarUrl).toBe('https://cdn.example/a.webp')
    expect(toSessionUser({
      id: 'u1',
      email: 'a@example.com',
      name: 'سیامک',
      role: 'CLUB_ADMIN',
      secondaryRole: 'ATHLETE',
      tertiaryRole: 'COACH',
      locale: 'fa',
    }).tertiaryRole).toBe('COACH')
  })

  it('normalizes a missing avatar to null', () => {
    expect(toSessionUser({
      id: 'u1',
      email: 'a@example.com',
      name: 'سیامک',
      role: 'ATHLETE',
      locale: 'fa',
    }).avatarUrl).toBeNull()
  })
})
