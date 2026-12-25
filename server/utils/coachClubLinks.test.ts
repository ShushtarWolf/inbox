import { createError } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { buildClubListOnlyCredentials } from '#shared/listOnlyClub.ts'
import { CLUB_LIST_ONLY_MESSAGE } from './listOnlyClubGate'

const clubFindFirst = vi.fn()
const courtFindFirst = vi.fn()

vi.stubGlobal('createError', createError)
vi.mock('./prisma', () => ({
  prisma: {
    club: { findFirst: clubFindFirst },
    court: { findFirst: courtFindFirst },
  },
}))

describe('requireCoachBookableClub', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns a listed bookable club that has a court of the coach sport', async () => {
    clubFindFirst.mockResolvedValue({
      id: 'club-1',
      status: 'ACTIVE',
      isUnlisted: false,
      credentialsJson: null,
    })
    courtFindFirst.mockResolvedValue({ id: 'court-1' })

    const { requireCoachBookableClub } = await import('./coachClubLinks')
    const club = await requireCoachBookableClub('club-1', 'sport-tennis')
    expect(club.id).toBe('club-1')
    expect(clubFindFirst).toHaveBeenCalledWith({
      where: { id: 'club-1', status: 'ACTIVE', isUnlisted: false },
    })
    expect(courtFindFirst).toHaveBeenCalledWith({
      where: { clubId: 'club-1', sportId: 'sport-tennis' },
      select: { id: true },
    })
  })

  it('rejects list-only clubs with 403', async () => {
    clubFindFirst.mockResolvedValue({
      id: 'club-list',
      status: 'ACTIVE',
      isUnlisted: false,
      credentialsJson: buildClubListOnlyCredentials({
        sportSlug: 'tennis',
        province: 'تهران',
        source: 'import',
      }),
    })

    const { requireCoachBookableClub } = await import('./coachClubLinks')
    await expect(requireCoachBookableClub('club-list', 'sport-tennis')).rejects.toMatchObject({
      statusCode: 403,
      statusMessage: CLUB_LIST_ONLY_MESSAGE,
    })
    expect(courtFindFirst).not.toHaveBeenCalled()
  })

  it('rejects a club with no court of the coach sport', async () => {
    clubFindFirst.mockResolvedValue({
      id: 'club-padel',
      status: 'ACTIVE',
      isUnlisted: false,
      credentialsJson: null,
    })
    courtFindFirst.mockResolvedValue(null)

    const { requireCoachBookableClub, COACH_COURT_SPORT_MISMATCH } = await import('./coachClubLinks')
    await expect(requireCoachBookableClub('club-padel', 'sport-tennis')).rejects.toMatchObject({
      statusCode: 409,
      statusMessage: COACH_COURT_SPORT_MISMATCH,
    })
  })

  it('hides unlisted clubs as 404', async () => {
    clubFindFirst.mockResolvedValue(null)

    const { requireCoachBookableClub } = await import('./coachClubLinks')
    await expect(requireCoachBookableClub('club-hidden', 'sport-tennis')).rejects.toMatchObject({
      statusCode: 404,
      statusMessage: 'Club not found',
    })
  })
})

describe('isCoachBookableClubListing', () => {
  it('keeps bookable clubs and drops list-only, unlisted, and courtless rows', async () => {
    const { isCoachBookableClubListing } = await import('./coachClubLinks')
    expect(isCoachBookableClubListing({
      isUnlisted: false,
      credentialsJson: null,
      courts: [{ id: 'c1' }],
    })).toBe(true)
    expect(isCoachBookableClubListing({
      isUnlisted: true,
      credentialsJson: null,
      courts: [{ id: 'c1' }],
    })).toBe(false)
    expect(isCoachBookableClubListing({
      isUnlisted: false,
      credentialsJson: buildClubListOnlyCredentials({
        sportSlug: 'padel',
        province: 'تهران',
        source: 'import',
      }),
      courts: [],
    })).toBe(false)
    expect(isCoachBookableClubListing({
      isUnlisted: false,
      credentialsJson: null,
      courts: [],
    })).toBe(false)
  })
})
