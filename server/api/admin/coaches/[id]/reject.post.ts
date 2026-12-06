import { softRevokeCoach } from '../../../../utils/coachRevoke'

/**
 * Reject a PENDING application, or soft-revoke an APPROVED coach (same money-safe side effects).
 * Prefer POST …/revoke for explicit post-approval revoke in admin UI.
 * Admin-only — not gated by PILOT_NO_COACH.
 */
export default defineEventHandler(async (event) => {
  requireAdminSecret(event)
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid input' })
  }
  const body = await readBody<{ note?: string }>(event)

  const result = await softRevokeCoach(id, {
    kind: 'reject',
    note: body.note,
  })
  if (!result) {
    throw createError({ statusCode: 404, statusMessage: 'Coach application not found' })
  }

  return { id: result.id, status: result.status, kind: result.kind }
})
