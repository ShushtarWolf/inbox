<script setup lang="ts">
import { mustSwitchToAthletePanel } from '#shared/roles.ts'
import { bookingTrackingCode } from '#shared/bookingTrackingCode.ts'

const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const localePath = useLocalePath()
const id = route.params.id as string
const { user, fetch: fetchAuth } = useAuth()
const { activeRole, heldRoles, rememberRole } = usePlatformRoles()
const { onlineEnabled, startCheckout, canCoverWithWallet, canSplitWithWallet } = useCheckout()
const { data: walletData, refresh: refreshWallet } = useAuthedFetch<{ balance?: number }>('/api/wallet', {
  immediate: false,
  watch: false,
})
const { smsPhase, multiReady } = useSmsCapability()
const { formatCurrency, formatTimeRange, formatHours } = useFormatters()
const { today } = useLocalDate()
const { fetchErrorMessage } = useFetchError()

useSeoMeta({
  robots: 'noindex, nofollow',
})

const date = ref(typeof route.query.date === 'string' ? route.query.date : today())
const startTime = ref(typeof route.query.time === 'string' ? route.query.time : '')
const done = ref(false)
const bookedSessionId = ref('')
const bookedReceiptToken = ref('')
const bookedTrackingCode = computed(() => bookedSessionId.value ? bookingTrackingCode(bookedSessionId.value) : '')
const paying = ref(false)
const joiningWaitlist = ref(false)
const feedback = ref('')
const feedbackTone = ref<'success' | 'error'>('success')
const bookedPrice = ref<number | null>(null)
const useWalletCredit = ref(false)
const walletBalance = computed(() => Number(walletData.value?.balance || 0))
const sessionPrice = computed(() => Number(availability.value?.sessionPrice || coach.value?.sessionPrice || 0))
const walletCoversSession = computed(() => canCoverWithWallet(walletBalance.value, sessionPrice.value, 'PENDING_ONLINE'))
const walletSplitsSession = computed(() => canSplitWithWallet(walletBalance.value, sessionPrice.value, 'PENDING_ONLINE'))
const showWalletChoice = computed(() => Boolean(user.value) && onlineEnabled.value && (walletCoversSession.value || walletSplitsSession.value))
const walletChoiceLabel = computed(() => walletSplitsSession.value
  ? t('booking.payFromWalletAndGateway', {
      wallet: formatCurrency(Math.min(walletBalance.value, sessionPrice.value)),
      remainder: formatCurrency(Math.max(0, sessionPrice.value - walletBalance.value)),
    })
  : t('booking.payFromWallet'))

type CoachBookingClub = {
  slug?: string
  rescheduleWindowHours?: number | null
}

type CoachBookingDetail = {
  id: string
  nameFa?: string
  nameEn?: string
  sessionPrice?: number
  isBookable?: boolean
  availability?: Array<{ id: string }>
  club?: CoachBookingClub | null
}

type CoachAvailabilitySlot = {
  startTime: string
  endTime?: string
  available?: boolean
}

type CoachAvailability = {
  sessionPrice?: number
  slots?: CoachAvailabilitySlot[]
}

const { data: coach } = await useFetch<CoachBookingDetail>(`/api/coaches/${id}`)
const { data: availability, pending, error } = await useFetch<CoachAvailability>(`/api/coaches/${id}/availability`, {
  query: computed(() => ({ date: date.value })),
})

const coachUnavailable = computed(() => Boolean(coach.value && (coach.value.isBookable === false || !coach.value.availability?.length)))
const availableSlots = computed(() => coachUnavailable.value ? [] : availability.value?.slots || [])
const hasSelectedSlot = computed(() => !pending.value && !error.value && availableSlots.value.some(slot => slot.startTime === startTime.value))
const mustSwitchToAthlete = computed(() =>
  mustSwitchToAthletePanel(activeRole.value, heldRoles.value),
)

function switchToAthlete() {
  rememberRole('ATHLETE')
}

function selectSlot(slot: CoachAvailabilitySlot) {
  startTime.value = slot.startTime
  if (feedbackTone.value === 'error') {
    feedback.value = ''
  }
}

