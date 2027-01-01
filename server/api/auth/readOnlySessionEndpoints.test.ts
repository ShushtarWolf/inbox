import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { H3Event } from 'h3'

const setCookie = vi.fn()
const updateSession = vi.fn()
const readUserSessionSafe = vi.fn()
const listOpenMatches = vi.fn()

vi.mock('../../utils/openMatches', () => ({
  listOpenMatches: (...args: unknown[]) => listOpenMatches(...args),
}))
vi.mock('../../utils/openMatchClubGate', () => ({
  getOpenMatchAthleteGate: () => ({ enabled: false }),
}))

vi.stubGlobal('setCookie', setCookie)
vi.stubGlobal('updateSession', updateSession)
vi.stubGlobal('readUserSessionSafe', readUserSessionSafe)
vi.stubGlobal('sessionHooks', {
  callHookParallel: vi.fn(async () => {}),
})
vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
vi.stubGlobal('getQuery', () => ({}))
vi.stubGlobal('prisma', {
  user: { findUnique: vi.fn() },
  club: { findUnique: vi.fn() },
})

function makeEvent(): H3Event {
  return { context: {} } as H3Event
}

type Handler = (event: H3Event) => Promise<unknown>

const anonymousHandlers: Array<{
  label: string
  load: () => Promise<{ default: Handler }>
}> = [
  { label: 'GET /api/auth/me', load: () => import('./me.get') },
  { label: 'GET /api/_auth/session', load: () => import('../_auth/session.get') },
  { label: 'GET /api/open-matches', load: () => import('../open-matches/index.get') },
  { label: 'GET /api/open-matches/gate', load: () => import('../open-matches/gate.get') },
]

describe('read-only session routes (anonymous)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    readUserSessionSafe.mockResolvedValue({})
    listOpenMatches.mockResolvedValue([])
  })

  for (const { label, load } of anonymousHandlers) {
    it(`${label} does not Set-Cookie`, async () => {
      const handler = (await load()).default
      await handler(makeEvent())
      expect(setCookie).not.toHaveBeenCalled()
      expect(updateSession).not.toHaveBeenCalled()
    })
  }
})