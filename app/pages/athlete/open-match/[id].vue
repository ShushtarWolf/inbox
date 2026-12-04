<script setup lang="ts">
definePageMeta({ layout: 'dashboard-athlete', middleware: ['auth', 'role'], role: 'ATHLETE', ssr: false })

const { t } = useI18n()
const localePath = useLocalePath()
const route = useRoute()
const { formatCurrency, formatFaDigits, formatIsoDate } = useFormatters()
const { localizedField } = useLocalizedField()
const { openMatchFillCutoffHours } = usePilotFlags()
const { openMatchGateEnabled, openMatchGatePending } = useOpenMatchAthleteNav()
const { fetchErrorMessage } = useFetchError()
const {
  startCheckout,
  canCoverWithWallet,
  canSplitWithWallet,
} = useCheckout()
const { data: walletData, refresh: refreshWallet } = useAuthedFetch<{ balance?: number }>('/api/wallet', {
  key: 'open-match-detail-wallet',
})
const walletBalance = computed(() => Number(walletData.value?.balance || 0))

const id = computed(() => String(route.params.id || ''))

function resolveUseWalletMode(
  amount: number,
  paymentStatus?: string | null,
): boolean | 'full' | 'partial' | false {
  if (canCoverWithWallet(walletBalance.value, amount, paymentStatus || 'PENDING_ONLINE')) return true
  if (canSplitWithWallet(walletBalance.value, amount, paymentStatus || 'PENDING_ONLINE')) return 'partial'
  return false
}

type OpenMatchDetailPayload = {
  match: {
    id: string
    status: string
    paymentMode: string
    matchType: string
    note: string | null
    sportId: string
    slotTotalPrice: number
    bookingId: string
    club: { nameFa: string, nameEn?: string, slug: string }
    sport: { slug: string, nameFa: string, nameEn?: string }
    slot: { date: string, startTime: string, endTime: string }
  }
  pricePerPlayer: number
  openSpots: number
  viewerSkill: { rating: number | null, assessmentStatus: string }
  viewer?: {
    userId: string | null
    isHost: boolean
    isJoined: boolean
    participantId: string | null
    paymentStatus: string | null
    shareAmount?: number
    needsSharePayment?: boolean
    hostNeedsCourtPayment: boolean
    bookingId: string | null
    canRatePeers: boolean
    slotEnded: boolean
  }
  participants: Array<{
    id: string
    userId: string
    isHost: boolean
    shareAmount: number
    payment?: { id: string, status: string } | null
    skill: { rating: number, assessmentStatus: string } | null
    user: { id: string, name: string, nameFamily?: string | null }
  }>
}

const { data, pending, error, refresh, execute: loadDetail } = useAuthedFetch<OpenMatchDetailPayload>(
  () => `/api/open-matches/${id.value}`,
  { immediate: false, lazy: true },
)

watch(openMatchGateEnabled, (on) => {
  if (on) loadDetail()
}, { immediate: true })

const detail = computed(() => {
  const raw = data.value
  if (!raw || Array.isArray(raw) || !raw.match) return null
  return raw
})

const viewer = computed(() => detail.value?.viewer)
const actionError = ref('')
const actionPending = ref(false)
const showAssess = ref(false)
const showCancelConfirm = ref(false)

onMounted(() => {
  if (route.query.previewAssess === '1') showAssess.value = true
})

const peerForm = reactive({ level: 4, fairPlay: 5, targetUserId: '' })
const postMatchPending = ref(false)

const assessSport = computed(() => {
  const m = detail.value?.match
  if (!m?.sportId || !m.sport) return null
  return {
    id: m.sportId,
    slug: m.sport.slug || 'general',
    nameFa: m.sport.nameFa,
  }
})

const otherParticipants = computed(() => {
  const uid = viewer.value?.userId
  return (detail.value?.participants || []).filter((p) => p.userId !== uid)
})

watch(otherParticipants, (list) => {
  if (!peerForm.targetUserId && list[0]) peerForm.targetUserId = list[0].userId
}, { immediate: true })

