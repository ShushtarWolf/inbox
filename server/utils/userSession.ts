import type { H3Event } from 'h3'
import { updateSession, useSession } from 'h3'

/** Extend sliding session expiry for authenticated requests (refreshes sealed cookie + Max-Age). */
export async function touchSlidingUserSession(event: H3Event) {
  const runtimeConfig = useRuntimeConfig(event)
  const sessionConfig = runtimeConfig.session
  const maxAge = sessionConfig?.maxAge
  if (!maxAge || maxAge <= 0) return

  const sessionName = sessionConfig.name || 'nuxt-session'
  const session = await useSession(event, sessionConfig)
  if (!session.data?.user) return

  const stored = event.context.sessions?.[sessionName]
  if (!stored?.id) return

  stored.createdAt = Date.now()
  await updateSession(event, sessionConfig)
}