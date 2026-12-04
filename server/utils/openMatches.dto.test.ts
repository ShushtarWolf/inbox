import { describe, expect, it } from 'vitest'
import { courtAudienceBlockReason, parseCourtAudience } from '#shared/courtAudience.ts'
import { parseGender } from '#shared/gender.ts'

/** Safe list/detail club/court projection (no sheba/owner/commission). */
function toSafeOpenMatchClubCourt(raw: {
  club: Record<string, unknown>
  court: Record<string, unknown>
}) {
  return {
    club: {
      id: raw.club.id,
      slug: raw.club.slug,
      nameFa: raw.club.nameFa,
      nameEn: raw.club.nameEn,
      city: raw.club.city,
    },
    court: {
      id: raw.court.id,
      nameFa: raw.court.nameFa,
      nameEn: raw.court.nameEn,
      audience: raw.court.audience,
    },
  }
}

function audienceAllowsViewer(courtAudience: string, viewerGender: string | null | undefined) {
  const audience = parseCourtAudience(courtAudience)
  return !courtAudienceBlockReason(audience, parseGender(viewerGender))
}

function opponentOnRoster(
  participants: Array<{ userId: string }>,
  userId: string,
  opponentUserId?: string,
) {
  if (!opponentUserId) return true
  if (opponentUserId === userId) return false
  return participants.some((p) => p.userId === opponentUserId)
}

describe('open-match safe DTOs / audience / opponent', () => {
  it('strips owner/sheba/commission fields from club projection', () => {
    const safe = toSafeOpenMatchClubCourt({
      club: {
        id: 'c1',
        slug: 'club',
        nameFa: 'باشگاه',
        nameEn: 'Club',
        city: 'Tehran',
        sheba: 'IR00',
        ownerPhone: '0912',
        commissionBps: 500,
      },
      court: {
        id: 'ct1',
        nameFa: 'زمین',
        nameEn: 'Court',
        audience: 'MIXED',
        secret: 'nope',
      },
    })
    expect(safe.club).not.toHaveProperty('sheba')
    expect(safe.club).not.toHaveProperty('ownerPhone')
    expect(safe.club).not.toHaveProperty('commissionBps')
    expect(safe.court).not.toHaveProperty('secret')
  })

  it('keeps court audience informational (gender never blocks browse)', () => {
    // Product policy: courtAudienceBlockReason always null — tags are display-only.
    expect(audienceAllowsViewer('MEN', 'MALE')).toBe(true)
    expect(audienceAllowsViewer('MEN', 'FEMALE')).toBe(true)
    expect(audienceAllowsViewer('WOMEN', 'FEMALE')).toBe(true)
    expect(audienceAllowsViewer('MIXED', 'FEMALE')).toBe(true)
  })

  it('rejects opponents not on the roster', () => {
    const roster = [{ userId: 'a' }, { userId: 'b' }]
    expect(opponentOnRoster(roster, 'a', 'b')).toBe(true)
    expect(opponentOnRoster(roster, 'a', 'c')).toBe(false)
    expect(opponentOnRoster(roster, 'a', 'a')).toBe(false)
  })
})
