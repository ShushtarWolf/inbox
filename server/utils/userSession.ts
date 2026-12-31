import type { H3Event } from 'h3'
import { getCookie, unsealSession, updateSession } from 'h3'

/** Minimum time between session cookie re-seals (sliding renewal throttle). */
export const INBOX_SESSION_SLIDE_MIN_INTERVAL_MS = 24 * 60 * 60 * 1000

/** Extend sliding session expiry for authenticated requests (refreshes sealed cookie + Max-Age). */
export async function touchSlidingUserSession(event: H3Event) {
  const runtimeConfig = useRuntimeConfig(event)
  const sessionConfig = runtimeConfig.session
  const maxAge = sessionConfig?.maxAge
  if (!maxAge || maxAge <= 0) return

  const sessionName = sessionConfig.name || 'nuxt-session'
  const sealed = getCookie(event, sessionName)
  if (!sealed) return

  let unsealed: Partial<{ id: string; createdAt: number; data: Record<string, unknown> }>
  try {
    unsealed = await unsealSession(event, sessionConfig, sealed)
  } catch {
    // Invalid, tampered, or expired seal — do not mint a new session cookie.
    return
  }

  const data = unsealed.data as { user?: unknown } | undefined
  if (!data?.user || !unsealed.id) return

  const createdAt = unsealed.createdAt || 0
  if (Date.now() - createdAt < INBOX_SESSION_SLIDE_MIN_INTERVAL_MS) return

  if (!event.context.sessions) {
    event.context.sessions = Object.create(null)
  }
  const stored = {
    id: unsealed.id,
    createdAt,
    data: unsealed.data || {},
  }
  event.context.sessions[sessionName] = stored

  stored.createdAt = Date.now()
  await updateSession(event, sessionConfig)
}