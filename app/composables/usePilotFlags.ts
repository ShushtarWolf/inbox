export function usePilotFlags() {
  const config = useRuntimeConfig()
  const pilotNoCoach = computed(() => Boolean(config.public.pilotNoCoach))
  const competitionsEnabled = computed(() => Boolean(config.public.competitionsEnabled))
  const ownerStaffEnabled = computed(() => Boolean(config.public.ownerStaffEnabled))
  const packagesEnabled = computed(() => Boolean(config.public.packagesEnabled))
  const recurringReserveEnabled = computed(() => Boolean(config.public.recurringReserveEnabled))
  const athleteSeasonEnabled = computed(() => Boolean(config.public.athleteSeasonEnabled))
  const openMatchEnabled = computed(() => Boolean(config.public.openMatchEnabled))
  const openMatchSplitEnabled = computed(() => Boolean(config.public.openMatchSplitEnabled))
  const openMatchFillCutoffMinutes = computed(() => {
    const n = Number(config.public.openMatchFillCutoffMinutes)
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 1440
  })
  const openMatchFillCutoffHours = computed(() => Math.max(1, Math.round(openMatchFillCutoffMinutes.value / 60)))
  const openMatchClubAllowlist = computed(() => {
    const raw = config.public.openMatchClubAllowlist
    if (Array.isArray(raw)) return raw.map(String).map((s) => s.trim()).filter(Boolean)
    return String(raw || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  })
  const competitionsPilotClubSlug = computed(() => {
    const slug = String(config.public.competitionsPilotClubSlug || '').trim()
    return slug || null
  })

  function competitionsVisibleForClub(clubSlug: string | null | undefined) {
    if (!competitionsEnabled.value) return false
    if (!competitionsPilotClubSlug.value) return true
    return Boolean(clubSlug?.trim()) && clubSlug!.trim() === competitionsPilotClubSlug.value
  }

  return {
    pilotNoCoach,
    ownerStaffEnabled,
    competitionsEnabled,
    packagesEnabled,
    recurringReserveEnabled,
    athleteSeasonEnabled,
    openMatchEnabled,
    openMatchSplitEnabled,
    openMatchFillCutoffMinutes,
    openMatchFillCutoffHours,
    openMatchClubAllowlist,
    competitionsPilotClubSlug,
    competitionsVisibleForClub,
  }
}
