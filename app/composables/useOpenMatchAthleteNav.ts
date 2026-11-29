type OpenMatchGateResponse = {
  enabled: boolean
  allowlistActive: boolean
  allowlist: string[]
  hasActiveAllowlistedClub: boolean
  athleteNavVisible: boolean
}

/** Athlete nav visibility for هم‌بازی — server gate only (fail closed). */
export function useOpenMatchAthleteNav() {
  const { data: gate, status, error } = useFetch<OpenMatchGateResponse>('/api/open-matches/gate')

  const openMatchGatePending = computed(() => status.value === 'pending')
  const openMatchGateFailed = computed(() => status.value === 'error' || Boolean(error.value))
  const openMatchGateEnabled = computed(() => Boolean(gate.value?.enabled))

  const openMatchAthleteVisible = computed(() => {
    if (openMatchGatePending.value) return false
    if (openMatchGateFailed.value) return false
    if (!gate.value) return false
    return Boolean(gate.value.athleteNavVisible)
  })

  return {
    openMatchAthleteVisible,
    openMatchGate: gate,
    openMatchGatePending,
    openMatchGateFailed,
    openMatchGateEnabled,
  }
}