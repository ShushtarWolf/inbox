/** Override nuxt-auth-utils GET (safe read — no empty inbox-session mint). */
export default defineEventHandler(async (event) => {
  const session = await readUserSessionSafe(event)
  if (Object.keys(session).length > 0) {
    await sessionHooks.callHookParallel('fetch', session, event)
  }
  const { secure, ...data } = session as { secure?: unknown }
  return data
})