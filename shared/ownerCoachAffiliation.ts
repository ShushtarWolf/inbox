export type OwnerCoachAffiliationStatus = 'ACTIVE' | 'PENDING'

export const OWNER_COACH_OTP_PURPOSE = 'owner_coach_invite' as const

export function parseClubSessionPrice(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return null
  const n = typeof raw === 'number' ? raw : Number(String(raw).replace(/,/g, '').trim())
  if (!Number.isFinite(n) || n < 0) return null
  return Math.round(n)
}

export function affiliationStatus(active: boolean): OwnerCoachAffiliationStatus {
  return active ? 'ACTIVE' : 'PENDING'
}

/** Marketplace listing stays admin-approved; owner invite only starts club affiliation. */
export function coachInvitedApprovalStatus(): 'PENDING' {
  return 'PENDING'
}