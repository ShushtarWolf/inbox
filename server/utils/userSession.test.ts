import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { H3Event } from 'h3'

const useSession = vi.fn()
const updateSession = vi.fn()

vi.mock('h3', () => ({
  useSession,
  updateSession,
}))

const useRuntimeConfig = vi.fn()

vi.stubGlobal('useRuntimeConfig', useRuntimeConfig)

describe('touchSlidingUserSession', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useRuntimeConfig.mockReturnValue({
      session: {
        name: 'inbox-session',
        maxAge: 60 * 60 * 24 * 30,
        password: 'test-password-at-least-32-characters-long',
      },
    })
    useSession.mockResolvedValue({
      data: { user: { id: 'user-1' } },
    })
    updateSession.mockResolvedValue(undefined)
  })

  it('slides createdAt and re-seals when user is present', async () => {
    const event = {
      path: '/api/owner/settings',
      context: {
        sessions: {
          'inbox-session': { id: 'sess-1', createdAt: Date.now() - 60_000, data: { user: { id: 'user-1' } } },
        },
      },
    } as unknown as H3Event

    const { touchSlidingUserSession } = await import('./userSession.ts')
    const before = event.context.sessions!['inbox-session'].createdAt
    await touchSlidingUserSession(event)
    expect(event.context.sessions!['inbox-session'].createdAt).toBeGreaterThan(before)
    expect(updateSession).toHaveBeenCalled()
  })

  it('no-ops without maxAge', async () => {
    useRuntimeConfig.mockReturnValue({ session: { name: 'inbox-session' } })
    const event = { context: { sessions: {} } } as unknown as H3Event
    const { touchSlidingUserSession } = await import('./userSession.ts')
    await touchSlidingUserSession(event)
    expect(updateSession).not.toHaveBeenCalled()
  })
})