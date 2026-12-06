import type { H3Event } from 'h3'
import { isPilotNoCoach } from '../../shared/pilot'

/**
 * True when coach product is off.
 * Trust process env only — OR-ing baked `runtimeConfig.public.pilotNoCoach` blocked
 * re-enable after `PILOT_NO_COACH=false` + restart when an older build had baked `true`.
 * Client nav still follows public config (redeploy / plugin sync).
 */
export function isCoachProductDisabled(_event?: H3Event) {
  return isPilotNoCoach()
}

export function assertCoachProductEnabled(event?: H3Event) {
  if (!isCoachProductDisabled(event)) return
  throw createError({
    statusCode: 404,
    statusMessage: 'Coach product is disabled in pilot mode',
  })
}

export function coachProductEnabled(event?: H3Event) {
  return !isCoachProductDisabled(event)
}
