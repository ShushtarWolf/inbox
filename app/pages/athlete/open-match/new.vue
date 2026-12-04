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

const canLoadSlots = computed(() => openMatchGateEnabled.value && Boolean(clubSlug.value))

type SlotRow = {
  id: string
  date: string
  startTime: string
  endTime: string
  price: number
  courtNameFa: string
  sportId: string
  sportSlug?: string
}

const { data: slotsPayload, pending, execute: loadSlots } = useAuthedFetch<{
  club: { nameFa: string, nameEn?: string | null, slug: string }
  slots: SlotRow[]
}>(() => (canLoadSlots.value ? `/api/open-matches/slots?club=${encodeURIComponent(clubSlug.value)}` : null), {
  immediate: false,
  lazy: true,
})

watch(canLoadSlots, (on) => {
  if (on) loadSlots()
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

const clubNameFa = computed(() => slotsPayload.value?.club?.nameFa?.trim() || '')

const slots = computed(() => slotsPayload.value?.slots || [])

function defaultMaxForSport(slug?: string) {
  const key = (slug || '').trim().toLowerCase()
  if (key === 'table-tennis' || key === 'badminton' || key === 'squash') return 2
  return 4
}

function slotOptionLabel(s: { courtNameFa: string, date: string, startTime: string }) {
  const parts: string[] = []
  if (clubNameFa.value) parts.push(clubNameFa.value)
  if (s.date) parts.push(formatIsoDate(s.date))
  parts.push(s.courtNameFa)
  const head = parts.join(' · ')
  const time = formatTimeLabel(s.startTime)
  return `${head} — ${time}`
}

watch(slots, (list) => {
  if (!form.slotId && list[0]) {
    form.slotId = list[0].id
    form.sportId = list[0].sportId
    form.maxPlayers = defaultMaxForSport(list[0].sportSlug)
  }
}, { immediate: true })

watch(() => form.slotId, (id) => {
  const row = slots.value.find((s) => s.id === id)
  if (row) {
    form.sportId = row.sportId
    form.maxPlayers = defaultMaxForSport(row.sportSlug)
  }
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
  if (!form.slotId) {
    actionError.value = t('openMatch.selectSlot')
    return
  }
  if (form.minLevel > form.maxLevel) {
    actionError.value = t('openMatch.errors.levelRangeInvalid')
    return
  }
  const maxPlayers = Math.max(2, Math.min(8, Math.floor(Number(form.maxPlayers) || 2)))
  form.maxPlayers = maxPlayers
  actionPending.value = true
  try {
    const result = await $fetch<{
      openMatch: { id: string }
      hostParticipantId?: string | null
      hostPaymentId?: string | null
    }>('/api/open-matches', {
      method: 'POST',
      body: { ...form, maxPlayers },
    })
    if (result.hostParticipantId && result.hostPaymentId) {
      try {
        await refreshWallet()
        const slot = slots.value.find((s) => s.id === form.slotId)
        const shareGuess = slot?.price ? Math.floor(slot.price / maxPlayers) : 0
        const useWallet = resolveUseWalletMode(shareGuess)
        await startCheckout({ openMatchParticipantId: result.hostParticipantId, useWallet })
        return
      } catch (payErr) {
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

    <CanvaEmptyState
      v-else-if="!slots.length"
      :title="t('openMatch.noFutureSlots')"
      icon="groups"
    />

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
        <textarea v-model="form.note" rows="2" maxlength="500" class="mt-1 w-full border border-brand-gray-200 p-2 text-sm" />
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
