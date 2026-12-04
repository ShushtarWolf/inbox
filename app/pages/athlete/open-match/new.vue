<script setup lang="ts">
definePageMeta({ layout: 'dashboard-athlete', middleware: ['auth', 'role'], role: 'ATHLETE', ssr: false })

const { t } = useI18n()
const localePath = useLocalePath()
const route = useRoute()
const { formatFaDigits, formatIsoDate, formatTimeLabel } = useFormatters()
const { openMatchFillCutoffHours, openMatchSplitEnabled } = usePilotFlags()
const { openMatchGate, openMatchGateEnabled, openMatchGatePending } = useOpenMatchAthleteNav()
const { fetchErrorMessage } = useFetchError()
const { startCheckout, canCoverWithWallet, canSplitWithWallet } = useCheckout()
const { data: walletData, refresh: refreshWallet } = useAuthedFetch<{ balance?: number }>('/api/wallet', {
  key: 'open-match-new-wallet',
})
const walletBalance = computed(() => Number(walletData.value?.balance || 0))

function resolveUseWalletMode(amount: number): boolean | 'full' | 'partial' | false {
  if (canCoverWithWallet(walletBalance.value, amount, 'PENDING_ONLINE')) return true
  if (canSplitWithWallet(walletBalance.value, amount, 'PENDING_ONLINE')) return 'partial'
  return false
}

const clubSlug = computed(() => {
  const fromQuery = route.query.club
  if (typeof fromQuery === 'string' && fromQuery.trim()) return fromQuery.trim()
  const allowlist = openMatchGate.value?.allowlist || []
  if (allowlist.length > 0) return allowlist[0]!
  return ''
})

const canLoadClub = computed(() => openMatchGateEnabled.value && Boolean(clubSlug.value))

const { data: clubData, pending, execute: loadClub } = useFetch<{
  nameFa: string
  nameEn?: string | null
  courts: Array<{
    id: string
    nameFa: string
    sportId: string
    sport?: { id: string, nameFa: string }
  }>
  nextSlots: Array<{
    id: string
    date: string
    startTime: string
    endTime: string
    courtNameFa: string
    price?: number
  }>
}>(() => (clubSlug.value ? `/api/clubs/${clubSlug.value}` : null), { immediate: false, lazy: true })

watch(canLoadClub, (on) => {
  if (on) loadClub()
}, { immediate: true })

const form = reactive({
  slotId: '',
  sportId: '',
  paymentMode: 'SPLIT_ONLINE' as 'HOST_PAYS' | 'SPLIT_ONLINE',
  matchType: 'FRIENDLY' as 'FRIENDLY' | 'COMPETITIVE',
  maxPlayers: 4,
  minLevel: 3,
  maxLevel: 5,
  note: '',
})

watch(openMatchSplitEnabled, (on) => {
  if (on) form.paymentMode = 'SPLIT_ONLINE'
  else form.paymentMode = 'HOST_PAYS'
}, { immediate: true })

const courtByName = computed(() => {
  const map = new Map<string, { id: string, sportId: string }>()
  for (const c of clubData.value?.courts || []) {
    map.set(c.nameFa, { id: c.id, sportId: c.sport?.id || c.sportId })
  }
  return map
})

const clubNameFa = computed(() => clubData.value?.nameFa?.trim() || '')

const slots = computed(() => {
  return (clubData.value?.nextSlots || []).map((s) => {
    const court = courtByName.value.get(s.courtNameFa)
    return {
      id: s.id,
      startTime: s.startTime,
      endTime: s.endTime,
      courtName: s.courtNameFa,
      sportId: court?.sportId || '',
      date: s.date || '',
      price: Number(s.price || 0),
    }
  })
})

function slotOptionLabel(s: { courtName: string, date: string, startTime: string }) {
  const parts: string[] = []
  if (clubNameFa.value) parts.push(clubNameFa.value)
  if (s.date) parts.push(formatIsoDate(s.date))
  parts.push(s.courtName)
  const head = parts.join(' · ')
  const time = formatTimeLabel(s.startTime)
  return `${head} — ${time}`
}

watch(slots, (list) => {
  if (!form.slotId && list[0]) {
    form.slotId = list[0].id
    form.sportId = list[0].sportId
  }
}, { immediate: true })

watch(() => form.slotId, (id) => {
  const row = slots.value.find((s) => s.id === id)
  if (row) form.sportId = row.sportId
})

const actionError = ref('')
const actionPending = ref(false)

function openMatchPublishError(err: unknown) {
  const extracted = extractHttpError(err)
  const statusMessage = extracted.statusMessage
  if (statusMessage) {
    return fetchErrorMessage({ data: { statusMessage } }, t('common.error'))
  }
  return fetchErrorMessage(err, t('common.error'))
}

