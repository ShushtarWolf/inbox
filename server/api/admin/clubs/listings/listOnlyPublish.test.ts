import { beforeEach, describe, expect, it, vi } from 'vitest'
import { buildClubListOnlyCredentials } from '#shared/listOnlyClub.ts'
import { publishListOnlyClubs } from '../../../../utils/clubListingPublish'

const findMany = vi.fn()
const findUniqueOrThrow = vi.fn()
const update = vi.fn()

vi.mock('../../../../utils/clubListingIngestImage.ts', () => ({
  ingestClubListingImage: vi.fn(async () => ({ role: 'photo', url: '/uploads/x.webp' })),
}))

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('prisma', {
    club: { findMany, findUniqueOrThrow, update },
  })
})

describe('publishListOnlyClubs', () => {
  const credentialsJson = buildClubListOnlyCredentials({
    sportSlug: 'tennis',
    province: 'تهران',
    source: 'import',
  })

  const baseClub = {
    id: 'c1',
    slug: 'list-club',
    nameFa: 'باشگاه',
    image: null as string | null,
    credentialsJson,
    media: [] as Array<{ url: string; sortOrder: number }>,
  }

  it('dryRun publish rejects clubs missing photo and cover', async () => {
    findMany.mockResolvedValue([baseClub])
    const result = await publishListOnlyClubs(['c1'], 'publish', { dryRun: true })
    expect(result.published).toHaveLength(0)
    expect(result.rejected[0]).toMatchObject({
      id: 'c1',
      reason: 'missing_images',
      missing: ['photo', 'cover'],
    })
    expect(update).not.toHaveBeenCalled()
  })

  it('dryRun publish accepts when overrides supply stored urls', async () => {
    findMany.mockResolvedValue([baseClub])
    const result = await publishListOnlyClubs(['c1'], 'publish', {
      dryRun: true,
      clubs: [
        {
          id: 'c1',
          photo: '/uploads/logo.webp',
          cover: '/uploads/cover.webp',
        },
      ],
    })
    expect(result.published).toEqual([{ id: 'c1', slug: 'list-club' }])
    expect(result.rejected).toHaveLength(0)
  })

  it('publish writes published flag when images exist', async () => {
    findMany.mockResolvedValue([
      {
        ...baseClub,
        image: '/uploads/logo.webp',
        media: [{ url: '/uploads/cover.webp', sortOrder: 0 }],
      },
    ])
    const result = await publishListOnlyClubs(['c1'], 'publish', { dryRun: false })
    expect(result.published).toHaveLength(1)
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'c1' },
        data: expect.objectContaining({
          credentialsJson: expect.stringContaining('"published":true'),
        }),
      }),
    )
  })
})