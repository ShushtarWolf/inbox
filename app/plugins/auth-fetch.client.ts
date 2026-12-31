import { shouldClearClientSessionAfter401 } from '#shared/clientSessionLogout.ts'
import { isAuthProtectedPath } from '#shared/returnTo.ts'

export default defineNuxtPlugin(() => {
  if (!import.meta.client) return

  const localePath = useLocalePath()
  const { clear } = useUserSession()
  const profile = useState<unknown | null>('auth-profile', () => null)
  const ownerClubId = useCookie<string | null>('owner_club_id', { sameSite: 'lax' })
  let handlingUnauthorized = false

  /** Me probe must not recurse through the 401 interceptor below. */
  const fetchAuthMe = async () => {
    const res = await fetch('/api/auth/me', { credentials: 'include' })
    if (!res.ok) throw new Error(`auth/me ${res.status}`)
    return await res.json() as { user: unknown }
  }

  const api = $fetch.create({
    onResponseError: async (error) => {
      if (error.response?.status !== 401 || handlingUnauthorized) return

      const requestUrl = String(error.request || '')
      if (requestUrl.includes('/api/auth/me')) return

      const route = useRoute()
      if (route.path.endsWith('/login')) return

      const clearClient = await shouldClearClientSessionAfter401(fetchAuthMe)
      if (!clearClient) return

      profile.value = null
      ownerClubId.value = null
      try {
        await clear()
      } catch {
        // ignore clear failures
      }

      // Public catalog (home/clubs/book): stay on page — no session modal
      if (!isAuthProtectedPath(route.path)) return

      handlingUnauthorized = true
      try {
        await navigateTo(localePath({
          path: '/login',
          query: {
            error: 'session',
            returnTo: route.fullPath,
          },
        }))
      } finally {
        handlingUnauthorized = false
      }
    },
  })

  globalThis.$fetch = api
})
