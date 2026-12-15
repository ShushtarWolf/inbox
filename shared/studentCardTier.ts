/** Student-card discount tiers (club university vs other universities). */

export const STUDENT_CARD_TIERS = ['CLUB_UNIVERSITY', 'OTHER_UNIVERSITIES'] as const
export type StudentCardTier = (typeof STUDENT_CARD_TIERS)[number]

export function isStudentCardTier(raw: unknown): raw is StudentCardTier {
  return typeof raw === 'string' && (STUDENT_CARD_TIERS as readonly string[]).includes(raw)
}

export function defaultStudentProgramTitleFa(tier: StudentCardTier, clubNameFa?: string | null): string {
  const club = String(clubNameFa || '').trim()
  if (tier === 'CLUB_UNIVERSITY') {
    return club ? `کارت دانشجویی ${club}` : 'کارت دانشجویی دانشگاه باشگاه'
  }
  return 'کارت دانشجویی سایر دانشگاه‌ها'
}

export function studentCardTierLabelFa(tier: StudentCardTier, clubNameFa?: string | null): string {
  return defaultStudentProgramTitleFa(tier, clubNameFa)
}

/** Club-university tier first; other universities second. */
export function studentCardTierSortKey(tier: StudentCardTier | null | undefined): number {
  if (tier === 'CLUB_UNIVERSITY') return 0
  if (tier === 'OTHER_UNIVERSITIES') return 1
  return 2
}

export function sortStudentDiscountPrograms<T extends { studentCardTier?: StudentCardTier | null }>(
  programs: T[],
): T[] {
  return [...programs].sort(
    (a, b) => studentCardTierSortKey(a.studentCardTier) - studentCardTierSortKey(b.studentCardTier),
  )
}