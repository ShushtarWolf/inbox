const PUBLIC_COACH_BLOCKED = [
  /^\/coaches(\/|$)/,
  /^\/book\/coach(\/|$)/,
  // /book/package soft-lands on its own page (recurring reserve freeze) — not a coach route.
  /^\/register\/coach(\/|$)/,
  /^\/coach(\/|$)/,
]

function stripLocale(path: string) {
  return path.replace(/^\/en(?=\/|$)/, '') || '/'
}

export default defineNuxtRouteMiddleware((to) => {
  const { pilotNoCoach, packagesEnabled } = usePilotFlags()
  if (!pilotNoCoach.value) return

  const path = stripLocale(to.path)
  const localePath = useLocalePath()

  // Owner coaches desk stays available under pilot (club affiliation ≠ public coach product).

  // Class packages: coach create UI is allowed when PACKAGES_ENABLED even if coach marketing is frozen.
  if (packagesEnabled.value && /^\/coach\/(packages|chats|notifications)(\/|$)/.test(path)) return

  if (!PUBLIC_COACH_BLOCKED.some((re) => re.test(path))) return
  return navigateTo(localePath('/clubs'), { replace: true })
})
