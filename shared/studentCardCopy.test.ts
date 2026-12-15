import { describe, expect, it } from 'vitest'
import {
  PILOT_CLUB_SLUG,
  studentCardDocumentTitleFa,
  studentCardImageLabelFa,
} from './studentCardCopy.ts'

describe('studentCardCopy', () => {
  it('uses IUST-specific wording for the pilot club slug', () => {
    expect(studentCardDocumentTitleFa({ slug: PILOT_CLUB_SLUG })).toBe(
      'کارت دانشجویی دانشگاه علم و صنعت',
    )
    expect(studentCardImageLabelFa({ slug: PILOT_CLUB_SLUG })).toBe(
      'تصویر کارت دانشجویی دانشگاه علم و صنعت',
    )
  })

  it('keeps generic wording for other clubs', () => {
    expect(studentCardDocumentTitleFa({ slug: 'padel-zone-tehran' })).toBe('کارت دانشجویی')
    expect(studentCardImageLabelFa({ slug: 'other-club' })).toBe('تصویر کارت دانشجویی')
  })
})