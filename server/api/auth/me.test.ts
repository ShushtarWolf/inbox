import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const findUnique = vi.fn()
const userSession = { user: { id: 'user-1' } }

beforeAll(() => {
  vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
  vi.stubGlobal('readUserSessionSafe', async () => userSession)
  vi.stubGlobal('prisma', { user: { findUnique } })
})

beforeEach(() => {
  vi.clearAllMocks()
  findUnique.mockResolvedValue({
    id: 'user-1',
    email: 'owner@example.test',
    name: 'Owner',
    role: 'CLUB_ADMIN',
    coachProfile: null,
    memberships: [],
  })
})

describe('GET /api/auth/me', () => {
  it('returns only active memberships for clubs listed in the public directory (excludes unlisted test clubs)', async () => {
    const handler = (await import('./me.get')).default as (event: unknown) => Promise<{ user: unknown }>
    await handler({})

    expect(findUnique).toHaveBeenCalledWith(expect.objectContaining({
      select: expect.objectContaining({
        memberships: expect.objectContaining({
          where: { active: true, club: { isUnlisted: false } },
        }),
      }),
    }))
  })
})
