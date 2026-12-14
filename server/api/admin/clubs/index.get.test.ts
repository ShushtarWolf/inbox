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

const sampleClubs = [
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
]

describe('GET /api/admin/clubs', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('getQuery', () => ({}))
    findMany.mockResolvedValue(sampleClubs)
    bookingCount.mockResolvedValue(0)
  })

  it('uses valid Prisma include (scalar credentialsJson must not be in include)', async () => {
    const handler = (await import('./index.get')).default as (event: unknown) => Promise<unknown>
    await handler({})

    expect(findMany).toHaveBeenCalledTimes(1)
    const args = findMany.mock.calls[0]![0] as {
      include: Record<string, unknown>
    }
    expect(args.include).not.toHaveProperty('credentialsJson')
    expect(args.include).toMatchObject({
      owner: { select: { id: true, email: true, name: true, disabledAt: true } },
      _count: { select: { courts: true } },
    })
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

  it('passes search query q into Prisma OR filter', async () => {
    vi.stubGlobal('getQuery', () => ({ q: 'علم' }))
    const handler = (await import('./index.get')).default as (event: unknown) => Promise<unknown>
    await handler({})

    const args = findMany.mock.calls[0]![0] as {
      where: { OR: Array<Record<string, unknown>> }
    }
    expect(args.where.OR).toEqual(
      expect.arrayContaining([
        { nameFa: { contains: 'علم', mode: 'insensitive' } },
        { slug: { contains: 'علم', mode: 'insensitive' } },
      ]),
    )
  })
})