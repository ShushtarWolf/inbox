import { createError } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { COACH_BOOKABLE_CLUB_WHERE } from '#shared/clubDirectory.ts'
import { buildClubListOnlyCredentials } from '#shared/listOnlyClub.ts'
import { CLUB_LIST_ONLY_MESSAGE } from './listOnlyClubGate'

const findFirst = vi.fn()
const findUnique = vi.fn()

vi.stubGlobal('createError', createError)
vi.stubGlobal('prisma', {
  club: { findFirst },
  coach: { findUnique },
})

describe('requireActiveClub', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('queries with coach-bookable club filters', async () => {
    findFirst.mockResolvedValue({
      id: 'club-1',
      credentialsJson: null,
    })
    const { requireActiveClub } = await import('./coachClubLinks')
    await requireActiveClub('club-1')
    expect(findFirst).toHaveBeenCalledWith({
      where: { id: 'club-1', ...COACH_BOOKABLE_CLUB_WHERE },
    })
  })

  it('rejects list-only clubs even if a stale row slips through', async () => {
    findFirst.mockResolvedValue({
      id: 'club-lo',
      credentialsJson: buildClubListOnlyCredentials({
        sportSlug: 'tennis',
        province: 'تهران',
        source: 'test',
      }),
    })
    const { requireActiveClub } = await import('./coachClubLinks')
    await expect(requireActiveClub('club-lo')).rejects.toMatchObject({
      statusCode: 403,
      statusMessage: CLUB_LIST_ONLY_MESSAGE,
    })
  })

  it('returns 404 when club is missing or filtered out', async () => {
    findFirst.mockResolvedValue(null)
    const { requireActiveClub } = await import('./coachClubLinks')
    await expect(requireActiveClub('missing')).rejects.toMatchObject({ statusCode: 404 })
  })
})