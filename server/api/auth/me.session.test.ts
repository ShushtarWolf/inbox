import { beforeEach, describe, expect, it, vi } from 'vitest'

const findUnique = vi.fn()
const readUserSessionSafe = vi.fn()
const setCookie = vi.fn()
const updateSession = vi.fn()

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
  vi.stubGlobal('readUserSessionSafe', readUserSessionSafe)
  vi.stubGlobal('setCookie', setCookie)
  vi.stubGlobal('updateSession', updateSession)
  vi.stubGlobal('prisma', { user: { findUnique } })
  findUnique.mockResolvedValue({
    id: 'user-1',
    email: 'owner@example.test',
    name: 'Owner',
    role: 'CLUB_ADMIN',
    coachProfile: null,
    memberships: [],
  })
})

describe('GET /api/auth/me session cookie side effects', () => {
  it('anonymous me returns user null without Set-Cookie', async () => {
    readUserSessionSafe.mockResolvedValue({})
    const handler = (await import('./me.get')).default as (event: unknown) => Promise<{ user: unknown }>
    const body = await handler({})
    expect(body).toEqual({ user: null })
    expect(setCookie).not.toHaveBeenCalled()
    expect(updateSession).not.toHaveBeenCalled()
    expect(findUnique).not.toHaveBeenCalled()
  })

  it('tampered seal yields user null without Set-Cookie', async () => {
    readUserSessionSafe.mockResolvedValue({})
    const handler = (await import('./me.get')).default as (event: unknown) => Promise<{ user: unknown }>
    const body = await handler({ node: { req: { headers: { cookie: 'inbox-session=tampered' } } } })
    expect(body).toEqual({ user: null })
    expect(setCookie).not.toHaveBeenCalled()
  })

  it('valid session returns user from db', async () => {
    readUserSessionSafe.mockResolvedValue({ user: { id: 'user-1' }, id: 'sess-1' })
    const handler = (await import('./me.get')).default as (event: unknown) => Promise<{ user: { id: string } | null }>
    const body = await handler({})
    expect(body.user?.id).toBe('user-1')
    expect(findUnique).toHaveBeenCalled()
    expect(setCookie).not.toHaveBeenCalled()
  })
})