import { createError } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = new Map<string, { count: number; resetAt: number }>()

vi.stubGlobal('createError', createError)
vi.stubGlobal('useStorage', () => ({
  getItem: async (key: string) => store.get(key) ?? null,
  setItem: async (key: string, value: { count: number; resetAt: number }) => {
    store.set(key, value)
  },
}))

describe('enforceOtpVerifyPhoneLimit concurrent claims', () => {
  beforeEach(() => {
    vi.resetModules()
    store.clear()
    vi.stubGlobal('process', { ...process, env: { ...process.env, REDIS_URL: '' } })
  })

  it('does not exceed the per-window cap under parallel calls (regression)', async () => {
    vi.stubEnv('OTP_PHONE_VERIFY_MAX', '3')
    const { enforceOtpVerifyPhoneLimit } = await import('./rateLimit')
    const phone = '09120001111'
    const outcomes = await Promise.allSettled(
      Array.from({ length: 8 }, () => enforceOtpVerifyPhoneLimit(phone)),
    )
    const allowed = outcomes.filter((o) => o.status === 'fulfilled').length
    const blocked = outcomes.filter((o) => o.status === 'rejected').length
    expect(allowed).toBe(3)
    expect(blocked).toBe(5)
  })

  it('preserves allowing requests under the cap sequentially', async () => {
    vi.stubEnv('OTP_PHONE_VERIFY_MAX', '10')
    const { enforceOtpVerifyPhoneLimit } = await import('./rateLimit')
    await expect(enforceOtpVerifyPhoneLimit('09123334444')).resolves.toBeUndefined()
    await expect(enforceOtpVerifyPhoneLimit('09123334444')).resolves.toBeUndefined()
  })
})