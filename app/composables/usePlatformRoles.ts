import { staffCanAccessOwnerDesk } from '#shared/ownerDeskAccess.ts'
import { ownerHasActiveClub, pickOwnerMembershipForDeskUi } from '#shared/ownerClubSelection.ts'
import {
  canAddRole,
  hasRole,
  isPlatformRole,
  LAST_PLATFORM_ROLE_COOKIE,
  userRoles,
  type PlatformRole,
} from '#shared/roles.ts'
import { fallbackPathWithoutListedOwnerClub } from '#shared/ownerPanelAccess.ts'
import { roleDashboardPath } from '#shared/returnTo.ts'

/**
 * Client helpers for multi-role picker / switcher.
 * Last chosen role is stored in a shared cookie so the next OTP/password login
 * can skip the picker when that role is still held.
 */
export function usePlatformRoles() {
  const { user, fetch } = useAuth()
  const { pilotNoCoach } = usePilotFlags()
  const lastRole = useCookie<string | null>(LAST_PLATFORM_ROLE_COOKIE, {
    sameSite: 'lax',
    maxAge: 60 * 60 * 24 * 365,
  })
  const selectedClubId = useCookie<string | null>('owner_club_id', { sameSite: 'lax' })

  const rolesUser = computed(() => {
    const session = user.value
    if (!session?.role) return null
    return {
      role: session.role,
      secondaryRole: session.secondaryRole,
      tertiaryRole: session.tertiaryRole,
    }
  })

  const heldRoles = computed(() => (rolesUser.value ? userRoles(rolesUser.value) : []))

  /** Last chosen panel if still held; otherwise session primary / first held role. */
  const activeRole = computed((): PlatformRole | null => {
    if (!heldRoles.value.length) return null
    const last = lastRole.value
    if (isPlatformRole(last) && heldRoles.value.includes(last)) return last
    const primary = rolesUser.value?.role
    if (isPlatformRole(primary) && heldRoles.value.includes(primary)) return primary
    return heldRoles.value[0] ?? null
  })

  const canSwitchRole = computed(() => heldRoles.value.length >= 2)

  const coachStatus = computed(() => user.value?.coachApprovalStatus || null)

  const ownerClubStatus = computed(() => {
    const memberships = user.value?.memberships || []
    if (!memberships.length) return null
    try {
      return pickOwnerMembershipForDeskUi(memberships, selectedClubId.value).club?.status || null
    } catch {
      return null
    }
  })

  function roleCardState(role: PlatformRole): 'live' | 'pending' | 'missing' {
    const holdsPlatformRole = Boolean(rolesUser.value && hasRole(rolesUser.value, role))
    const holdsOwnerDesk = role === 'CLUB_ADMIN' && staffCanAccessOwnerDesk(user.value?.memberships)
    if (role === 'CLUB_ADMIN' && !staffCanAccessOwnerDesk(user.value?.memberships)) return 'missing'
    if (!holdsPlatformRole && !holdsOwnerDesk) return 'missing'
    if (role === 'COACH') {
      if (coachStatus.value === 'PENDING' || coachStatus.value === 'REJECTED') return 'pending'
      return 'live'
    }
    if (role === 'CLUB_ADMIN') {
      const memberships = user.value?.memberships || []
      if (ownerHasActiveClub(memberships)) return 'live'
      if (ownerClubStatus.value === 'PENDING' || ownerClubStatus.value === 'SUSPENDED') return 'pending'
      return 'live'
    }
    return 'live'
  }

  function pathForRole(role: PlatformRole) {
    if (roleCardState(role) === 'missing' && rolesUser.value) {
      return fallbackPathWithoutListedOwnerClub(rolesUser.value)
    }
    if (role === 'COACH' && roleCardState(role) === 'pending') return '/coach/pending'
    if (role === 'CLUB_ADMIN' && roleCardState(role) === 'pending') return '/owner/pending'
    return roleDashboardPath(role)
  }

  const localePath = useLocalePath()

  /**
   * Public chrome name/avatar target (phone + desktop).
   * Coaches land on schedule (تقویم/برنامه); other roles use their dashboard entry.
   * Multi-role users without a remembered panel go to the role picker.
   */
  function publicEntryForRole(role: PlatformRole) {
    if (role === 'COACH' && roleCardState(role) === 'live') return '/coach/schedule'
    return pathForRole(role)
  }

  const signedInHomePath = computed(() => {
    if (!user.value) return localePath('/')
    if (heldRoles.value.length >= 2) {
      const last = lastRole.value
      if (isPlatformRole(last) && heldRoles.value.includes(last)) {
        return localePath(publicEntryForRole(last as PlatformRole))
      }
      return localePath('/choose-role')
    }
    const role = activeRole.value
    if (role) return localePath(publicEntryForRole(role))
    return localePath(roleDashboardPath(user.value.role))
  })

  function rememberRole(role: PlatformRole) {
    lastRole.value = role
  }

  function canOfferCoach() {
    if (pilotNoCoach.value) return false
    if (!rolesUser.value) return true
    return canAddRole(rolesUser.value, 'COACH') && roleCardState('COACH') === 'missing'
  }

  function canOfferOwner() {
    if (!rolesUser.value) return true
    return canAddRole(rolesUser.value, 'CLUB_ADMIN') && roleCardState('CLUB_ADMIN') === 'missing'
  }

  function showNewRoleSection() {
    return canOfferCoach() || canOfferOwner()
  }

  async function chooseRole(role: PlatformRole) {
    if (!isPlatformRole(role)) return
    const canOwner = role === 'CLUB_ADMIN' && staffCanAccessOwnerDesk(user.value?.memberships)
    if (!rolesUser.value || (!hasRole(rolesUser.value, role) && !canOwner)) return
    rememberRole(role)
    await fetch()
    await navigateTo(localePath(pathForRole(role)))
  }

  return {
    user,
    fetch,
    rolesUser,
    heldRoles,
    activeRole,
    canSwitchRole,
    coachStatus,
    ownerClubStatus,
    roleCardState,
    pathForRole,
    publicEntryForRole,
    signedInHomePath,
    rememberRole,
    canOfferCoach,
    canOfferOwner,
    showNewRoleSection,
    chooseRole,
    lastRole,
  }
}
