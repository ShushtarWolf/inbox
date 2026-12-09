import { describe, expect, it } from 'vitest'
import {
  buildClubListOnlyCredentials,
  isListOnlyClubHiddenFromPublic,
  isListOnlyClubPublished,
  normalizeClubListingKey,
  parseClubListOnlyCredentials,
  parseSportSlugFromFa,
  withListOnlyPublishedFlag,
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

  it('treats list-only as hidden until published', () => {
    const json = buildClubListOnlyCredentials({
      sportSlug: 'padel',
      province: 'تهران',
      source: 'test',
    })
    expect(isListOnlyClubPublished(json)).toBe(false)
    expect(isListOnlyClubHiddenFromPublic({ credentialsJson: json })).toBe(true)
    const published = withListOnlyPublishedFlag(json, true)
    expect(isListOnlyClubPublished(published)).toBe(true)
    expect(isListOnlyClubHiddenFromPublic({ credentialsJson: published })).toBe(false)
  })
})