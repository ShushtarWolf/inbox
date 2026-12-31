import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { H3Event } from 'h3'

const getCookie = vi.fn()
const unsealSession = vi.fn()
const updateSession = vi.fn()

vi.mock('h3', () => ({
  getCookie,
  unsealSession,
  updateSession,
}))

const useRuntimeConfig = vi.fn()

vi.stubGlobal('useRuntimeConfig', useRuntimeConfig)

const SESSION_CFG = {
  name: 'inbox-session',
  maxAge: 60 * 60 * 24 * 30,
  password: 'test-password-at-least-32-characters-long',
}

function makeEvent() {
  return { path: '/api/owner/settings', context: {} } as unknown as H3Event
}

describe('touchSlidingUserSession', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.resetModules()
    useRuntimeConfig.mockReturnValue({ session: SESSION_CFG })
    updateSession.mockResolvedValue(undefined)
  })

  it('no-ops when inbox-session cookie is absent', async () => {
    getCookie.mockReturnValue(undefined)
    const { touchSlidingUserSession } = await import('./userSession.ts')
    await touchSlidingUserSession(makeEvent())
    expect(unsealSession).not.toHaveBeenCalled()
    expect(updateSession).not.toHaveBeenCalled()
  })

  it('no-ops when seal is invalid or tampered', async () => {
    getCookie.mockReturnValue('bad-seal')
    unsealSession.mockRejectedValue(new Error('bad data'))
    const { touchSlidingUserSession } = await import('./userSession.ts')
    await touchSlidingUserSession(makeEvent())
    expect(updateSession).not.toHaveBeenCalled()
  })

  it('no-ops when seal is expired', async () => {
    getCookie.mockReturnValue('old-seal')
    unsealSession.mockRejectedValue(new Error('Session expired!'))
    const { touchSlidingUserSession } = await import('./userSession.ts')
    await touchSlidingUserSession(makeEvent())
    expect(updateSession).not.toHaveBeenCalled()
  })

  it('no-ops inside throttle window (no Set-Cookie)', async () => {
    getCookie.mockReturnValue('valid-seal')
    const recent = Date.now() - 60 * 60 * 1000
    unsealSession.mockResolvedValue({
      id: 'sess-1',
      createdAt: recent,
      data: { user: { id: 'user-1' } },
    })
    const { touchSlidingUserSession } = await import('./userSession.ts')
    await touchSlidingUserSession(makeEvent())
    expect(updateSession).not.toHaveBeenCalled()
  })

  it('re-seals after throttle window (updates createdAt)', async () => {
    getCookie.mockReturnValue('valid-seal')
    const old = Date.now() - 25 * 60 * 60 * 1000
    unsealSession.mockResolvedValue({
      id: 'sess-1',
      createdAt: old,
      data: { user: { id: 'user-1' } },
    })
    const event = makeEvent()
    const { touchSlidingUserSession } = await import('./userSession.ts')
    await touchSlidingUserSession(event)
    expect(updateSession).toHaveBeenCalledWith(event, SESSION_CFG)
    const stored = event.context.sessions!['inbox-session']
    expect(stored.createdAt).toBeGreaterThan(old)
  })

  it('no-ops without maxAge', async () => {
    useRuntimeConfig.mockReturnValue({ session: { name: 'inbox-session' } })
    getCookie.mockReturnValue('valid-seal')
    const { touchSlidingUserSession } = await import('./userSession.ts')
    await touchSlidingUserSession(makeEvent())
    expect(updateSession).not.toHaveBeenCalled()
  })
})