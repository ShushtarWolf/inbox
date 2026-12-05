import { describe, expect, it } from 'vitest'
import {
  assertOpenMatchFillCutoffAllowsCreate,
  assertOpenMatchJoinAllowed,
  computeOpenMatchFillCutoffAt,
  computeShareForParticipant,
  DEFAULT_OPEN_MATCH_FILL_CUTOFF_MINUTES,
  DEFAULT_OPEN_MATCH_HOST_FILL_CUTOFF_MINUTES,
  defaultMaxPlayersForSportSlug,
  isClubOnOpenMatchAllowlist,
  isOpenMatchClubAllowlistActive,
  isOpenMatchSplitEnabled,
  MIN_OPEN_MATCH_FILL_CUTOFF_MINUTES,
  nextOpenMatchSeatIndex,
  openMatchFillCutoffMinutes,
  openMatchFillCutoffMinutesForMode,
  openMatchJoinIdempotencyKey,
  openMatchSettlementIdempotencyKey,
  parseOpenMatchClubAllowlist,
  splitSlotPriceToman,
  viewerLevelCompatibleWithOpenMatch,
} from './openMatch.ts'

describe('openMatch', () => {
  it('splits toman deterministically with exact total', () => {
    expect(splitSlotPriceToman(1_000_001, 3)).toEqual([333_334, 333_334, 333_333])
    expect(splitSlotPriceToman(600_000, 4)).toEqual([150_000, 150_000, 150_000, 150_000])
    const parts = splitSlotPriceToman(500_000, 3)
    expect(parts.reduce((a, b) => a + b, 0)).toBe(500_000)
  })

  it('uses sport defaults for max players', () => {
    expect(defaultMaxPlayersForSportSlug('padel')).toBe(4)
    expect(defaultMaxPlayersForSportSlug('squash')).toBe(2)
    expect(defaultMaxPlayersForSportSlug('unknown')).toBe(4)
  })

  it('blocks join when full or level mismatch', () => {
    expect(assertOpenMatchJoinAllowed({
      userGender: 'MALE',
      courtAudience: 'MIXED',
      userSkillRating: 2,
      minLevel: 3,
      maxLevel: 5,
      activeJoinedCount: 1,
      maxPlayers: 4,
      status: 'OPEN',
    })).toBe('OPEN_MATCH_LEVEL_MISMATCH')

    expect(assertOpenMatchJoinAllowed({
      userGender: 'MALE',
      courtAudience: 'MIXED',
      userSkillRating: 4,
      minLevel: 3,
      maxLevel: 5,
      activeJoinedCount: 4,
      maxPlayers: 4,
      status: 'OPEN',
    })).toBe('OPEN_MATCH_FULL')
  })

  it('allows a player of any gender to join a men- or women-designated court', () => {
    for (const [userGender, courtAudience] of [
      ['MALE', 'WOMEN'],
      ['FEMALE', 'MEN'],
      [null, 'WOMEN'],
    ] as const) {
      expect(assertOpenMatchJoinAllowed({
        userGender,
        courtAudience,
        userSkillRating: 4,
        minLevel: 3,
        maxLevel: 5,
        activeJoinedCount: 1,
        maxPlayers: 4,
        status: 'OPEN',
      })).toBeNull()
    }
  })

  it('parses club allowlist and gates by slug or id', () => {
    expect(parseOpenMatchClubAllowlist({})).toEqual([])
    expect(parseOpenMatchClubAllowlist({ OPEN_MATCH_CLUB_ALLOWLIST: ' iust-tennis , club-2 ' }))
      .toEqual(['iust-tennis', 'club-2'])
    expect(isOpenMatchClubAllowlistActive([])).toBe(false)
    expect(isOpenMatchClubAllowlistActive(['a'])).toBe(true)
    const club = { id: 'cm123', slug: 'iust-tennis' }
    expect(isClubOnOpenMatchAllowlist(club, [])).toBe(true)
    expect(isClubOnOpenMatchAllowlist(club, ['other'])).toBe(false)
    expect(isClubOnOpenMatchAllowlist(club, ['iust-tennis'])).toBe(true)
    expect(isClubOnOpenMatchAllowlist(club, ['IUST-TENNIS'])).toBe(true)
    expect(isClubOnOpenMatchAllowlist(club, ['cm123'])).toBe(true)
  })

  it('defaults fill cutoff to 24h with env floor', () => {
    expect(openMatchFillCutoffMinutes({})).toBe(DEFAULT_OPEN_MATCH_FILL_CUTOFF_MINUTES)
    expect(openMatchFillCutoffMinutes({ OPEN_MATCH_FILL_CUTOFF_MINUTES: '90' })).toBe(90)
    expect(openMatchFillCutoffMinutes({ OPEN_MATCH_FILL_CUTOFF_MINUTES: '15' })).toBe(
      DEFAULT_OPEN_MATCH_FILL_CUTOFF_MINUTES,
    )
    expect(MIN_OPEN_MATCH_FILL_CUTOFF_MINUTES).toBe(60)
  })

  it('computes fill cutoff by payment mode (Tehran)', () => {
    const start = new Date('2026-12-01T18:00:00+03:30')
    const splitAt = computeOpenMatchFillCutoffAt('2026-12-01', '18:00', 'SPLIT_ONLINE')
    expect(splitAt.getTime()).toBe(start.getTime() - DEFAULT_OPEN_MATCH_FILL_CUTOFF_MINUTES * 60_000)

    const hostAt = computeOpenMatchFillCutoffAt('2026-12-01', '18:00', 'HOST_PAYS')
    expect(hostAt.getTime()).toBe(start.getTime() - DEFAULT_OPEN_MATCH_HOST_FILL_CUTOFF_MINUTES * 60_000)
    expect(openMatchFillCutoffMinutesForMode('HOST_PAYS')).toBe(DEFAULT_OPEN_MATCH_HOST_FILL_CUTOFF_MINUTES)
    expect(openMatchFillCutoffMinutesForMode('SPLIT_ONLINE', {})).toBe(DEFAULT_OPEN_MATCH_FILL_CUTOFF_MINUTES)
  })

  it('blocks create when fill cutoff is already past (both modes)', () => {
    const slotDate = '2026-12-10'
    const startTime = '18:00'
    const start = new Date(`${slotDate}T${startTime}:00+03:30`)
    const tooLateForSplit = new Date(start.getTime() - 12 * 60 * 60_000)
    expect(assertOpenMatchFillCutoffAllowsCreate({
      slotDate,
      startTime,
      paymentMode: 'SPLIT_ONLINE',
      now: tooLateForSplit,
    })).toBe('OPEN_MATCH_SLOT_TOO_CLOSE_FOR_SPLIT')

    const ok = new Date(start.getTime() - 48 * 60 * 60_000)
    expect(assertOpenMatchFillCutoffAllowsCreate({
      slotDate,
      startTime,
      paymentMode: 'SPLIT_ONLINE',
      now: ok,
    })).toBeNull()

    const tooLateForHost = new Date(start.getTime() - 30 * 60_000)
    expect(assertOpenMatchFillCutoffAllowsCreate({
      slotDate,
      startTime,
      paymentMode: 'HOST_PAYS',
      now: tooLateForHost,
    })).toBe('OPEN_MATCH_SLOT_TOO_CLOSE')
  })

  it('keeps SPLIT_ONLINE off unless env flag is true', () => {
    expect(isOpenMatchSplitEnabled({ env: {} })).toBe(false)
    expect(isOpenMatchSplitEnabled({ env: { OPEN_MATCH_SPLIT_ENABLED: 'true' } })).toBe(true)
    expect(isOpenMatchSplitEnabled({ env: { NUXT_PUBLIC_OPEN_MATCH_SPLIT_ENABLED: 'true' } })).toBe(true)
    expect(isOpenMatchSplitEnabled({ enabled: false, env: { OPEN_MATCH_SPLIT_ENABLED: 'true' } })).toBe(false)
  })

  it('assigns host seat-0 share and joiner seats that sum to slot total', () => {
    const total = 600_001
    const maxPlayers = 4
    const shares = Array.from({ length: maxPlayers }, (_, i) =>
      computeShareForParticipant(total, maxPlayers, i),
    )
    expect(shares[0]).toBe(150_001)
    expect(shares.reduce((a, b) => a + b, 0)).toBe(total)
  })

  it('picks lowest free seat from remaining share amounts', () => {
    expect(nextOpenMatchSeatIndex(600_001, 4, [150_001])).toBe(1)
    expect(nextOpenMatchSeatIndex(600_000, 4, [150_000, 150_000])).toBe(2)
    // Host seat0 + seat1 taken → next free is seat 2.
    expect(nextOpenMatchSeatIndex(600_001, 4, [150_001, 150_000])).toBe(2)
  })

  it('filters list compatibility for viewer level', () => {
    expect(viewerLevelCompatibleWithOpenMatch(3.5, 3, 4)).toBe(true)
    expect(viewerLevelCompatibleWithOpenMatch(5, 3, 4)).toBe(false)
    expect(viewerLevelCompatibleWithOpenMatch(null, 3, 4)).toBe(true)
  })

  it('builds a fresh rejoin idempotency key with attempt suffix', () => {
    const base = openMatchJoinIdempotencyKey('om', 'user', 'part')
    const attempt = openMatchJoinIdempotencyKey('om', 'user', 'part', 'abc123')
    expect(base).toBe('open-match:om:user:part')
    expect(attempt).toBe('open-match:om:user:part:abc123')
    expect(attempt).not.toBe(base)
  })

  it('uses a stable club settlement idempotency key per match', () => {
    expect(openMatchSettlementIdempotencyKey('om-99')).toBe('open-match-settle:om-99')
  })
})
