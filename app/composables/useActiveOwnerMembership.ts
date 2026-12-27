import { pickOwnerMembershipForDeskUi } from '#shared/ownerClubSelection.ts'

/** Resolved staff row for the selected owner club (OWNER wins over COACH for same club). */
export function useActiveOwnerMembership() {
  const { user } = useAuth()
  const selectedClubId = useCookie<string | null>('owner_club_id', { sameSite: 'lax' })

  const activeMembership = computed(() => {
    const memberships = user.value?.memberships || []
    if (!memberships.length) return undefined
    try {
      return pickOwnerMembershipForDeskUi(memberships, selectedClubId.value)
    } catch {
      return undefined
    }
  })

  return { activeMembership, selectedClubId }
}