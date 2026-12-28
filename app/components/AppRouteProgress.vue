<script setup lang="ts">
const isNavigating = ref(false)
const router = useRouter()

router.beforeEach((to, from) => {
  // Skip initial hydration — content is already painted; holding would only delay it.
  if (!from.matched.length) return
  isNavigating.value = true
})

router.afterEach(() => {
  void nextTick(() => {
    isNavigating.value = false
  })
})

router.onError(() => {
  void nextTick(() => {
    isNavigating.value = false
  })
})

const showRouteLoading = useHeldPending(isNavigating)
</script>

<template>
  <div v-if="showRouteLoading" class="venus-route-progress" aria-hidden="true">
    <div class="venus-route-progress-bar" />
  </div>
  <div
    v-if="showRouteLoading"
    class="inbox-route-loading-scrim pointer-events-none fixed inset-0 z-[99] flex items-center justify-center bg-brand-cream/55"
    role="presentation"
  >
    <AppVenusSpinner size="lg" compact class="inbox-route-loading-spinner" />
  </div>
</template>
