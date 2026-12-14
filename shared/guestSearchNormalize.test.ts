import { describe, expect, it } from 'vitest'
import {
  guestSearchDbContainsNeedles,
  guestSearchPhoneContainsNeedles,
  guestSearchPhoneExactHint,
  guestSearchTextIncludes,
  normalizeGuestSearchComparableText,
  normalizeGuestSearchPhoneQuery,
} from './guestSearchNormalize.ts'

describe('normalizeGuestSearchComparableText', () => {
  it('folds Arabic ي/ك to Persian ی/ک', () => {
    expect(normalizeGuestSearchComparableText('علي')).toBe(normalizeGuestSearchComparableText('علی'))
    expect(normalizeGuestSearchComparableText('كريم')).toBe(normalizeGuestSearchComparableText('کریم'))
  })

  it('strips ZWNJ and collapses spaces', () => {
    expect(normalizeGuestSearchComparableText('مریم‌کریمی')).toBe(
      normalizeGuestSearchComparableText('مریم کریمی'),
    )
  })

  it('folds alef and ta marbuta variants', () => {
    expect(normalizeGuestSearchComparableText('فاطمه')).toBe(
      normalizeGuestSearchComparableText('فاطمة'),
    )
    expect(normalizeGuestSearchComparableText('أحمد')).toBe(
      normalizeGuestSearchComparableText('احمد'),
    )
  })

  it('matches Latin names case-insensitively', () => {
    expect(guestSearchTextIncludes('John Smith', 'john')).toBe(true)
    expect(guestSearchTextIncludes('SARA', 'sara')).toBe(true)
  })
})

describe('guestSearchDbContainsNeedles', () => {
  it('emits Persian and Arabic glyph variants for Prisma contains', () => {
    const needles = guestSearchDbContainsNeedles('علي')
    expect(needles).toContain('علي')
    expect(needles.some((n) => n.includes('\u06CC'))).toBe(true)
  })
})

describe('normalizeGuestSearchPhoneQuery', () => {
  it('normalizes Persian and Arabic-Indic digits', () => {
    expect(normalizeGuestSearchPhoneQuery('۰۹۱۲۱۲۳۴۵۶۷')).toBe('09121234567')
    expect(normalizeGuestSearchPhoneQuery('٠٩١٢١٢٣٤٥٦٧')).toBe('09121234567')
  })

  it('strips spaces and handles 0098 / +98 / 98 prefixes', () => {
    expect(normalizeGuestSearchPhoneQuery('0098 912 123 4567')).toBe('09121234567')
    expect(normalizeGuestSearchPhoneQuery('+98 912 123 4567')).toBe('09121234567')
    expect(guestSearchPhoneExactHint('00989121234567')).toBe('09121234567')
  })
})

describe('guestSearchPhoneContainsNeedles', () => {
  it('includes partial and international storage forms', () => {
    const needles = guestSearchPhoneContainsNeedles('۰۹۱۲۱۲')
    expect(needles).toContain('091212')
    const full = guestSearchPhoneContainsNeedles('00989121234567')
    expect(full).toContain('09121234567')
    expect(full).toContain('9121234567')
    expect(full.some((n) => n.startsWith('98'))).toBe(true)
  })
})