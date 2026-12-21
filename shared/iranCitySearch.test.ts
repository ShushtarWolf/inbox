import { describe, expect, it } from 'vitest'
import { filterIranCityValues, iranCitySearchIncludes } from './iranCitySearch.ts'

describe('iranCitySearchIncludes', () => {
  it('folds Arabic ي/ك to Persian ی/ک', () => {
    expect(iranCitySearchIncludes('تهران', 'تهران')).toBe(true)
    expect(iranCitySearchIncludes('تهران', 'تهران'.replace('ی', 'ي'))).toBe(true)
    expect(iranCitySearchIncludes('کرج', 'كرج')).toBe(true)
  })

  it('ignores spaces between words', () => {
    expect(iranCitySearchIncludes('بندر عباس', 'بندرعباس')).toBe(true)
    expect(iranCitySearchIncludes('بندر عباس', 'بندر عباس')).toBe(true)
  })

  it('filters the full list', () => {
    const hits = filterIranCityValues('تهران', 20)
    expect(hits.some((c) => c === 'تهران')).toBe(true)
    const karaj = filterIranCityValues('کرج', 10)
    expect(karaj[0]).toBe('کرج')
  })
})