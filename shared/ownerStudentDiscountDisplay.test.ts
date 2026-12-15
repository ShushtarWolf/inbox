import { describe, expect, it } from 'vitest'
import {
  ownerStudentCardRequestSummaryFa,
  ownerProgramsListPrimaryLine,
} from './ownerStudentDiscountDisplay'

describe('ownerStudentDiscountDisplay', () => {
  const fa = (n: number) => ({ 15: '۱۵', 50: '۵۰' }[n] ?? String(n))

  it('formats other-universities request line', () => {
    const line = ownerStudentCardRequestSummaryFa({
      titleFa: 'کارت دانشجویی سایر دانشگاه‌ها',
      percent: 15,
      verificationKind: 'STUDENT',
      studentCardTier: 'OTHER_UNIVERSITIES',
    }, 'دانشگاه علم و صنعت', fa)
    expect(line).toBe('کارت دانشجویی — سایر دانشگاه‌ها (۱۵٪)')
  })

  it('formats club-university line with short club label', () => {
    const line = ownerStudentCardRequestSummaryFa({
      titleFa: 'کارت دانشجویی دانشگاه علم و صنعت',
      percent: 50,
      verificationKind: 'STUDENT',
      studentCardTier: 'CLUB_UNIVERSITY',
    }, 'دانشگاه علم و صنعت', fa)
    expect(line).toBe('کارت دانشجویی — علم و صنعت (۵۰٪)')
  })

  it('uses tier summary as programs list primary for student tiers', () => {
    const primary = ownerProgramsListPrimaryLine({
      titleFa: 'legacy title',
      percent: 15,
      verificationKind: 'STUDENT',
      studentCardTier: 'OTHER_UNIVERSITIES',
    }, 'دانشگاه علم و صنعت', fa)
    expect(primary).toContain('سایر دانشگاه‌ها')
    expect(primary).toContain('۱۵')
  })
})