<script setup lang="ts">
/**
 * Shared public phone chrome: inboxs logo (always → home) + login / signed-in shortcut.
 * Optional backTo keeps funnel pages escapable without relying only on bottom nav.
 */
const props = withDefaults(defineProps<{
  /** Locale path or path+query for back (e.g. `/clubs` or `/clubs/foo`). */
  backTo?: string
  /** Hide multi-role switcher (club detail keeps role change in account chrome). */
  hideRoleSwitch?: boolean
}>(), {
  hideRoleSwitch: false,
})

const { t } = useI18n()
const localePath = useLocalePath()
const { user, fetch: fetchAuth, firstName } = useAuth()
const { openGate } = useAuthFlow()
const { smsLive } = useSmsCapability()
const { activeRole, canSwitchRole, signedInHomePath } = usePlatformRoles()

const firstNameOrGuest = computed(() => firstName.value || t('home.guestName'))

const activeRoleLabel = computed(() => {
  const role = activeRole.value
  if (!role) return ''
  return t(`admin.roles.${role}`)
})

const welcomeGreeting = computed(() => t('home.welcome', { name: firstNameOrGuest.value }))

const backHref = computed(() => {
  if (!props.backTo) return ''
  if (props.backTo.includes('?')) {
    const [path, qs] = props.backTo.split('?')
    const query = Object.fromEntries(new URLSearchParams(qs))
    return localePath({ path: path || '/', query })
  }
  return localePath(props.backTo)
})

onMounted(() => {
  if (!user.value) fetchAuth()
})
</script>

<template>
  <!-- Phone Canva chrome only (≤430). ≥431 uses AppTopBar — one login control max. -->
  <header class="canva-home-chrome hidden max-[430px]:flex">
    <div class="flex min-w-0 items-center gap-2">
      <InboxBrandLockup home-link height-class="h-7" />
      <AppBackButton v-if="backTo" :to="backHref" class="ms-2" />
    </div>
    <button
      v-if="!user"
      type="button"
      class="canva-home-login shrink-0"
      @click="openGate({ smsLive })"
    >
      {{ t('auth.loginRegister') }}
    </button>
    <div v-else class="flex max-w-[58%] shrink-0 flex-col items-stretch gap-1">
      <NuxtLink
        :to="signedInHomePath"
        class="canva-home-login canva-home-login-soft canva-home-greeting max-w-full truncate text-center"
      >
        <span class="canva-home-greeting-name">{{ welcomeGreeting }}</span>
        <span v-if="activeRoleLabel" class="canva-home-greeting-role">({{ activeRoleLabel }})</span>
      </NuxtLink>
      <NuxtLink
        v-if="canSwitchRole && !hideRoleSwitch"
        :to="localePath('/choose-role')"
        class="text-center text-[11px] font-semibold text-brand-primary"
      >
        {{ t('auth.changeRole') }}
      </NuxtLink>
    </div>
  </header>
</template>