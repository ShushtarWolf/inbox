import { beforeEach, describe, expect, it, vi } from 'vitest'

const clubCount = vi.fn()

vi.mock('./prisma', () => ({
  prisma: {
    club: {
      count: (...args: unknown[]) => clubCount(...args),
    },
  },
}))

describe('openMatchClubGate', () => {
  beforeEach(() => {
    clubCount.mockReset()
    delete process.env.OPEN_MATCH_ENABLED
    delete process.env.NUXT_PUBLIC_OPEN_MATCH_ENABLED
    delete process.env.OPEN_MATCH_CLUB_ALLOWLIST
  })

  it('hides athlete nav when allowlist is set but no active club matches', async () => {
    process.env.OPEN_MATCH_ENABLED = 'true'
    process.env.OPEN_MATCH_CLUB_ALLOWLIST = 'iust-tennis'
    clubCount.mockResolvedValue(0)
    const { getOpenMatchAthleteGate } = await import('./openMatchClubGate')
    const gate = await getOpenMatchAthleteGate()
    expect(gate.athleteNavVisible).toBe(false)
    expect(gate.allowlistActive).toBe(true)
    expect(clubCount).toHaveBeenCalled()
  })

  it('shows athlete nav when allowlisted club exists', async () => {
    process.env.OPEN_MATCH_ENABLED = 'true'
    process.env.OPEN_MATCH_CLUB_ALLOWLIST = 'iust-tennis'
    clubCount.mockResolvedValue(1)
    const { getOpenMatchAthleteGate } = await import('./openMatchClubGate')
    const gate = await getOpenMatchAthleteGate()
    expect(gate.athleteNavVisible).toBe(true)
  })
})