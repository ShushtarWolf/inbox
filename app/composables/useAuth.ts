import { syncListedOwnerClubCookieValue } from '#shared/ownerPanelAccess.ts'
import { defaultAvatarUrl } from '#shared/gender.ts'
import { pickOwnerMembershipForDeskUi } from '#shared/ownerClubSelection.ts'
import { formatUserDisplayName } from '#shared/userName.ts'
import { profilePathForRole, roleDashboardPath, resolvePostLoginPath, sanitizeReturnTo, buildReturnTo } from '#shared/returnTo.ts'

export { roleDashboardPath, profilePathForRole, resolvePostLoginPath, sanitizeReturnTo, buildReturnTo }

export function dashboardPathForRole(role: string, locale: 'fa' | 'en' = 'fa') {
  return roleDashboardPath(role, locale)
}

type AuthUser = {
  id: string
  email: string
  name: string
  nameFamily?: string | null
  nameEn?: string | null
  role: string
  secondaryRole?: string | null
  tertiaryRole?: string | null
  phone?: string | null
  locale?: string | null
  gender?: 'MALE' | 'FEMALE' | null
  avatarUrl?: string | null
  coachApprovalStatus?: 'PENDING' | 'APPROVED' | 'REJECTED' | null
  memberships?: Array<{
    role: string
    isPrimary: boolean
    permissionsJson?: string | null
    club: {
      id: string
      slug: string
      nameFa: string
      nameEn: string
      image?: string | null
      status?: 'PENDING' | 'ACTIVE' | 'SUSPENDED'
      _count?: { coaches?: number }
    }
  }>
}

export function useAuth() {
  const localePath = useLocalePath()
  const { user: sessionUser, loggedIn, fetch: refreshSession, clear, ready } = useUserSession()
  const profile = useState<AuthUser | null>('auth-profile', () => null)
  const pending = useState('auth-pending', () => false)
  const ownerClubId = useCookie('owner_club_id', { sameSite: 'lax' }) as Ref<string | null>
  type SimpleFetch = <R>(url: string, opts?: Record<string, unknown>) => Promise<R>
  const requestFetch: SimpleFetch = import.meta.server
    ? (useRequestFetch() as unknown as SimpleFetch)
    : ($fetch as unknown as SimpleFetch)

  const user = computed<AuthUser | null>(() => profile.value ?? (sessionUser.value as AuthUser | null) ?? null)

  const displayName = computed(() => {
    const current = user.value
    if (!current) return ''
    const faName = formatUserDisplayName(current.name, current.nameFamily)
    const enName = current.nameEn?.trim()
    // FA-only launch: prefer Persian name
    return faName || enName || current.email.split('@')[0] || ''
  })

  const firstName = computed(() => {
    const current = user.value
    if (!current) return ''
    if (current.nameFamily?.trim()) return current.name?.trim() || ''
    return displayName.value.split(/\s+/)[0] || ''
  })

  const initials = computed(() => {
    const parts = displayName.value.split(/\s+/).filter(Boolean)
    if (parts.length >= 2) return `${parts[0]![0] || ''}${parts[1]![0] || ''}`.toUpperCase()
    return (displayName.value[0] || '?').toUpperCase()
  })

  const avatarUrl = computed(() => {
    const raw = user.value?.avatarUrl || null
    if (!raw) return defaultAvatarUrl(user.value?.gender)
    // Collapse legacy `/uploads/uploads/…` paths written before folder prefix fix
    return raw.replace(/^\/uploads\/uploads\//, '/uploads/')
  })

  /** Active club from owner_club_id cookie (owner dashboard branding). */
  const activeOwnerClub = computed(() => {
    const list = user.value?.memberships || []
    if (!list.length) return null
    try {
      return pickOwnerMembershipForDeskUi(list, ownerClubId.value).club ?? null
    } catch {
      return null
    }
  })

  const clubAvatarUrl = computed(() => {
    const raw = activeOwnerClub.value?.image || null
    if (!raw) return null
    return raw.replace(/^\/uploads\/uploads\//, '/uploads/')
  })

  const profilePath = computed(() => {
    if (!user.value) return localePath('/login')
    return localePath(profilePathForRole(user.value.role, 'fa'))
  })

  async function fetch() {
    pending.value = true
    try {
      await refreshSession()
      const data = await requestFetch<{ user: AuthUser | null }>('/api/auth/me')
      profile.value = data.user
      const nextClubId = syncListedOwnerClubCookieValue(data.user?.memberships, ownerClubId.value)
      if (nextClubId !== ownerClubId.value) {
        ownerClubId.value = nextClubId
      }
    } catch {
      profile.value = null
    } finally {
      pending.value = false
    }
  }

  async function login(email: string, password: string, returnTo?: string) {
    const data = await requestFetch<AuthUser & { redirectTo?: string }>('/api/auth/login', {
      method: 'POST',
      body: { email, password, returnTo },
    })
    await refreshSession()
    // Login body omits memberships; hydrate full auth/me before owner desk chrome runs.
    await fetch()
    if (data.redirectTo) {
      await navigateTo(data.redirectTo)
    }
    return { ...data, ...profile.value }
  }

  async function logout(redirectTo?: string) {
    await requestFetch('/api/auth/logout', { method: 'POST' })
    profile.value = null
    ownerClubId.value = null
    await clear()
    await navigateTo(redirectTo || localePath('/'))
  }

  return {
    user,
    displayName,
    firstName,
    initials,
    avatarUrl,
    activeOwnerClub,
    clubAvatarUrl,
    profilePath,
    pending,
    fetch,
    login,
    logout,
    loggedIn,
    ready,
    dashboardPathForRole: (role: string) => dashboardPathForRole(role, 'fa'),
  }
}
