<script setup lang="ts">
import { filterOwnerMoreTilePaths, OWNER_MORE_TILE_DEFS } from '#shared/ownerMoreNav.ts'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()

const { t } = useI18n()
const localePath = useLocalePath()
const { fetch: fetchAuth, pending: authPending } = useAuth()
const refreshingForSheet = ref(false)
const { competitionsVisibleForClub, ownerStaffEnabled, packagesEnabled } = usePilotFlags()
const { activeMembership } = useActiveOwnerMembership()

const tileDefsByPath = Object.fromEntries(
  OWNER_MORE_TILE_DEFS.map((item) => [item.path, item]),
) as Record<string, (typeof OWNER_MORE_TILE_DEFS)[number]>

/** Canva More grid — Packages behind PACKAGES_ENABLED. Coaches are independent (no owner tile). */
const tiles = computed(() => {
  const membership = activeMembership.value
  const paths = filterOwnerMoreTilePaths(membership, {
    packagesEnabled: packagesEnabled.value,
    ownerStaffEnabled: ownerStaffEnabled.value,
    competitionsVisible: competitionsVisibleForClub(membership?.club?.slug),
  })
  return paths.map((path) => {
    const item = tileDefsByPath[path]!
    return {
      to: localePath(path),
      label: path === '/owner/reviews'
        ? t('owner.moreReviews')
        : path === '/owner/coaches'
          ? t('owner.moreCoaches')
          : t(item.labelKey),
      icon: item.icon,
    }
  })
})

const loadingTiles = computed(() =>
  props.open && (authPending.value || refreshingForSheet.value) && tiles.value.length === 0,
)

watch(() => props.open, async (open) => {
  if (!open) {
    refreshingForSheet.value = false
    return
  }
  refreshingForSheet.value = true
  try {
    await fetchAuth()
  } finally {
    refreshingForSheet.value = false
  }
})

function onNavigate() {
  emit('close')
}
</script>

<template>
  <AppModal :open="props.open" :title="t('owner.more')" sheet popup-redesign redesign-beige max-width-class="canva-phone-shell" @close="emit('close')">
    <div class="canva-more-sheet-body">
      <div v-if="loadingTiles" class="flex min-h-[10rem] items-center justify-center p-6">
        <AppVenusSpinner size="sm" :label="t('common.loading')" />
      </div>
      <div v-else class="canva-more-grid">
        <NuxtLink
          v-for="tile in tiles"
          :key="tile.to"
          :to="tile.to"
          class="canva-more-tile"
          @click="onNavigate"
        >
          <span class="canva-more-tile-icon">
            <AppIcon :name="tile.icon" size="sm" />
          </span>
          <span>{{ tile.label }}</span>
        </NuxtLink>
      </div>
    </div>
  </AppModal>
</template>