async function publish() {
  actionError.value = ''
  actionPending.value = true
  try {
    const result = await $fetch<{
      openMatch: { id: string }
      hostParticipantId?: string | null
      hostPaymentId?: string | null
    }>('/api/open-matches', {
      method: 'POST',
      body: { ...form },
    })
    if (result.hostParticipantId && result.hostPaymentId) {
      try {
        await refreshWallet()
        const slot = slots.value.find((s) => s.id === form.slotId)
        const players = Math.max(2, Math.floor(form.maxPlayers || 2))
        const shareGuess = slot?.price ? Math.floor(slot.price / players) : 0
        const useWallet = resolveUseWalletMode(shareGuess)
        await startCheckout({ openMatchParticipantId: result.hostParticipantId, useWallet })
        return
      } catch (payErr) {
        // Match exists — land on detail so host can retry pay-share.
        actionError.value = openMatchPublishError(payErr)
        await navigateTo(localePath(`/athlete/open-match/${result.openMatch.id}`))
        return
      }
    }
    await navigateTo(localePath(`/athlete/open-match/${result.openMatch.id}`))
  } catch (err) {
    actionError.value = openMatchPublishError(err)
  } finally {
    actionPending.value = false
  }
}
</script>

<template>
  <div class="space-y-4">
    <CanvaSubpageHeader :to="localePath('/athlete/open-match')" :title="t('openMatch.createTitle')" />

    <p v-if="openMatchGatePending" class="text-sm text-silver">
      …
    </p>

    <CanvaEmptyState
      v-else-if="!openMatchGateEnabled"
      :title="t('openMatch.comingSoon')"
      icon="groups"
    />

    <CanvaEmptyState
      v-else-if="!clubSlug"
      :title="t('openMatch.noPilotClub')"
      icon="groups"
    />

    <section v-else-if="pending" class="text-sm text-silver">
      …
    </section>

    <form v-else class="space-y-4 border border-brand-gray-200 bg-white p-4" @submit.prevent="publish">
      <label class="block text-sm">
        {{ t('openMatch.selectSlot') }}
        <select v-model="form.slotId" class="mt-1 w-full border border-brand-gray-200 p-2 bg-white text-sm" dir="rtl">
          <option v-for="s in slots" :key="s.id" :value="s.id">
            {{ slotOptionLabel(s) }}
          </option>
        </select>
      </label>

      <label v-if="openMatchSplitEnabled" class="block text-sm">
        {{ t('openMatch.selectPaymentMode') }}
        <select v-model="form.paymentMode" class="mt-1 w-full border border-brand-gray-200 p-2 bg-white text-sm">
          <option value="HOST_PAYS">
            {{ t('openMatch.paymentHost') }}
          </option>
          <option value="SPLIT_ONLINE">
            {{ t('openMatch.paymentSplit') }}
          </option>
        </select>
      </label>
      <p v-else class="text-xs leading-relaxed text-brand-gray-500">
        {{ t('openMatch.paymentHost') }} — {{ t('openMatch.pilotHostPaysOnly') }}
      </p>

      <p
        v-if="form.paymentMode === 'SPLIT_ONLINE'"
        class="text-xs leading-relaxed text-brand-gray-500"
      >
        {{ t('openMatch.splitFillCutoffHint', { hours: formatFaDigits(String(openMatchFillCutoffHours)) }) }}
      </p>

      <label class="block text-sm">
        {{ t('openMatch.matchType') }}
        <select v-model="form.matchType" class="mt-1 w-full border border-brand-gray-200 p-2 bg-white text-sm">
          <option value="FRIENDLY">
            {{ t('openMatch.friendly') }}
          </option>
          <option value="COMPETITIVE">
            {{ t('openMatch.competitive') }}
          </option>
        </select>
      </label>

      <label class="block text-sm">
        {{ t('openMatch.maxPlayersLabel') }}
        <input v-model.number="form.maxPlayers" type="number" min="2" max="8" class="mt-1 w-full border border-brand-gray-200 p-2" dir="ltr">
      </label>

      <div class="grid grid-cols-2 gap-3">
        <label class="block text-sm">
          {{ t('openMatch.minLevelLabel') }}
          <input v-model.number="form.minLevel" type="number" min="1" max="7" step="0.1" class="mt-1 w-full border border-brand-gray-200 p-2" dir="ltr">
        </label>
        <label class="block text-sm">
          {{ t('openMatch.maxLevelLabel') }}
          <input v-model.number="form.maxLevel" type="number" min="1" max="7" step="0.1" class="mt-1 w-full border border-brand-gray-200 p-2" dir="ltr">
        </label>
      </div>

      <label class="block text-sm">
        {{ t('openMatch.noteLabel') }}
        <textarea v-model="form.note" rows="2" class="mt-1 w-full border border-brand-gray-200 p-2 text-sm" />
      </label>

      <p v-if="actionError" class="text-sm text-crimson">
        {{ actionError }}
      </p>

      <button
        type="submit"
        class="w-full bg-brand-primary py-2 text-sm font-medium text-white disabled:opacity-50"
        :disabled="actionPending || !form.slotId"
      >
        {{ t('openMatch.publishMatch') }}
      </button>
    </form>
  </div>
</template>