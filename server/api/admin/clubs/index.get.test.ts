import { beforeEach, describe, expect, it, vi } from 'vitest'

const findMany = vi.fn()
const bookingCount = vi.fn()

vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
vi.stubGlobal('getQuery', () => ({}))
vi.stubGlobal('requireAdminSecret', () => undefined)
vi.stubGlobal('prisma', {
  club: { findMany },
  booking: { count: bookingCount },
})

describe('GET /api/admin/clubs', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    findMany.mockResolvedValue([
      {
        id: 'c1',
        slug: 'listed',
        nameFa: 'لیست',
        nameEn: 'Listed',
        city: 'Tehran',
        status: 'ACTIVE',
        isUnlisted: false,
        credentialsJson: null,
        owner: { id: 'u1', email: 'o@test', name: 'O', disabledAt: null },
        _count: { courts: 2 },
      },
      {
        id: 'c2',
        slug: 'list-only',
        nameFa: 'لیست‌تنها',
        nameEn: 'List only',
        city: 'Tehran',
        status: 'ACTIVE',
        isUnlisted: false,
        credentialsJson: JSON.stringify({
          listOnly: true,
          sportSlug: 'tennis',
          province: 'تهران',
          source: 'test',
        }),
        owner: null,
        _count: { courts: 0 },
      },
    ])
    bookingCount.mockResolvedValue(0)
  })

  it('returns clubs with list-only publish flags without throwing', async () => {
    const handler = (await import('./index.get')).default as (event: unknown) => Promise<{
      clubs: Array<{ listOnly: boolean; listOnlyPublished: boolean | null }>
    }>
    const result = await handler({})

    expect(result.clubs).toHaveLength(2)
    expect(result.clubs[0]).toMatchObject({ listOnly: false, listOnlyPublished: null })
    expect(result.clubs[1]).toMatchObject({ listOnly: true, listOnlyPublished: false })
  })
})