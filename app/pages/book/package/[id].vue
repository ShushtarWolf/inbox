<script setup lang="ts">
/**
 * Soft-land when class packages are off; otherwise load OPEN package detail for booking.
 */
import { fetchErrorMessage } from '~/composables/useFetchError'
import { bookingTrackingCode } from '#shared/bookingTrackingCode.ts'

const { t } = useI18n()
const localePath = useLocalePath()
const route = useRoute()
const { packagesEnabled } = usePilotFlags()
const { formatCurrency } = useFormatters()
const { startCheckout, onlineEnabled } = useCheckout()
const { user } = useAuth()

useSeoMeta({
  robots: 'noindex, nofollow',
})

const id = computed(() => String(route.params.id || ''))

const { data: pkg, pending, error, refresh } = await useAsyncData(
  () => `package-${id.value}`,
  () => packagesEnabled.value
    ? $fetch<{
      title: string
      price: number
      discount: number
      seatsLeft: number
    }>(`/api/packages/${id.value}`)
    : Promise.resolve(null),
  { watch: [id, packagesEnabled] },
)

const booking = ref<{ id: string; paymentStatus: string; receiptToken: string } | null>(null)
const trackingCode = computed(() => booking.value ? bookingTrackingCode(booking.value.id) : '')
const actionError = ref('')
const busy = ref(false)

async function bookSeat() {
  if (!user.value) {
    await navigateTo(localePath('/login'))
    return
  }
  if (!onlineEnabled.value) {
    actionError.value = t('booking.onlinePaymentsRequired')
    return
  }
  busy.value = true
  actionError.value = ''
  try {
    booking.value = await $fetch('/api/bookings/package', {
      method: 'POST',
      body: { packageId: id.value },
    })
  }
  catch (err: unknown) {
    actionError.value = fetchErrorMessage(err, t('booking.actionFailed'))
  }
  finally {
    busy.value = false
  }
}

async function pay(useWallet = false) {
  if (!booking.value) return
  busy.value = true
  actionError.value = ''
  try {
    const checkout = await startCheckout({ packageBookingId: booking.value.id, useWallet })
    if (checkout.intent.status === 'PAID' && booking.value.receiptToken) {
      await navigateTo(`/r/${encodeURIComponent(booking.value.receiptToken)}?payment=success`)
      return
    }
    await refresh()
  }
  catch (err: unknown) {
    actionError.value = fetchErrorMessage(err, t('booking.actionFailed'))
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="mx-auto max-w-lg space-y-4 px-4 py-4">
    <template v-if="!packagesEnabled">
      <div class="mx-auto text-right" style="max-width: 520px; margin-top: 40px; margin-bottom: 40px;">
        <h1 class="m-0 font-bold" style="font-size: 28px; margin-bottom: 10px; color: #2c2c2a;">
          {{ t('booking.packageDisabled.title') }}
        </h1>
        <p style="font-size: 13px; color: #4a4a47; margin: 6px 0 10px;">{{ t('booking.packageDisabled.body') }}</p>
        <NuxtLink
          :to="localePath('/clubs')"
          class="inline-block text-center font-bold text-white"
          style="background: #c41e1e; padding: 10px 18px; font-size: 13px; border: 1px solid #c41e1e;"
        >
          {{ t('booking.packageDisabled.cta') }}
        </NuxtLink>
      </div>
    </template>

    <AppAsyncState v-else :pending="pending" :error="error" @retry="refresh">
      <CanvaSubpageHeader to="/clubs" :title="pkg?.title || t('owner.packages')" />
      <div v-if="pkg" class="space-y-3 text-start">
        <p class="text-sm text-brand-gray-600">
          {{ formatCurrency(Math.max(0, pkg.price - (pkg.discount || 0))) }}
          · {{ t('owner.packagesPage.spotsRemaining', { count: pkg.seatsLeft }) }}
        </p>
        <p v-if="actionError" class="text-sm text-brand-error">{{ actionError }}</p>
        <button
          v-if="!booking"
          type="button"
          class="canva-cta inline-flex w-full items-center justify-center px-4 py-3 text-sm font-bold"
          style="border-radius: var(--sz-canva-radius);"
          :disabled="busy || pkg.seatsLeft <= 0"
          @click="bookSeat"
        >
          {{ t('booking.confirm') }}
        </button>
        <template v-else>
          <p class="text-sm font-bold text-brand-navy">{{ t('booking.successCourtOnline') }}</p>
          <div v-if="trackingCode" class="canva-confirm-success-code">
            <p class="text-xs font-medium text-brand-gray-600">{{ t('booking.trackingCodeLabel') }}</p>
            <b dir="ltr" class="mt-1 block text-xl font-black tabular-nums tracking-wide text-brand-navy">
              {{ t('booking.trackingCodePrefix') }}-{{ trackingCode }}
            </b>
            <small>{{ t('booking.trackingCodeHint') }}</small>
          </div>
          <p v-if="!onlineEnabled" class="text-sm text-brand-error">{{ t('booking.onlinePaymentsRequired') }}</p>
          <button
            v-if="onlineEnabled"
            type="button"
            class="canva-cta inline-flex w-full items-center justify-center px-4 py-3 text-sm font-bold"
            style="border-radius: var(--sz-canva-radius);"
            :disabled="busy"
            @click="pay(false)"
          >
            {{ t('booking.payNow') }}
          </button>
          <button
            v-if="onlineEnabled"
            type="button"
            class="canva-cta inline-flex w-full items-center justify-center px-4 py-3 text-sm font-bold"
            style="border-radius: var(--sz-canva-radius);"
            :disabled="busy"
            @click="pay(true)"
          >
            {{ t('booking.payWithWallet') }}
          </button>
        </template>
      </div>
    </AppAsyncState>
  </div>
</template>
