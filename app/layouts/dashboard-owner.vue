<script setup lang="ts">
import type { NavItem } from '#shared/nav.ts'
import {
  filterOwnerDesktopNavPaths,
  filterOwnerPrimaryNavPaths,
  ownerNavDefsForPaths,
  type OwnerNavFlags,
} from '#shared/ownerMoreNav.ts'
import { pickDefaultOwnerClubId } from '#shared/ownerClubSelection.ts'
import { scheduleModalBodyLockReconcile } from '~/utils/modalBodyLock.ts'

const { activeMembership } = useActiveOwnerMembership()

const { t } = useI18n()
const localePath = useLocalePath()
const route = useRoute()
const router = useRouter()
const { user, fetch: fetchAuth } = useAuth()
const { competitionsVisibleForClub, ownerStaffEnabled, packagesEnabled } = usePilotFlags()
const selectedClubId = useCookie<string | null>('owner_club_id', { sameSite: 'lax' })
const ownerClubVersion = ref(0)
const moreOpen = ref(false)

provide('ownerClubVersion', ownerClubVersion)
provide('ownerMoreOpen', moreOpen)

const ownerNavFlags = computed((): OwnerNavFlags => ({
  packagesEnabled: packagesEnabled.value,
  ownerStaffEnabled: ownerStaffEnabled.value,
  competitionsVisible: competitionsVisibleForClub(activeMembership.value?.club?.slug),
}))

function navItemsFromPaths(paths: string[]): NavItem[] {
  return ownerNavDefsForPaths(paths).map((item) => ({
    to: localePath(item.path),
    label: t(item.labelKey),
    icon: item.icon,
  }))
}

/** Primary Canva bottom-nav tabs. «بیشتر» opens a sheet grid (not /owner hub). */
const bottomNav = computed((): NavItem[] => {
  const paths = filterOwnerPrimaryNavPaths(activeMembership.value, ownerNavFlags.value)
  const items: NavItem[] = navItemsFromPaths(paths)
  items.push({
    to: '#more',
    label: t('owner.more'),
    icon: 'more_horiz',
    action: () => { moreOpen.value = true },
  })
  return items
})

const sideNav = computed((): NavItem[] => {
  const paths = filterOwnerDesktopNavPaths(activeMembership.value, ownerNavFlags.value)
  return navItemsFromPaths(paths)
})

const memberships = computed(() => user.value?.memberships || [])

/** SoT .rtop header (logo + club pill). Pilot: staff only; widen as pages are verified. */
// SoT dash('owner',…) renders the same .rtop (logo + club pill) on every owner page
const sotHeader = computed(() => route.path.includes('/owner'))

/** Club switcher white card must not sit above photo-hero pages (Canva). */
const showLayoutClubSwitcher = computed(
  () => memberships.value.length > 1
    && !route.path.includes('/owner/calendar')
    && !route.path.includes('/owner/finance'),
)

watchEffect(() => {
  if (!memberships.value.length) return
  const next = pickDefaultOwnerClubId(memberships.value, selectedClubId.value)
  if (!selectedClubId.value && next) {
    selectedClubId.value = next
  } else if (selectedClubId.value && !memberships.value.some((m) => m.club.id === selectedClubId.value) && next) {
    selectedClubId.value = next
  }
})

watch(selectedClubId, () => {
  ownerClubVersion.value += 1
})

watch(() => route.query.more, (value) => {
  if (value === '1' || value === 'true') moreOpen.value = true
}, { immediate: true })

watch(moreOpen, (open) => {
  if (open) void fetchAuth()
})

function closeMore() {
  moreOpen.value = false
  if (route.query.more) {
    const query = { ...route.query }
    delete query.more
    router.replace({ path: route.path, query })
  }
}

useOwnerMembershipRefresh()
onMounted(() => {
  fetchAuth()
  scheduleModalBodyLockReconcile()
})

const activeClubStatus = computed(() => activeMembership.value?.club?.status || null)
const showPendingBanner = computed(() => {
  const path = route.path
  if (path.includes('/owner/pending')) return false
  return activeClubStatus.value === 'PENDING' || activeClubStatus.value === 'SUSPENDED'
})
</script>

<template>
  <DashboardShell
    class="owner-shell"
    :title="t('auth.chooseRole.CLUB_ADMIN.title')"
    :items="bottomNav"
    :side-items="sideNav"
    :wide="true"
    :dark-nav="false"
    hide-mobile-header
    phone-shell
    use-account-drawer
    sot-side
    :sot-header="sotHeader"
  >
    <div
      v-if="showPendingBanner"
      class="mx-4 mt-3 border border-amber-200 bg-amber-50 px-3 py-2 text-start text-xs font-bold text-amber-950"
      style="border-radius: 2px;"
    >
      <NuxtLink :to="localePath('/owner/pending')" class="underline">
        {{ activeClubStatus === 'SUSPENDED' ? t('owner.pendingBannerRejected') : t('owner.pendingBanner') }}
      </NuxtLink>
    </div>
    <OwnerClubSwitcher v-if="showLayoutClubSwitcher" class="canva-club-switcher" />
    <slot />
    <OwnerMoreSheet :open="moreOpen" @close="closeMore" />
  </DashboardShell>
</template>