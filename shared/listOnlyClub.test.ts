import { describe, expect, it } from 'vitest'
import {
  buildClubListOnlyCredentials,
  normalizeClubListingKey,
  parseClubListOnlyCredentials,
  parseSportSlugFromFa,
} from './listOnlyClub.ts'

describe('listOnlyClub helpers', () => {
  it('normalizes Persian name and city for idempotency', () => {
    expect(normalizeClubListingKey('آکادمی  تنیس', 'تبریز')).toBe(
      normalizeClubListingKey('آکادمی تنیس', 'تبریز'),
    )
  })

  it('maps sport fa labels', () => {
    expect(parseSportSlugFromFa('تنیس')).toBe('tennis')
    expect(parseSportSlugFromFa('پدل')).toBe('padel')
    expect(parseSportSlugFromFa('فوتبال')).toBeNull()
  })

  it('round-trips credentialsJson marker', () => {
    const json = buildClubListOnlyCredentials({
      sportSlug: 'tennis',
      province: 'آذربایجان شرقی',
      source: 'وب‌تبریز',
    })
    const parsed = parseClubListOnlyCredentials(json)
    expect(parsed?.listOnly).toBe(true)
    expect(parsed?.sportSlug).toBe('tennis')
    expect(parsed?.province).toBe('آذربایجان شرقی')
  })
})