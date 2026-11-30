import { describe, expect, it } from 'vitest'
import {
  courtAudienceAllowsGender,
  courtAudienceBlockReason,
  courtAudienceDisplayKey,
  courtAudienceShowsTag,
  courtAudienceToSelection,
  firstAudienceBlockForCourtIds,
  parseCourtAudience,
  restrictedAudiencesInBasket,
  selectionToCourtAudience,
} from './courtAudience.ts'

describe('parseCourtAudience', () => {
  it('accepts enum and FA aliases', () => {
    expect(parseCourtAudience('WOMEN')).toBe('WOMEN')
    expect(parseCourtAudience('بانوان')).toBe('WOMEN')
    expect(parseCourtAudience('آقایان')).toBe('MEN')
    expect(parseCourtAudience('خانوادگی')).toBe('FAMILY')
    expect(parseCourtAudience('OPEN')).toBe('MIXED')
    expect(parseCourtAudience('PUBLIC')).toBe('MIXED')
    expect(parseCourtAudience('عمومی')).toBe('MIXED')
    expect(parseCourtAudience('nope')).toBeNull()
  })
})

describe('courtAudience selection mapping', () => {
  it('round-trips men / women / both', () => {
    expect(courtAudienceToSelection('MEN')).toEqual({ men: true, women: false })
    expect(courtAudienceToSelection('WOMEN')).toEqual({ men: false, women: true })
    expect(courtAudienceToSelection('MIXED')).toEqual({ men: true, women: true })
    expect(courtAudienceToSelection('FAMILY')).toEqual({ men: true, women: true })

    expect(selectionToCourtAudience({ men: true, women: false })).toBe('MEN')
    expect(selectionToCourtAudience({ men: false, women: true })).toBe('WOMEN')
    expect(selectionToCourtAudience({ men: true, women: true })).toBe('MIXED')
    expect(selectionToCourtAudience({ men: false, women: false })).toBeNull()
  })

  it('maps display keys for chips', () => {
    expect(courtAudienceDisplayKey('MEN')).toBe('MEN')
    expect(courtAudienceDisplayKey('WOMEN')).toBe('WOMEN')
    expect(courtAudienceDisplayKey('MIXED')).toBe('MEN_AND_WOMEN')
    expect(courtAudienceDisplayKey('FAMILY')).toBe('MEN_AND_WOMEN')
  })
})

describe('courtAudienceAllowsGender', () => {
  it('allows either gender, or an unspecified gender, for every court audience', () => {
    for (const audience of ['MIXED', 'FAMILY', 'MEN', 'WOMEN'] as const) {
      expect(courtAudienceAllowsGender(audience, 'MALE')).toBe(true)
      expect(courtAudienceAllowsGender(audience, 'FEMALE')).toBe(true)
      expect(courtAudienceAllowsGender(audience, null)).toBe(true)
    }
  })
})

describe('courtAudienceBlockReason / showsTag', () => {
  it('never blocks reservations and keeps audience tags available for warnings', () => {
    expect(courtAudienceBlockReason('WOMEN', 'MALE')).toBeNull()
    expect(courtAudienceBlockReason('MEN', 'FEMALE')).toBeNull()
    expect(courtAudienceBlockReason('MEN', null)).toBeNull()
    expect(courtAudienceBlockReason('FAMILY', 'MALE')).toBeNull()
    expect(courtAudienceShowsTag('MIXED')).toBe(true)
    expect(courtAudienceShowsTag('WOMEN')).toBe(true)
  })
})

describe('basket audience helpers', () => {
  const audiences: Record<string, 'MIXED' | 'MEN' | 'WOMEN'> = {
    mixed: 'MIXED',
    men: 'MEN',
    women: 'WOMEN',
  }
  const lookup = (id: string) => audiences[id]

  it('allows a male booker when the basket spans mixed + women courts', () => {
    expect(
      firstAudienceBlockForCourtIds(['mixed', 'women'], lookup, 'MALE'),
    ).toBeNull()
  })

  it('allows a female booker on a men-only basket', () => {
    expect(
      firstAudienceBlockForCourtIds(['men'], lookup, 'FEMALE'),
    ).toBeNull()
  })

  it('lists restricted policies for confirm copy', () => {
    expect(restrictedAudiencesInBasket(['mixed', 'women', 'men'], lookup).sort()).toEqual([
      'MEN',
      'WOMEN',
    ])
    expect(restrictedAudiencesInBasket(['mixed'], lookup)).toEqual([])
  })
})
