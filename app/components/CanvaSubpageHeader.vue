<script setup lang="ts">
/**
 * Secondary-page escape chrome for athlete/owner phone shells (CRM pattern).
 * Bottom nav alone is not enough when the page is not a primary tab.
 * LOCKED: logo mark + logotype → home (RIGHT in RTL); back sits in that
 * same start cluster (match CanvaPublicChrome), not as a lonely LEFT action.
 */
const props = defineProps<{
  /** Locale path, optionally with query (`/owner/calendar?more=1`). */
  to: string
  title?: string
  /** Optional HTML-prototype subtitle under the page title. */
  subtitle?: string
}>()

const { t } = useI18n()
const localePath = useLocalePath()

const href = computed(() => {
  if (props.to.includes('?')) {
    const [path, qs] = props.to.split('?')
    const query = Object.fromEntries(new URLSearchParams(qs))
    return localePath({ path: path || '/', query })
  }
  return localePath(props.to)
})
</script>

<template>
  <div class="max-[430px]:space-y-1">
    <!-- LOCKED: logo + back share the RTL start cluster (see CanvaPublicChrome); never justify-between + ms-auto back. -->
    <header class="canva-subpage-chrome canva-home-chrome hidden max-[430px]:flex py-3 pt-[max(0.75rem,env(safe-area-inset-top,0px))]">
      <div class="flex min-w-0 items-center gap-2">
        <InboxBrandLockup home-link height-class="h-7" />
        <AppBackButton :to="href" />
      </div>
    </header>
    <h1
      v-if="title"
      class="text-start text-lg font-bold text-brand-navy min-[431px]:text-2xl"
    >
      {{ title }}
    </h1>
    <p
      v-if="title && subtitle"
      class="text-start text-xs leading-relaxed text-brand-gray-600 min-[431px]:text-sm"
    >
      {{ subtitle }}
    </p>
  </div>
</template>

<style scoped>
.canva-subpage-chrome :deep(.inbox-back-btn) {
  margin-inline-start: 0;
}
</style>
