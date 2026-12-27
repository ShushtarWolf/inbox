import { describe, expect, it } from 'vitest'
import { buildGuestSearchHit } from './guestSearch.ts'
import {
  dedupeGuestSearchHits,
  guestSearchHitsRepresentSameGuest,
  preferGuestSearchHit,
} from './guestSearchDedupe.ts'

describe('guestSearchDedupe', () => {
  it('merges same display name when one hit has no phone', () => {
    const withoutPhone = buildGuestSearchHit({
      guestName: 'اندیشه',
      guestFamily: 'پرتوی',
      mobile: '',
      source: 'booking',
    })
    const withPhone = buildGuestSearchHit({
      guestName: 'اندیشه',
      guestFamily: 'پرتوی',
      mobile: '09125140740',
      source: 'contact',
    })
    expect(guestSearchHitsRepresentSameGuest(withoutPhone, withPhone)).toBe(true)
    const merged = preferGuestSearchHit(withoutPhone, withPhone)
    expect(merged.mobile).toBe('09125140740')
    expect(merged.name).toBe('اندیشه پرتوی')

    const list = dedupeGuestSearchHits([withoutPhone, withPhone])
    expect(list).toHaveLength(1)
    expect(list[0]!.mobile).toBe('09125140740')
  })

  it('keeps two guests that share a name but have different phones', () => {
    const a = buildGuestSearchHit({
      guestName: 'علی',
      guestFamily: 'رضایی',
      mobile: '09121111111',
      source: 'booking',
    })
    const b = buildGuestSearchHit({
      guestName: 'علی',
      guestFamily: 'رضایی',
      mobile: '09122222222',
      source: 'booking',
    })
    expect(guestSearchHitsRepresentSameGuest(a, b)).toBe(false)
    expect(dedupeGuestSearchHits([a, b])).toHaveLength(2)
  })

  it('prefers registered user source when both have the same phone', () => {
    const booking = buildGuestSearchHit({
      guestName: 'سارا',
      guestFamily: '',
      mobile: '09123334444',
      source: 'booking',
    })
    const user = buildGuestSearchHit({
      guestName: 'سارا',
      guestFamily: 'احمدی',
      mobile: '09123334444',
      source: 'user',
    })
    const merged = preferGuestSearchHit(booking, user)
    expect(merged.source).toBe('user')
    expect(merged.guestFamily).toBe('احمدی')
  })
})