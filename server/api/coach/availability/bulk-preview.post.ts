import { previewCoachAvailabilityBulkForCoach } from '../../../utils/coachAvailabilityBulkApply'

export default defineEventHandler(async (event) => {
  assertCoachProductEnabled(event)
  const user = await requireRole(event, 'COACH')
  const coach = await prisma.coach.findUnique({ where: { userId: user.id } })
  if (!coach) throw createError({ statusCode: 404, statusMessage: 'Coach profile not found' })

  const body = await readBody(event)
  return previewCoachAvailabilityBulkForCoach(coach.id, body)
})