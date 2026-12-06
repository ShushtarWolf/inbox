import { notifyCoachApplicationReviewed } from './coachNotify'

export type SoftRevokeKind = 'reject' | 'revoke'

export type SoftRevokeResult = {
  id: string
  status: 'REJECTED'
  kind: SoftRevokeKind
  /** True when the coach was APPROVED before this call (post-approval revoke / reject). */
  wasApproved: boolean
}

/**
 * Soft-disable a coach (policy A): set REJECTED + isBookable=false, clear home clubId.
 * Does **not** cancel existing CoachSession / Booking / PackageDraft rows or touch money.
 * New discovery, desk tagging, and coach self-serve creates stay blocked via APPROVED gates.
 */
export async function softRevokeCoach(
  id: string,
  opts: { note?: string | null; kind: SoftRevokeKind },
): Promise<SoftRevokeResult | null> {
  const coach = await prisma.coach.findUnique({
    where: { id },
    include: { user: { select: { id: true, name: true, email: true, phone: true } } },
  })
  if (!coach || coach.approvalStatus === 'REJECTED') return null

  if (opts.kind === 'revoke' && coach.approvalStatus !== 'APPROVED') {
    return null
  }

  const wasApproved = coach.approvalStatus === 'APPROVED'
  const note = opts.note?.trim() || null

  const updated = await prisma.coach.update({
    where: { id },
    data: {
      approvalStatus: 'REJECTED',
      isBookable: false,
      approvalNote: note,
      reviewedAt: new Date(),
      clubId: null,
    },
  })

  const outcome = opts.kind === 'revoke' || wasApproved ? 'revoked' : 'rejected'
  await notifyCoachApplicationReviewed({
    outcome,
    coachName: coach.nameFa,
    note: updated.approvalNote,
    email: coach.user?.email,
    phone: coach.user?.phone,
  })

  return {
    id: updated.id,
    status: 'REJECTED',
    kind: opts.kind,
    wasApproved,
  }
}