async function joinMatch() {
  actionError.value = ''
  actionPending.value = true
  try {
    const result = await $fetch<{
      payment?: { status?: string } | null
      participant?: { id: string }
    }>(`/api/open-matches/${id.value}/join`, { method: 'POST' })
    if (result.payment && result.participant?.id) {
      await refreshWallet()
      const amount = Number(
        (result.payment as { amount?: number }).amount
        || detail.value?.pricePerPlayer
        || 0,
      )
      const status = result.payment.status || 'PENDING_ONLINE'
      const useWallet = resolveUseWalletMode(amount, status)
      await startCheckout({ openMatchParticipantId: result.participant.id, useWallet })
      return
    }
    await refresh()
  } catch (err) {
    const msg = fetchErrorMessage(err, t('common.error'))
    if (msg.includes('OPEN_MATCH_LEVEL_MISMATCH') || msg.includes('UNASSESSED')) {
      showAssess.value = true
    }
    actionError.value = msg
  } finally {
    actionPending.value = false
  }
}

async function onAssessDone() {
  showAssess.value = false
  await refresh()
  await joinMatch()
}

async function payHostCourt() {
  const bookingId = viewer.value?.bookingId || detail.value?.match.bookingId
  if (!bookingId) return
  actionError.value = ''
  actionPending.value = true
  try {
    await refreshWallet()
    const amount = Number(detail.value?.match.slotTotalPrice || 0)
    const useWallet = resolveUseWalletMode(amount, 'PENDING_ONLINE')
    await startCheckout({ bookingId, useWallet })
    await refresh()
  } catch (err) {
    actionError.value = fetchErrorMessage(err, t('common.error'))
  } finally {
    actionPending.value = false
  }
}

async function payMyShare() {
  const participantId = viewer.value?.participantId
  if (!participantId) return
  actionError.value = ''
  actionPending.value = true
  try {
    await refreshWallet()
    const amount = Number(viewer.value?.shareAmount || detail.value?.pricePerPlayer || 0)
    const useWallet = resolveUseWalletMode(amount, viewer.value?.paymentStatus || 'PENDING_ONLINE')
    await startCheckout({ openMatchParticipantId: participantId, useWallet })
    await refresh()
  } catch (err) {
    actionError.value = fetchErrorMessage(err, t('common.error'))
  } finally {
    actionPending.value = false
  }
}

async function submitPeerRatings() {
  if (!detail.value || !peerForm.targetUserId) return
  postMatchPending.value = true
  actionError.value = ''
  try {
    await $fetch(`/api/open-matches/${id.value}/peer-ratings`, {
      method: 'POST',
      body: {
        ratings: [{
          toUserId: peerForm.targetUserId,
          perceivedLevel: peerForm.level,
          fairPlayScore: peerForm.fairPlay,
        }],
      },
    })
    await refresh()
  } catch (err) {
    actionError.value = fetchErrorMessage(err, t('common.error'))
  } finally {
    postMatchPending.value = false
  }
}

async function leaveMatch() {
  if (viewer.value?.isHost) {
    showCancelConfirm.value = true
    return
  }
  actionError.value = ''
  actionPending.value = true
  try {
    await $fetch(`/api/open-matches/${id.value}/leave`, { method: 'POST' })
    await refresh()
  } catch (err) {
    actionError.value = fetchErrorMessage(err, t('common.error'))
  } finally {
    actionPending.value = false
  }
}

async function confirmHostCancel() {
  showCancelConfirm.value = false
  actionError.value = ''
  actionPending.value = true
  try {
    await $fetch(`/api/open-matches/${id.value}/leave`, { method: 'POST' })
    await navigateTo(localePath('/athlete/open-match'))
  } catch (err) {
    actionError.value = fetchErrorMessage(err, t('common.error'))
  } finally {
    actionPending.value = false
  }
}

const matchCancelled = computed(() => {
  const s = detail.value?.match.status
  return s === 'CANCELLED' || s === 'EXPIRED'
})

const canJoin = computed(() => {
  if (!detail.value || !viewer.value) return false
  if (viewer.value.isJoined) return false
  if (matchCancelled.value) return false
  if (detail.value.openSpots <= 0) return false
  // Server join only allows OPEN/FULL before confirm; CONFIRMED means full roster.
  if (!['OPEN', 'FULL'].includes(detail.value.match.status)) return false
  return true
})

