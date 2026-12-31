import type { H3Event } from 'h3'
import { getCookie, unsealSession, updateSession } from 'h3'

/** Minimum time between session cookie re-seals (sliding renewal throttle). */
export const INBOX_SESSION_SLIDE_MIN_INTERVAL_MS = 24 * 60 * 60 * 1000

type SealedSession = Partial<{ id: string; createdAt: number; data: Record<string, unknown> }>

function inboxSessionConfig(event: H3Event) {
  return useRuntimeConfig(event).session
}

/** Unseal inbox-session when present; never mints a cookie on missing/invalid seals. */
export async function unsealInboxSessionFromRequest(
  event: H3Event,
): Promise<SealedSession | null> {
  const sessionConfig = inboxSessionConfig(event)
  if (!sessionConfig) return null

  const sessionName = sessionConfig.name || 'nuxt-session'
  const sealed = getCookie(event, sessionName)
  if (!sealed) return null

  try {
    return await unsealSession(event, sessionConfig, sealed)
  } catch {
    return null
  }
}

/** Drop-in for read-only `getUserSession` — does not create empty session cookies. */
export async function readUserSessionSafe(
  event: H3Event,
): Promise<Record<string, unknown> & { id?: string; user?: unknown }> {
  const unsealed = await unsealInboxSessionFromRequest(event)
  if (!unsealed?.id) return {}
  return { ...(unsealed.data || {}), id: unsealed.id }
}

/** Extend sliding session expiry for authenticated requests (refreshes sealed cookie + Max-Age). */
export async function touchSlidingUserSession(event: H3Event) {
  const sessionConfig = inboxSessionConfig(event)
  const maxAge = sessionConfig?.maxAge
  if (!maxAge || maxAge <= 0) return

  const sessionName = sessionConfig.name || 'nuxt-session'
  const unsealed = await unsealInboxSessionFromRequest(event)
  if (!unsealed?.id) return

  const data = unsealed.data as { user?: unknown } | undefined
  if (!data?.user) return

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