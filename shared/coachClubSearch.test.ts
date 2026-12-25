import { describe, expect, it } from 'vitest'
import { coachClubMatchesSearch, filterCoachClubOptions } from './coachClubSearch.ts'

const sample = [
  { id: '1', nameFa: 'باشگاه آبی', nameEn: 'Blue Court', city: 'کرج' },
  { id: '2', nameFa: 'مجموعه تهران', nameEn: 'Tehran Club', city: 'تهران' },
]

describe('coachClubMatchesSearch', () => {
  it('matches Persian name and city with Arabic glyph variants', () => {
    expect(coachClubMatchesSearch(sample[0]!, 'آبی')).toBe(true)
    expect(coachClubMatchesSearch(sample[0]!, 'كرج')).toBe(true)
  })

  it('matches English name', () => {
    expect(coachClubMatchesSearch(sample[1]!, 'tehran')).toBe(true)
  })
})

describe('filterCoachClubOptions', () => {
  it('returns all clubs when query is empty', () => {
    expect(filterCoachClubOptions(sample, '')).toHaveLength(2)
  })

  it('filters by city', () => {
    const out = filterCoachClubOptions(sample, 'تهران')
    expect(out.map((row) => row.id)).toEqual(['2'])
  })
})