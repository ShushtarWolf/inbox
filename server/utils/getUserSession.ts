import type { H3Event } from 'h3'
import { readUserSessionSafe } from './userSession'

/**
 * Nitro auto-import override for nuxt-auth-utils `getUserSession`.
 * Read-only: never mints an empty session cookie on anonymous requests.
 */
export async function getUserSession(event: H3Event) {
  return readUserSessionSafe(event)
}