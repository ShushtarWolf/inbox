import type { StudentCardTier } from './studentCardTier.ts'
import { studentCardTierLabelFa } from './studentCardTier.ts'

export type OwnerStudentProgramRef = {
  titleFa: string
  titleEn?: string | null
  percent: number
  verificationKind?: string | null
  studentCardTier?: StudentCardTier | null
}

/** Short tier slice for request rows: «علم و صنعت» vs «سایر دانشگاه‌ها». */
export function studentCardTierShortFa(
  tier: StudentCardTier,
  clubNameFa?: string | null,
): string {
  if (tier === 'OTHER_UNIVERSITIES') return 'سایر دانشگاه‌ها'
  const club = String(clubNameFa || '').trim()
  if (club.includes('علم و صنعت')) return 'علم و صنعت'
  return club || 'دانشگاه باشگاه'
}

/** Owner request / list: «کارت دانشجویی — سایر دانشگاه‌ها (۱۵٪)». Pass digits via formatNumber in UI when needed. */
export function ownerStudentCardRequestSummaryFa(
  program: OwnerStudentProgramRef,
  clubNameFa?: string | null,
  formatPercent?: (n: number) => string,
): string {
  const pct = formatPercent ? formatPercent(program.percent) : String(program.percent)
  if (program.verificationKind === 'STUDENT' && program.studentCardTier) {
    const tier = studentCardTierShortFa(program.studentCardTier, clubNameFa)
    return `کارت دانشجویی — ${tier} (${pct}٪)`
  }
  const title = program.titleFa?.trim() || 'طرح تخفیف'
  return `${title} (${pct}٪)`
}

export function ownerProgramsListPrimaryLine(
  row: OwnerStudentProgramRef,
  clubNameFa?: string | null,
  formatPercent?: (n: number) => string,
): string {
  if (row.verificationKind === 'STUDENT' && row.studentCardTier) {
    return ownerStudentCardRequestSummaryFa(row, clubNameFa, formatPercent)
  }
  return row.titleFa
}