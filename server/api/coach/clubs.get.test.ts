import { beforeEach, describe, expect, it, vi } from 'vitest'
import { COACH_BOOKABLE_CLUB_WHERE } from '#shared/clubDirectory.ts'

const findMany = vi.fn()

vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
vi.stubGlobal('assertCoachProductEnabled', () => {})
vi.stubGlobal('requireRole', async () => ({ id: 'user-1' }))
vi.stubGlobal('prisma', {
  club: { findMany },
})

describe('GET /api/coach/clubs', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    findMany.mockResolvedValue([])
  })

  it('lists only coach-bookable partner clubs', async () => {
    const { default: handler } = await import('./clubs.get')
    await handler({} as never)
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: COACH_BOOKABLE_CLUB_WHERE,
        orderBy: { nameFa: 'asc' },
      }),
    )
  })
})