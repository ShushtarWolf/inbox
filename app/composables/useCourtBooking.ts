import { buildReturnTo } from '#shared/returnTo.ts'
import { canCoverBookingWithWallet } from '#shared/walletTopUp.ts'
import { isSlotConflictError } from '~/composables/useFetchError'

/**
 * Shared court booking + checkout used by club-detail confirm sheet.
 * Legacy `/book/court/:slug` redirects to `/clubs/:slug` (query preserved).
 */
export function useCourtBooking() {
  const { t } = useI18n()
  const route = useRoute()
  const { user } = useAuth()
  const { openLogin } = useAuthFlow()
  const { fetchErrorMessage } = useFetchError()
  const { onlineEnabled, startCheckout, canPayOnline, canCoverWithWallet, canSplitWithWallet } = useCheckout()
  const { smsLive } = useSmsCapability()
  const { data: walletData, refresh: refreshWallet } = useAuthedFetch<{ balance?: number }>('/api/wallet', {
    immediate: false,
    watch: false,
  })

  const confirming = ref(false)
  const paying = ref(false)
  const feedback = ref('')
  const feedbackTone = ref<'success' | 'error'>('success')
  const createdBookingId = ref<string | null>(null)
  const createdBookingIds = ref<string[]>([])
  const createdTrackingCode = ref('')
  const lastPaymentStatus = ref<string | null>(null)
  const bookedTotal = ref<number | null>(null)
  const done = ref(false)

  const walletBalance = computed(() => Number(walletData.value?.balance || 0))

  watch(
    () => Boolean(user.value),
    (loggedIn) => {
      if (loggedIn) refreshWallet()
    },
    { immediate: true },
  )

  function resetBookingState() {
    confirming.value = false
    paying.value = false
    feedback.value = ''
    feedbackTone.value = 'success'
    createdBookingId.value = null
    createdBookingIds.value = []
    createdTrackingCode.value = ''
    lastPaymentStatus.value = null
    bookedTotal.value = null
    done.value = false
  }

  /** Deep-link back to club confirm sheet with the same date / court / slots. */
  function bookingReturnTo(opts?: {
    returnTo?: string
    date?: string
    courtId?: string
    courtIds?: string[]
    slotIds?: string[]
  }) {
    if (opts?.returnTo) return opts.returnTo
    const slotIds = [...new Set((opts?.slotIds || []).filter(Boolean))]
    if (!slotIds.length) return route.fullPath
    const courtIds = [...new Set((opts?.courtIds || []).filter(Boolean))]
    const court = courtIds.length
      ? courtIds.join(',')
      : (opts?.courtId || (typeof route.query.court === 'string' ? route.query.court : undefined))
    return buildReturnTo(route.path, {
      date: opts?.date || (typeof route.query.date === 'string' ? route.query.date : undefined),
      court,
      slots: slotIds.join(','),
    })
  }

  function gateGuestAuth(opts?: {
    returnTo?: string
    date?: string
    courtId?: string
    courtIds?: string[]
    slotIds?: string[]
    notice?: string
  }) {
    if (user.value) return false
    openLogin({
      returnTo: bookingReturnTo(opts),
      notice: opts?.notice || t('booking.loginToConfirmNotice'),
      smsLive: smsLive.value,
    })
    return true
  }

  function canPayWithWallet(amount?: number | null, paymentStatus?: string | null) {
    return canCoverWithWallet(walletBalance.value, amount ?? bookedTotal.value, paymentStatus || lastPaymentStatus.value)
  }

  /** Pre-booking: balance covers amount (no payment row yet). */
  function walletCoversAmount(amount?: number | null) {
    return canCoverBookingWithWallet(walletBalance.value, Number(amount || 0))
  }

  function canUseWalletForAmount(amount?: number | null, paymentStatus?: string | null) {
    const value = Number(amount || 0)
    return canCoverWithWallet(walletBalance.value, value, paymentStatus)
      || canSplitWithWallet(walletBalance.value, value, paymentStatus)
  }

  function bookingSuccessFeedback(
    result: { totalAmount?: number; paymentStatus: string },
    opts: { successMessage: string; clubName?: string },
  ) {
    const amount = result.totalAmount ?? 0
    const settled = amount === 0 || result.paymentStatus === 'PAID'
    if (settled && opts.clubName) return t('booking.successPaidBody', { club: opts.clubName })
    if (settled) return t('booking.successPaidBodyShort')
    if (result.paymentStatus === 'PAY_AT_CLUB' && amount > 0) {
      return t('booking.payAtClubDetail')
    }
    return opts.successMessage
  }

  async function createCourtBookings(opts: {
    slotIds: string[]
    equipmentIds?: string[]
    equipmentQuantities?: Record<string, number>
    discountCode?: string
    giftVoucherCode?: string
    returnTo?: string
    date?: string
    courtId?: string
    courtIds?: string[]
    preferWallet?: boolean
    payAtClub?: boolean
    clubName?: string
  }) {
    const slotIds = [...new Set(opts.slotIds.filter(Boolean))]
    if (!slotIds.length || confirming.value) return null

    if (gateGuestAuth({
      returnTo: opts.returnTo,
      date: opts.date,
      courtId: opts.courtId,
      courtIds: opts.courtIds,
      slotIds,
    })) {
      return null
    }

    if (!onlineEnabled.value) {
      feedbackTone.value = 'error'
      feedback.value = t('booking.onlinePaymentsRequired')
      return null
    }

    confirming.value = true
    feedback.value = ''
    try {
      const result = await $fetch<{
        id: string
        trackingCode: string
        paymentStatus: string
        bookingIds?: string[]
        totalAmount?: number
        discountAmount?: number
        discountCode?: string | null
      }>('/api/bookings/court', {
        method: 'POST',
        body: {
          slotIds,
          slotId: slotIds[0],
          equipmentIds: opts.equipmentIds?.length ? opts.equipmentIds : undefined,
          equipmentQuantities: opts.equipmentQuantities && Object.keys(opts.equipmentQuantities).length
            ? opts.equipmentQuantities
            : undefined,
          discountCode: opts.discountCode || undefined,
          giftVoucherCode: opts.giftVoucherCode || undefined,
          payAtClub: opts.payAtClub === true ? true : undefined,
          marketingLinkId: readStoredMarketingLinkId() || undefined,
        },
      })

      return await afterBookingCreated(result, {
        preferWallet: opts.payAtClub ? false : opts.preferWallet,
        successMessage: t('booking.successCourtOnline'),
        clubName: opts.clubName,
      })
    }
    catch (error: unknown) {
      feedbackTone.value = 'error'
      feedback.value = fetchErrorMessage(error, t('booking.actionFailed'))
      if (isSlotConflictError(error)) {
        return { conflict: true as const }
      }
      return null
    }
    finally {
      confirming.value = false
    }
  }

  async function createSeasonBookings(opts: {
    clubId: string
    courtId: string
    startDate: string
    finishDate: string
    startTime: string
    endTime?: string
    slotIds?: string[]
    discountCode?: string
    preferWallet?: boolean
    clubName?: string
  }) {
    if (confirming.value) return null

    if (gateGuestAuth({
      date: opts.startDate,
      courtId: opts.courtId,
      slotIds: opts.slotIds,
    })) {
      return null
    }

    if (!onlineEnabled.value) {
      feedbackTone.value = 'error'
      feedback.value = t('booking.onlinePaymentsRequired')
      return null
    }

    confirming.value = true
    feedback.value = ''
    try {
      const result = await $fetch<{
        id: string
        trackingCode: string
        paymentStatus: string
        bookingIds?: string[]
        totalAmount?: number
      }>('/api/bookings/season', {
        method: 'POST',
        body: {
          clubId: opts.clubId,
          courtId: opts.courtId,
          startDate: opts.startDate,
          finishDate: opts.finishDate,
          startTime: opts.startTime,
          endTime: opts.endTime,
          discountCode: opts.discountCode || undefined,
        },
      })

      return await afterBookingCreated(result, {
        preferWallet: opts.preferWallet,
        successMessage: t('booking.successSeasonOnline'),
        clubName: opts.clubName,
      })
    }
    catch (error: unknown) {
      feedbackTone.value = 'error'
      feedback.value = fetchErrorMessage(error, t('booking.actionFailed'))
      if (isSlotConflictError(error)) {
        return { conflict: true as const }
      }
      return null
    }
    finally {
      confirming.value = false
    }
  }

  async function afterBookingCreated(
    result: {
      id: string
      trackingCode: string
      paymentStatus: string
      bookingIds?: string[]
      totalAmount?: number
    },
    opts: { preferWallet?: boolean; successMessage: string; clubName?: string },
  ) {
    createdBookingId.value = result.id
    createdBookingIds.value = result.bookingIds?.length ? result.bookingIds : [result.id]
    createdTrackingCode.value = result.trackingCode
    lastPaymentStatus.value = result.paymentStatus
    bookedTotal.value = result.totalAmount ?? null
    feedbackTone.value = 'success'
    feedback.value = bookingSuccessFeedback(result, opts)

    const amount = result.totalAmount ?? 0
    const fullWalletCheckout = Boolean(
      opts.preferWallet
      && canCoverWithWallet(walletBalance.value, amount, result.paymentStatus),
    )
    const partialWalletCheckout = Boolean(
      opts.preferWallet
      && !fullWalletCheckout
      && canSplitWithWallet(walletBalance.value, amount, result.paymentStatus),
    )
    const useWallet = fullWalletCheckout || partialWalletCheckout
    const useWalletMode = fullWalletCheckout ? true : partialWalletCheckout ? 'partial' : false
    const payAtClub = result.paymentStatus === 'PAY_AT_CLUB' && amount > 0
    const goGateway = !payAtClub && !fullWalletCheckout && onlineEnabled.value && canPayOnline(result.paymentStatus)
    const confirmFree = !payAtClub && !useWallet && amount === 0 && canPayOnline(result.paymentStatus)
    // Payment required → go straight to the gateway; don't flip to the done
    // («مشاهده رزروها») state first. On stall the Pay CTA re-checkouts the same booking.
    if (!goGateway && !confirmFree) done.value = true

    if (useWallet) {
      paying.value = true
      try {
        const checkout = await startCheckout({ bookingId: result.id, useWallet: useWalletMode })
        if (checkout.intent.status === 'PAID') {
          lastPaymentStatus.value = 'PAID'
          feedback.value = t('booking.walletPaidSuccess')
          await refreshWallet()
        }
      }
      catch (checkoutError: unknown) {
        feedbackTone.value = 'error'
        feedback.value = fetchErrorMessage(checkoutError, t('booking.paymentError'))
      }
      finally {
        paying.value = false
      }
    }
    else if (goGateway || confirmFree) {
      paying.value = true
      try {
        const checkout = await startCheckout({ bookingId: result.id })
        if (checkout.intent.status === 'PAID') {
          lastPaymentStatus.value = 'PAID'
          done.value = true
          feedbackTone.value = 'success'
          feedback.value = bookingSuccessFeedback({ ...result, paymentStatus: 'PAID' }, opts)
        }
      }
      catch (checkoutError: unknown) {
        feedbackTone.value = 'error'
        feedback.value = fetchErrorMessage(
          checkoutError,
          confirmFree ? t('booking.actionFailed') : t('booking.gatewayRedirectStalled'),
        )
      }
      finally {
        paying.value = false
      }
    }

    return result
  }

  async function payBooking(bookingId?: string | null) {
    const id = bookingId || createdBookingId.value
    if (!id || paying.value) return
    const freeCheckout = Number(bookedTotal.value ?? 0) === 0
    paying.value = true
    feedback.value = ''
    try {
      const checkout = await startCheckout({ bookingId: id })
      if (checkout.intent.status === 'PAID') {
        lastPaymentStatus.value = 'PAID'
        done.value = true
        feedbackTone.value = 'success'
      }
    }
    catch (error: unknown) {
      feedbackTone.value = 'error'
      feedback.value = fetchErrorMessage(
        error,
        freeCheckout ? t('booking.actionFailed') : t('booking.gatewayRedirectStalled'),
      )
    }
    finally {
      paying.value = false
    }
  }

  async function payBookingWithWallet(bookingId?: string | null) {
    const id = bookingId || createdBookingId.value
    if (!id) return
    paying.value = true
    try {
      const amount = bookedTotal.value
      const useWalletMode = canCoverWithWallet(walletBalance.value, amount, lastPaymentStatus.value)
        ? true
        : canSplitWithWallet(walletBalance.value, amount, lastPaymentStatus.value)
          ? 'partial'
          : true
      const checkout = await startCheckout({ bookingId: id, useWallet: useWalletMode })
      if (checkout.intent.status === 'PAID') {
        feedbackTone.value = 'success'
        feedback.value = t('booking.walletPaidSuccess')
        await refreshWallet()
      }
    }
    catch (error: unknown) {
      feedbackTone.value = 'error'
      feedback.value = fetchErrorMessage(error, t('booking.actionFailed'))
    }
    finally {
      paying.value = false
    }
  }

  const primaryCtaLabel = computed(() => {
    if (paying.value) return t('booking.redirectingToGateway')
    if (confirming.value) return t('common.loading')
    if (!user.value) return t('booking.loginToContinue')
    if (!onlineEnabled.value) return t('booking.onlinePaymentsRequired')
    if (bookedTotal.value === 0) return t('booking.confirmFreeCheckout')
    return t('booking.pay')
  })

  return {
    confirming,
    paying,
    feedback,
    feedbackTone,
    createdBookingId,
    createdBookingIds,
    createdTrackingCode,
    lastPaymentStatus,
    bookedTotal,
    done,
    onlineEnabled,
    walletBalance,
    canUseWalletForAmount,
    resetBookingState,
    bookingReturnTo,
    gateGuestAuth,
    createCourtBookings,
    createSeasonBookings,
    payBooking,
    payBookingWithWallet,
    canPayWithWallet,
    walletCoversAmount,
    primaryCtaLabel,
  }
}
