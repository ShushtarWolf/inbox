import { describe, expect, it } from 'vitest'
import { buildGuestSearchHit } from './guestSearch.ts'
import {
  exactMobileGuestSearchPick,
  normalizeOwnerGuestSearchQuery,
  ownerGuestSearchPhoneHint,
  parseOwnerGuestSearchField,
} from './ownerGuestSearchQuery.ts'

describe('parseOwnerGuestSearchField', () => {
  it('defaults to name', () => {
    expect(parseOwnerGuestSearchField(undefined)).toBe('name')
    expect(parseOwnerGuestSearchField('')).toBe('name')
    expect(parseOwnerGuestSearchField('NAME')).toBe('name')
  })

  it('accepts family and mobile', () => {
    expect(parseOwnerGuestSearchField('family')).toBe('family')
    expect(parseOwnerGuestSearchField('Mobile')).toBe('mobile')
  })
})

describe('normalizeOwnerGuestSearchQuery', () => {
  it('converts Persian digits', () => {
    expect(normalizeOwnerGuestSearchQuery('۰۹۰۲')).toBe('0902')
  })
})

describe('ownerGuestSearchPhoneHint', () => {
  it('normalizes full Iranian mobiles', () => {
    expect(ownerGuestSearchPhoneHint('09022900854')).toBe('09022900854')
    expect(ownerGuestSearchPhoneHint('+989022900854')).toBe('09022900854')
    expect(ownerGuestSearchPhoneHint('9022900854')).toBe('09022900854')
    expect(ownerGuestSearchPhoneHint('00989022900854')).toBe('09022900854')
  })

  it('keeps partial digit runs for contains search', () => {
    expect(ownerGuestSearchPhoneHint('90229')).toBe('90229')
    expect(ownerGuestSearchPhoneHint('۰۹۰۲۲')).toBe('09022')
    expect(ownerGuestSearchPhoneHint('09')).toBe('')
  })
})

describe('exactMobileGuestSearchPick', () => {
  const guest = buildGuestSearchHit({
    guestName: 'Behnaz',
    guestFamily: 'Taabodi',
    mobile: '09022900854',
    source: 'contact',
  })

  it('returns the sole hit when normalized mobiles match', () => {
    expect(exactMobileGuestSearchPick('09022900854', [guest])).toEqual(guest)
    expect(exactMobileGuestSearchPick('+989022900854', [guest])).toEqual(guest)
  })

  it('does not pick with multiple hits or incomplete query', () => {
    expect(exactMobileGuestSearchPick('09022900854', [guest, guest])).toBeNull()
    expect(exactMobileGuestSearchPick('09022', [guest])).toBeNull()
  })
})