function slotAriaLabel(slot: CoachAvailabilitySlot) {
  const time = formatTimeRange(slot.startTime, slot.endTime)
  return startTime.value === slot.startTime
    ? t('clubs.slotAriaSelected', { time })
    : t('clubs.slotAriaFree', { time })
}

function syncBookingQuery() {
  router.replace({
    query: {
      ...route.query,
      date: date.value || undefined,
      time: startTime.value || undefined,
    },
  })
}

watch(date, () => {
  syncBookingQuery()
})

watch(startTime, () => {
  syncBookingQuery()
})

watch(
  () => Boolean(user.value),
  (loggedIn) => {
    if (loggedIn) refreshWallet()
  },
  { immediate: true },
)

function selectedAvailabilitySlot() {
  return availability.value?.slots?.find((slot: { startTime: string }) => slot.startTime === startTime.value)
    || availability.value?.slots?.[0]
}

function waitlistWindow() {
  const slot = selectedAvailabilitySlot()
  if (slot) {
    return { startTime: slot.startTime, endTime: slot.endTime }
  }
  return { startTime: '18:00', endTime: '19:00' }
}

async function confirm() {
  if (!user.value) {
    return navigateTo(localePath({
      path: '/login',
      query: { returnTo: route.fullPath },
    }))
  }
  if (!onlineEnabled.value) {
    feedbackTone.value = 'error'
    feedback.value = t('booking.onlinePaymentsRequired')
    return
  }
  if (mustSwitchToAthlete.value) return
  if (!startTime.value) {
    feedbackTone.value = 'error'
    feedback.value = t('booking.selectTime')
    return
  }
  try {
    const session = await $fetch<{ id: string; receiptToken: string }>('/api/bookings/coach', {
      method: 'POST',
      body: { coachId: id, date: date.value, startTime: startTime.value },
    })
    bookedSessionId.value = session.id
    bookedReceiptToken.value = session.receiptToken
    bookedPrice.value = availability.value?.sessionPrice || coach.value?.sessionPrice || null
    done.value = true
    feedbackTone.value = 'success'
    feedback.value = t('booking.successCoachOnline')
    // Payment required → straight to the gateway (Pay button stays as retry on stall).
    await pay(useWalletCredit.value)
  } catch (error: unknown) {
    feedbackTone.value = 'error'
    feedback.value = fetchErrorMessage(error, t('booking.actionFailed'))
  }
}

async function pay(withWallet = false) {
  if (!bookedSessionId.value || paying.value) return
  paying.value = true
  feedback.value = ''
  try {
    const useWallet = withWallet
      ? walletCoversSession.value ? true : walletSplitsSession.value ? 'partial' : false
      : false
    const checkout = await startCheckout({ coachSessionId: bookedSessionId.value, useWallet })
    if (checkout.intent.status === 'PAID') {
      feedbackTone.value = 'success'
      feedback.value = useWallet ? t('booking.walletPaidSuccess') : t('booking.paymentSuccess')
      await refreshWallet()
      if (bookedReceiptToken.value) {
        await navigateTo(`/r/${encodeURIComponent(bookedReceiptToken.value)}?payment=success`)
      }
    }
  } catch (error: unknown) {
    feedbackTone.value = 'error'
    feedback.value = fetchErrorMessage(error, t('booking.actionFailed'))
  } finally {
    paying.value = false
  }
}

async function joinWaitlist() {
  if (mustSwitchToAthlete.value) return
  joiningWaitlist.value = true
  const window = waitlistWindow()
  try {
    await $fetch('/api/waitlist', {
      method: 'POST',
      body: {
        clubSlug: coach.value?.club?.slug,
        coachId: id,
        date: date.value,
        startTime: window.startTime,
        endTime: window.endTime,
        guestName: user.value?.name,
        guestMobile: user.value?.phone,
      },
    })
    feedbackTone.value = 'success'
    feedback.value = t('booking.waitlistJoined')
  } catch (error: unknown) {
    feedbackTone.value = 'error'
    feedback.value = fetchErrorMessage(error, t('booking.actionFailed'))
  } finally {
    joiningWaitlist.value = false
  }
}

