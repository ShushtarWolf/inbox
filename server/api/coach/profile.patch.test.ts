import { beforeEach, describe, expect, it, vi } from 'vitest'

const userUpdate = vi.fn()
const coachUpdate = vi.fn()
const tx = {
  user: { update: userUpdate },
  coach: { update: coachUpdate },
}

vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
vi.stubGlobal('assertCoachProductEnabled', () => {})
vi.stubGlobal('requireRole', async () => ({ id: 'user-1' }))
vi.stubGlobal('readBody', async () => ({
  locale: 'en',
  photo: 'not-a-valid-url',
}))
vi.stubGlobal('setUserSession', vi.fn())
vi.stubGlobal('createError', (opts: { statusCode?: number; statusMessage?: string }) => {
  const err = new Error(opts.statusMessage || 'error') as Error & { statusCode?: number; statusMessage?: string }
  err.statusCode = opts.statusCode
  err.statusMessage = opts.statusMessage
  return err
})
vi.stubGlobal('prisma', {
  coach: {
    findUnique: vi.fn(async () => ({ id: 'coach-1', userId: 'user-1' })),
  },
  user: { findUnique: vi.fn(async () => ({ id: 'user-1' })) },
  $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
})
vi.mock('../../utils/auth', () => ({ toSessionUser: (u: unknown) => u }))

describe('coach/profile.patch validation before persist', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.resetModules()
    coachUpdate.mockResolvedValue({ id: 'coach-1', bioEn: 'ok' })
    userUpdate.mockResolvedValue({ id: 'user-1' })
  })

  it('returns 400 for invalid photo without database writes (regression)', async () => {
    const { default: handler } = await import('./profile.patch')
    await expect(handler({} as never)).rejects.toMatchObject({
      statusCode: 400,
      statusMessage: 'photo must be a valid URL',
    })
    expect(userUpdate).not.toHaveBeenCalled()
    expect(coachUpdate).not.toHaveBeenCalled()
  })

  it('perserves valid combined user and coach update', async () => {
    vi.stubGlobal('readBody', async () => ({
      locale: 'fa',
      photo: 'https://cdn.example/photo.jpg',
      bioFa: 'بیو',
    }))
    const { default: handler } = await import('./profile.patch')
    await handler({} as never)
    expect(userUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ locale: 'fa', avatarUrl: 'https://cdn.example/photo.jpg' }),
      }),
    )
    expect(coachUpdate).toHaveBeenCalled()
  })

  it('persists coach city when provided', async () => {
    vi.stubGlobal('readBody', async () => ({ city: 'شیراز' }))
    const { default: handler } = await import('./profile.patch')
    await handler({} as never)
    expect(coachUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ city: 'شیراز' }),
      }),
    )
  })

  it('persists any Iranian city label (IB-108)', async () => {
    vi.stubGlobal('readBody', async () => ({ city: 'کرج' }))
    const { default: handler } = await import('./profile.patch')
    await handler({} as never)
    expect(coachUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ city: 'کرج' }),
      }),
    )
  })
})