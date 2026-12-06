/**
 * Approve PENDING / re-approve REJECTED coaches.
 * Admin-only — not gated by PILOT_NO_COACH (desk may need coaches while product stays frozen).
 */
export default defineEventHandler(async (event) => {
  requireAdminSecret(event)
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid input' })
  }

  const coach = await prisma.coach.findUnique({
    where: { id },
    include: { user: { select: { id: true, name: true, email: true, phone: true } } },
  })
  if (!coach || coach.approvalStatus === 'APPROVED') {
    throw createError({ statusCode: 404, statusMessage: 'Coach application not found' })
  }

  const updated = await prisma.coach.update({
    where: { id },
    data: {
      approvalStatus: 'APPROVED',
      isBookable: true,
      approvalNote: null,
      reviewedAt: new Date(),
    },
  })

  await notifyCoachApplicationReviewed({
    outcome: 'approved',
    coachName: coach.nameFa,
    email: coach.user?.email,
    phone: coach.user?.phone,
  })

  return { id: updated.id, status: updated.approvalStatus }
})
