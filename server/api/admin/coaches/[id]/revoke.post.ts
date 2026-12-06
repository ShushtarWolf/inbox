import { softRevokeCoach } from '../../../../utils/coachRevoke'

/**
 * Soft-revoke an APPROVED coach (policy A).
 * Admin-only — works while PILOT_NO_COACH is on so package desk ops can drop a coach from pickers.
 * Does not cancel existing sessions or invent wallet/settlement moves.
 */
export default defineEventHandler(async (event) => {
  requireAdminSecret(event)
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid input' })
  }
  const body = await readBody<{ note?: string }>(event)

  const result = await softRevokeCoach(id, {
    kind: 'revoke',
    note: body.note,
  })
  if (!result) {
    throw createError({ statusCode: 404, statusMessage: 'Approved coach not found' })
  }

  return { id: result.id, status: result.status, kind: result.kind }
})