watch(availability, () => {
  if (!startTime.value || !availability.value?.slots?.some((slot: { startTime: string }) => slot.startTime === startTime.value)) {
    startTime.value = availability.value?.slots?.[0]?.startTime || ''
  }
}, { immediate: true })

onMounted(() => {
  fetchAuth()
  syncBookingQuery()
})
</script>

<template>
  <div class="venus-page-stack book-coach-page">
    <PageHeaderNav :title="t('home.findCoach')" :home-to="localePath('/')" :back-to="localePath(`/coaches/${id}`)" />
    <AppDateInput v-if="!coachUnavailable" v-model="date" :min-date="today()" />
    <div v-if="coach" class="canva-panel text-sm">
      <p class="font-bold text-brand-navy">{{ t('booking.cancellationPolicy') }}</p>
      <p class="mt-1 text-start text-brand-gray-600">{{ formatHours(coach.club?.rescheduleWindowHours || 24) }} {{ t('booking.rescheduleWindow') }}</p>
      <NuxtLink :to="localePath('/cancellation')" class="mt-2 inline-block text-xs font-bold text-brand-primary underline">
        {{ t('legal.cancellation') }}
      </NuxtLink>
    </div>
    <div
      v-if="feedback && !done"
      class="canva-panel text-sm"
      :class="feedbackTone === 'success' ? 'text-brand-primary' : 'text-red-600'"
    >
      {{ feedback }}
    </div>

    <AppAsyncState :pending="pending" :error="error" skeleton-variant="default">
      <div v-if="!done" class="canva-club-book-slots">
        <p class="canva-club-book-slots-label">{{ t('booking.selectSlotLabel') }}</p>
        <div
          v-if="availableSlots.length"
          class="canva-club-slot-grid"
          role="listbox"
          :aria-label="t('booking.selectSlotLabel')"
        >
          <button
            v-for="slot in availableSlots"
            :key="slot.startTime"
            type="button"
            role="option"
            class="canva-club-slot"
            :class="{ 'canva-club-slot-active': startTime === slot.startTime }"
            :aria-label="slotAriaLabel(slot)"
            :aria-selected="startTime === slot.startTime"
            @click="selectSlot(slot)"
          >
            <bdi dir="ltr" class="tabular-nums">{{ formatTimeRange(slot.startTime, slot.endTime) }}</bdi>
          </button>
        </div>
        <div v-else class="space-y-2 text-start text-sm text-brand-gray-600" role="status">
          <p>{{ coachUnavailable ? 'در حال حاضر امکان رزرو جلسه با این مربی وجود ندارد.' : t('booking.noSlots') }}</p>
          <NuxtLink :to="localePath('/coaches')" class="inline-flex min-h-9 items-center font-bold text-[#C41E1E] underline">مشاهده سایر مربیان</NuxtLink>
        </div>
      </div>

      <div v-if="!done && hasSelectedSlot && (availability?.sessionPrice || coach?.sessionPrice)" class="canva-panel text-sm">
        <div class="flex items-center justify-between gap-3">
          <span class="font-medium text-brand-gray-600">{{ t('booking.sessionPrice') }}</span>
          <span class="font-bold text-brand-navy">{{ formatCurrency(availability?.sessionPrice || coach?.sessionPrice || 0) }}</span>
        </div>
      </div>

      <BookingCostSummary
        v-if="!done && hasSelectedSlot && (availability?.sessionPrice || coach?.sessionPrice)"
        :lines="[
          { label: t('booking.costService'), amount: formatCurrency(availability?.sessionPrice || coach?.sessionPrice || 0) },
          { label: t('booking.costPlatformFee'), amount: t('booking.costPlatformFeeZero'), muted: true },
        ]"
        :total-label="t('booking.costTotal')"
        :total-amount="formatCurrency(availability?.sessionPrice || coach?.sessionPrice || 0)"
        :payment-note="onlineEnabled ? t('booking.costOnlineNote') : t('booking.onlinePaymentsRequired')"
        :cancel-note="t('booking.costCancelHint')"
      />

      <label
        v-if="!done && hasSelectedSlot && showWalletChoice"
        for="coach-book-use-wallet"
        class="canva-panel flex cursor-pointer items-start gap-3 text-sm"
      >
        <input id="coach-book-use-wallet" v-model="useWalletCredit" type="checkbox" class="mt-1 accent-brand-primary">
        <span class="font-medium text-brand-navy">{{ walletChoiceLabel }}</span>
      </label>

      <div
        v-if="!done"
        class="venus-sticky-action space-y-2"
      >
        <template v-if="mustSwitchToAthlete">
          <p class="text-start text-sm text-brand-gray-600">{{ t('booking.switchToAthleteToBook') }}</p>
          <button type="button" class="canva-gate-btn-primary w-full" @click="switchToAthlete">
            {{ t('auth.switchToAthlete') }}
          </button>
        </template>
        <button
          v-else-if="availableSlots.length"
          type="button"
          class="canva-gate-btn-primary w-full"
          :disabled="!onlineEnabled || !hasSelectedSlot"
          @click="confirm"
        >{{ onlineEnabled ? t('booking.confirm') : t('booking.onlinePaymentsRequired') }}</button>
        <NuxtLink v-else-if="coachUnavailable" :to="localePath(`/coaches/${id}`)" class="canva-gate-btn-secondary w-full">
          بازگشت به پروفایل مربی
        </NuxtLink>
        <button v-else type="button" class="canva-gate-btn-secondary w-full" @click="joinWaitlist">
          {{ joiningWaitlist ? t('common.loading') : t('booking.joinWaitlist') }}
        </button>
      </div>
    </AppAsyncState>

    <div v-if="done" class="canva-panel space-y-2 text-center">
      <p class="font-bold text-brand-primary">✓ {{ t('booking.successCoachOnline') }}</p>
      <div v-if="bookedTrackingCode" class="canva-confirm-success-code">
        <p class="text-xs font-medium text-brand-gray-600">{{ t('booking.trackingCodeLabel') }}</p>
        <b dir="ltr" class="mt-1 block text-xl font-black tabular-nums tracking-wide text-brand-navy">
          {{ t('booking.trackingCodePrefix') }}-{{ bookedTrackingCode }}
        </b>
        <small>{{ t('booking.trackingCodeHint') }}</small>
      </div>
      <p
        v-if="!user?.phone?.trim()"
        class="text-sm text-brand-gray-600"
      >
        {{ multiReady ? t('booking.noPhoneSmsNote') : t('booking.noPhoneSmsNoteSingle') }}
        <NuxtLink :to="localePath('/athlete/profile')" class="font-bold text-brand-primary underline">
          {{ t('nav.profile') }}
        </NuxtLink>
      </p>
      <p v-else-if="smsPhase === 'SINGLE'" class="text-sm text-brand-gray-600">
        {{ t('booking.smsDeliveryNoteSingle') }}
      </p>
      <p v-if="feedback && feedbackTone === 'error'" class="text-sm text-brand-error">{{ feedback }}</p>
      <button
        v-if="onlineEnabled && bookedSessionId"
        type="button"
        class="canva-gate-btn-primary mt-2 w-full"
        :class="{ 'canva-cta-busy': paying }"
        :aria-busy="paying"
        @click="pay(useWalletCredit)"
      >{{ paying ? t('booking.redirectingToGateway') : t('booking.payNow') }}</button>
      <p v-else-if="!onlineEnabled" class="text-sm text-brand-error">{{ t('booking.onlinePaymentsRequired') }}</p>
      <NuxtLink
        v-if="heldRoles.includes('ATHLETE')"
        :to="localePath('/athlete/bookings')"
        class="canva-gate-btn-secondary mt-2 inline-block w-full"
      >{{ t('booking.viewBookings') }}</NuxtLink>
    </div>
  </div>
</template>
