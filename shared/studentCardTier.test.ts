import { describe, expect, it } from 'vitest'
import {
  defaultStudentProgramTitleFa,
  sortStudentDiscountPrograms,
  studentCardTierLabelFa,
} from './studentCardTier'

describe('studentCardTier copy', () => {
  it('labels club university tier with club name', () => {
    expect(defaultStudentProgramTitleFa('CLUB_UNIVERSITY', 'دانشگاه علم و صنعت')).toBe(
      'کارت دانشجویی دانشگاه علم و صنعت',
    )
    expect(studentCardTierLabelFa('OTHER_UNIVERSITIES', 'x')).toBe('کارت دانشجویی سایر دانشگاه‌ها')
  })

  it('sorts club tier before other universities', () => {
    const sorted = sortStudentDiscountPrograms([
      { id: 'b', studentCardTier: 'OTHER_UNIVERSITIES' as const },
      { id: 'a', studentCardTier: 'CLUB_UNIVERSITY' as const },
    ])
    expect(sorted.map((r) => r.id)).toEqual(['a', 'b'])
  })
})