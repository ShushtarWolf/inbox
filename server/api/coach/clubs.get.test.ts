import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { coachBookableClubWhere } from '#shared/coachClubBooking.ts'
import { buildClubListOnlyCredentials } from '#shared/listOnlyClub.ts'

const findMany = vi.fn()

vi.mock('../../utils/coachClubLinks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../utils/coachClubLinks')>()
  return {
    ...actual,
    requireApprovedCoach: vi.fn(async () => ({
      id: 'coach-1',
      approvalStatus: 'APPROVED',
      sportId: 'sport-tennis',
    })),
  }
})

beforeAll(() => {
  vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
  vi.stubGlobal('assertCoachProductEnabled', () => {})
  vi.stubGlobal('requireRole', async () => ({ id: 'user-coach' }))
  vi.stubGlobal('createError', (opts: { statusCode?: number; statusMessage?: string }) => {
    const err = new Error(opts.statusMessage || 'error') as Error & { statusCode?: number; statusMessage?: string }
    err.statusCode = opts.statusCode
    err.statusMessage = opts.statusMessage
    return err
  })
  vi.stubGlobal('prisma', {
    club: { findMany },
  })
})

describe('GET /api/coach/clubs', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('queries listed bookable clubs of the coach sport and drops list-only rows', async () => {
    findMany.mockResolvedValue([
      {
        id: 'bookable',
        nameFa: 'تنیس',
        nameEn: 'Tennis',
        city: 'Tehran',
        isUnlisted: false,
        credentialsJson: null,
        courts: [{ id: 'court-1', nameFa: 'زمین ۱', nameEn: 'Court 1' }],
      },
      {
        id: 'list-only',
        nameFa: 'لیست',
        nameEn: 'List',
        city: 'Tehran',
        isUnlisted: false,
        credentialsJson: buildClubListOnlyCredentials({
          sportSlug: 'tennis',
          province: 'تهران',
          source: 'import',
        }),
        courts: [],
      },
    ])

    const handler = (await import('./clubs.get')).default as (e: unknown) => Promise<{
      clubs: Array<{ id: string; courts: unknown[] }>
    }>
    const result = await handler({})

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: coachBookableClubWhere('sport-tennis'),
    }))
    expect(result.clubs.map((club) => club.id)).toEqual(['bookable'])
    expect(result.clubs[0]).not.toHaveProperty('credentialsJson')
    expect(result.clubs[0]).not.toHaveProperty('isUnlisted')
  })
})
