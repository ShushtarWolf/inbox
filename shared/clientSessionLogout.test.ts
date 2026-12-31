import { describe, expect, it, vi } from 'vitest'
import { shouldClearClientSessionAfter401 } from './clientSessionLogout.ts'

describe('shouldClearClientSessionAfter401', () => {
  it('clears when /api/auth/me has no user', async () => {
    await expect(shouldClearClientSessionAfter401(async () => ({ user: null }))).resolves.toBe(true)
  })

  it('keeps session when /api/auth/me still has a user (stray 401)', async () => {
    await expect(shouldClearClientSessionAfter401(async () => ({ user: { id: 'u1' } }))).resolves.toBe(false)
  })

  it('keeps session when me probe fails (transient 5xx / network)', async () => {
    const verify = vi.fn().mockRejectedValue(new Error('502'))
    await expect(shouldClearClientSessionAfter401(verify)).resolves.toBe(false)
  })
})