import { beforeEach, describe, expect, it, vi } from 'vitest'

const findMany = vi.fn()
const deleteCookie = vi.fn()
const setCookie = vi.fn()

vi.stubGlobal('readUserSessionSafe', async () => ({ user: { id: 'user-1' } }))
vi.stubGlobal('clearUserSession', vi.fn())
vi.stubGlobal('getCookie', () => 'c1')
vi.stubGlobal('setCookie', (...args: unknown[]) => setCookie(...args))
vi.stubGlobal('deleteCookie', (...args: unknown[]) => deleteCookie(...args))
vi.stubGlobal('createError', (opts: { statusCode: number; statusMessage: string }) => {
  const err = new Error(opts.statusMessage) as Error & { statusCode: number }
  err.statusCode = opts.statusCode
  return err
})
vi.stubGlobal('prisma', {
  staffMembership: { findMany: (...args: unknown[]) => findMany(...args) },
  user: {
    findUnique: vi.fn(async () => ({
      id: 'user-1',
      email: 'o@test.com',
      name: 'Owner',
      role: 'CLUB_ADMIN',
      secondaryRole: null,
      tertiaryRole: null,
      locale: 'fa',
      phone: null,
      disabledAt: null,
    })),
  },
})

describe('requireOwnerClub', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('getCookie', () => 'c1')
  })

  it('uses first matching staff row for the club (later OWNER row does not widen CRM)', async () => {
    findMany.mockResolvedValue([
      {
        clubId: 'c1',
        role: 'COACH',
        permissionsJson: '[]',
        isPrimary: false,
        club: { id: 'c1', status: 'ACTIVE', slug: 'qa', nameFa: 'QA', nameEn: 'QA' },
      },
      {
        clubId: 'c1',
        role: 'OWNER',
        permissionsJson: '["calendar","crm","settings"]',
        isPrimary: true,
        club: { id: 'c1', status: 'ACTIVE', slug: 'qa', nameFa: 'QA', nameEn: 'QA' },
      },
    ])

    const { requireOwnerClub } = await import('./auth')
    await expect(requireOwnerClub({} as import('h3').H3Event, 'crm')).rejects.toMatchObject({
      statusCode: 403,
    })
  })

  it('queries only listed clubs for desk staff roles', async () => {
    findMany.mockResolvedValue([])
    const { requireOwnerClub } = await import('./auth')
    await expect(requireOwnerClub({} as import('h3').H3Event)).rejects.toMatchObject({
      statusCode: 403,
      message: 'NO_LISTED_OWNER_CLUB',
    })
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        userId: 'user-1',
        active: true,
        club: { isUnlisted: false },
      }),
    }))
    expect(deleteCookie).toHaveBeenCalledWith({}, 'owner_club_id', { path: '/' })
  })

  it('ignores stale cookie for an unlisted-only club and does not widen permissions', async () => {
    findMany.mockResolvedValue([
      {
        clubId: 'listed',
        role: 'OWNER',
        permissionsJson: '["calendar"]',
        isPrimary: true,
        club: { id: 'listed', status: 'ACTIVE', slug: 'listed', nameFa: 'L', nameEn: 'L' },
      },
    ])
    vi.stubGlobal('getCookie', () => 'unlisted-stale')
    const { requireOwnerClub } = await import('./auth')
    const result = await requireOwnerClub({} as import('h3').H3Event, 'calendar')
    expect(result.club.id).toBe('listed')
    expect(setCookie).toHaveBeenCalledWith({}, 'owner_club_id', 'listed', expect.objectContaining({ path: '/', sameSite: 'lax', maxAge: expect.any(Number) }))
  })

  it('prefers visible club when hidden club was primary but filtered out of membership query', async () => {
    findMany.mockResolvedValue([
      {
        clubId: 'visible-new',
        role: 'COACH',
        permissionsJson: '["calendar"]',
        isPrimary: false,
        club: { id: 'visible-new', status: 'ACTIVE', slug: 'club-73e479', nameFa: 'عَلِم', nameEn: 'Elm' },
      },
    ])
    vi.stubGlobal('getCookie', () => 'hidden-iust')
    const { requireOwnerClub } = await import('./auth')
    const result = await requireOwnerClub({} as import('h3').H3Event, 'calendar')
    expect(result.club.id).toBe('visible-new')
    expect(setCookie).toHaveBeenCalledWith({}, 'owner_club_id', 'visible-new', expect.objectContaining({ path: '/', sameSite: 'lax', maxAge: expect.any(Number) }))
  })

  it('allows CRM when the first matching row is OWNER', async () => {
    findMany.mockResolvedValue([
      {
        clubId: 'c1',
        role: 'OWNER',
        permissionsJson: '["calendar","crm","settings"]',
        isPrimary: true,
        club: { id: 'c1', status: 'ACTIVE', slug: 'qa', nameFa: 'QA', nameEn: 'QA' },
      },
      {
        clubId: 'c1',
        role: 'COACH',
        permissionsJson: '[]',
        isPrimary: false,
        club: { id: 'c1', status: 'ACTIVE', slug: 'qa', nameFa: 'QA', nameEn: 'QA' },
      },
    ])

    const { requireOwnerClub } = await import('./auth')
    const result = await requireOwnerClub({} as import('h3').H3Event, 'crm')
    expect(result.membership.role).toBe('OWNER')
  })
})