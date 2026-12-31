/** Slide inbox-session cookie on authenticated API calls (keeps PWA / iOS logins across process kills). */
export default defineEventHandler(async (event) => {
  const path = event.path || ''
  if (!path.startsWith('/api/')) return
  await touchSlidingUserSession(event)
})