const canLeaveOrCancel = computed(() => {
  if (!viewer.value?.isJoined || matchCancelled.value) return false
  if (detail.value?.match.status === 'COMPLETED') return false
  if (viewer.value.slotEnded) return false
  return true
})
</script>

<template>
  <div class="space-y-4">
    <CanvaSubpageHeader :to="localePath('/athlete/open-match')" :title="t('openMatch.detailTitle')" />

    <p v-if="openMatchGatePending" class="text-sm text-brand-gray-500">
      …
    </p>

    <CanvaEmptyState
      v-else-if="!openMatchGateEnabled"
      :title="t('openMatch.comingSoon')"
      icon="groups"
    />

    <template v-else-if="detail">
      <section class="border border-brand-gray-200 bg-white p-4 space-y-2">
        <h1 class="text-lg font-bold text-brand-navy">
          {{ localizedField(detail.match.club, 'nameFa', 'nameEn') }}
        </h1>
        <p class="text-sm text-brand-gray-500">
          {{ localizedField(detail.match.sport, 'nameFa', 'nameEn') }}
          ·
          <bdi dir="ltr" class="tabular-nums">{{ formatIsoDate(detail.match.slot.date) }}</bdi>
          <bdi dir="ltr" class="tabular-nums">{{ detail.match.slot.startTime }}</bdi>
        </p>
        <p class="text-sm">
          {{ t('openMatch.openSpots', { count: formatFaDigits(String(detail.openSpots)) }) }}
        </p>
        <p v-if="detail.match.paymentMode === 'SPLIT_ONLINE'" class="tabular-nums text-sm">
          {{ t('openMatch.pricePerPlayer') }}: {{ formatCurrency(detail.pricePerPlayer) }}
        </p>
        <p
          v-if="detail.match.paymentMode === 'SPLIT_ONLINE'"
          class="text-xs text-brand-gray-500"
        >
          {{ t('openMatch.splitFillCutoffBadge', { hours: formatFaDigits(String(openMatchFillCutoffHours)) }) }}
        </p>
        <p v-if="detail.viewerSkill.rating != null" class="text-sm text-brand-gray-500">
          {{ t('openMatch.yourLevel') }}:
          <span class="tabular-nums text-brand-navy">{{ formatFaDigits(String(detail.viewerSkill.rating)) }}</span>
        </p>
        <p v-if="viewer?.isJoined" class="text-sm font-semibold text-brand-navy">
          {{ viewer.isHost ? t('openMatch.youAreHost') : t('openMatch.youAreIn') }}
        </p>
        <p v-if="viewer?.needsSharePayment" class="text-sm text-brand-primary">
          {{ t('openMatch.paymentPending') }}
          <span v-if="viewer.shareAmount" class="tabular-nums">
            — {{ formatCurrency(viewer.shareAmount) }}
          </span>
        </p>
      </section>

      <section class="border border-brand-gray-200 bg-white p-4">
        <h2 class="mb-2 font-semibold text-brand-navy">
          {{ t('openMatch.participants') }}
        </h2>
        <ul class="space-y-2 text-sm">
          <li v-for="p in detail.participants" :key="p.id" class="flex justify-between gap-2">
            <span>
              {{ p.user.name }} {{ p.user.nameFamily || '' }}
              <span v-if="p.isHost" class="text-xs text-brand-gray-500">({{ t('openMatch.hostBadge') }})</span>
            </span>
            <span v-if="p.skill" class="tabular-nums text-brand-gray-500">
              {{ formatFaDigits(String(p.skill.rating)) }}
            </span>
          </li>
        </ul>
      </section>

      <p v-if="actionError" class="text-sm text-brand-primary">
        {{ actionError }}
      </p>

      <section
        v-if="viewer?.canRatePeers"
        class="space-y-3 border border-brand-gray-200 bg-white p-4"
      >
        <h2 class="font-semibold text-brand-navy">
          {{ t('openMatch.postMatchTitle') }}
        </h2>
        <label v-if="otherParticipants.length > 1" class="block text-sm">
          {{ t('openMatch.peerTarget') }}
          <select v-model="peerForm.targetUserId" class="mt-1 w-full border border-brand-gray-200 p-2 bg-white text-sm">
            <option v-for="p in otherParticipants" :key="p.userId" :value="p.userId">
              {{ p.user.name }} {{ p.user.nameFamily || '' }}
            </option>
          </select>
        </label>
        <label class="block text-sm">
          {{ t('openMatch.peerLevel') }}
          <input v-model.number="peerForm.level" type="number" min="1" max="7" step="0.1" class="mt-1 w-full border border-brand-gray-200 p-2" dir="ltr">
        </label>
        <label class="block text-sm">
          {{ t('openMatch.fairPlay') }}
          <input v-model.number="peerForm.fairPlay" type="number" min="1" max="5" class="mt-1 w-full border border-brand-gray-200 p-2" dir="ltr">
        </label>
        <button
          type="button"
          class="w-full bg-brand-primary py-2 text-sm text-white disabled:opacity-50"
          :disabled="postMatchPending || !peerForm.targetUserId"
          @click="submitPeerRatings"
        >
          {{ t('openMatch.savePostMatch') }}
        </button>
      </section>

      <div v-else-if="!matchCancelled" class="flex flex-wrap gap-2">
        <button
          v-if="detail.viewerSkill.assessmentStatus === 'UNASSESSED' && canJoin"
          type="button"
          class="border border-brand-primary bg-white px-4 py-2 text-sm font-bold text-brand-primary"
          @click="showAssess = true"
        >
          {{ t('openMatch.assessSkillCta') }}
        </button>
        <button
          v-if="canJoin"
          type="button"
          class="bg-brand-primary px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
          :disabled="actionPending"
          @click="joinMatch"
        >
          {{ t('openMatch.join') }}
        </button>
        <button
          v-if="viewer?.hostNeedsCourtPayment"
          type="button"
          class="bg-brand-primary px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
          :disabled="actionPending"
          @click="payHostCourt"
        >
          {{ t('openMatch.payCourtCta') }}
        </button>
        <button
          v-if="viewer?.needsSharePayment"
          type="button"
          class="bg-brand-primary px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
          :disabled="actionPending"
          @click="payMyShare"
        >
          {{ t('openMatch.payShareCta') }}
        </button>
        <button
          v-if="canLeaveOrCancel"
          type="button"
          class="border border-brand-gray-200 px-4 py-2 text-sm text-brand-navy disabled:opacity-50"
          :disabled="actionPending"
          @click="leaveMatch"
        >
          {{ viewer?.isHost ? t('openMatch.cancelMatch') : t('openMatch.leave') }}
        </button>
      </div>

      <SkillAssessmentWizard
        v-if="assessSport"
        :open="showAssess"
        :sport-id="assessSport.id"
        :sport-slug="assessSport.slug"
        :sport-name-fa="assessSport.nameFa"
        @close="showAssess = false"
        @done="onAssessDone"
      />

      <AppModal
        :open="showCancelConfirm"
        :title="t('openMatch.cancelConfirmTitle')"
        @close="showCancelConfirm = false"
      >
        <p class="mb-4 text-sm text-brand-gray-500">
          {{ t('openMatch.cancelConfirmBody') }}
        </p>
        <div class="flex flex-wrap gap-2">
          <button
            type="button"
            class="bg-brand-primary px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
            :disabled="actionPending"
            @click="confirmHostCancel"
          >
            {{ t('openMatch.cancelMatch') }}
          </button>
          <button
            type="button"
            class="border border-brand-gray-200 px-4 py-2 text-sm text-brand-navy"
            @click="showCancelConfirm = false"
          >
            {{ t('common.cancel') }}
          </button>
        </div>
      </AppModal>
    </template>

    <p v-else-if="error" class="text-sm text-brand-primary">
      {{ fetchErrorMessage(error, t('common.error')) }}
    </p>
    <p v-else-if="pending" class="text-sm text-brand-gray-500">
      …
    </p>
  </div>
</template>
