/** Athlete nav visibility for هم‌بازی when a club allowlist is configured. */
export function useOpenMatchAthleteNav() {
  const { openMatchEnabled, openMatchClubAllowlist } = usePilotFlags()

  const { data: gate, status } = useFetch<{
    enabled: boolean
    allowlistActive: boolean
    allowlist: string[]
    hasActiveAllowlistedClub: boolean
    athleteNavVisible: boolean
  }>('/api/open-matches/gate')

  const openMatchAthleteVisible = computed(() => {
    if (!openMatchEnabled.value) return false
    if (!openMatchClubAllowlist.value.length) return true
    if (gate.value) return Boolean(gate.value.athleteNavVisible)
    return false
  })

  return {
    openMatchAthleteVisible,
    openMatchGate: gate,
    openMatchGatePending: computed(() => status.value === 'pending'),
  }
}