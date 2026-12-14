import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../utils/rateLimit', () => ({
  enforceRateLimit: async () => {},
}))

const athleteUser = { id: 'athlete-1', name: 'علی', nameFamily: 'رضایی', role: 'ATHLETE' }

const bookingRow = {
  id: 'book-1',
  userId: 'athlete-1',
  status: 'CONFIRMED',
  noShowAt: null,
  review: null as { id: string } | null,
  slot: {
    date: '2020-06-01',
    startTime: '10:00',
    court: {
      club: { id: 'club-1', slug: 'padel-zone-tehran' },
    },
  },
}

const reviewCreate = vi.fn()
const clubUpdate = vi.fn()

vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
vi.stubGlobal('requireRole', async () => athleteUser)
vi.stubGlobal('readBody', async () => ({ bookingId: 'book-1', rating: 5, body: 'عالی بود' }))
vi.stubGlobal('createError', (input: { statusCode: number; statusMessage: string }) => {
  const err = new Error(input.statusMessage) as Error & { statusCode: number }
  err.statusCode = input.statusCode
  return err
})
vi.stubGlobal('prisma', {
  booking: { findUnique: vi.fn(async () => bookingRow) },
  review: { create: reviewCreate, findMany: vi.fn(async () => []) },
  club: { update: clubUpdate },
  $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({
    review: {
      create: reviewCreate,
      findMany: vi.fn(async () => [{ rating: 5, isVerified: true }]),
    },
    club: { update: clubUpdate },
  })),
})

describe('POST /api/reviews', () => {
  beforeEach(() => {
    bookingRow.review = null
    reviewCreate.mockResolvedValue({ id: 'rev-1', rating: 5, body: 'ok', clubId: 'club-1' })
    clubUpdate.mockResolvedValue({})
  })

  it('creates a verified club review for a past attended booking', async () => {
    const handler = (await import('./index.post')).default
    const result = await handler({} as never)
    expect(result.ok).toBe(true)
    expect(reviewCreate).toHaveBeenCalled()
  })

  it('rejects when review already exists', async () => {
    bookingRow.review = { id: 'existing' }
    const handler = (await import('./index.post')).default
    await expect(handler({} as never)).rejects.toMatchObject({ statusCode: 409 })
  })
})