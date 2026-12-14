<script setup lang="ts">
import { toAsciiDigits } from '#shared/digits.ts'

definePageMeta({ layout: 'dashboard-admin', ssr: false })

const { t } = useI18n()
const localePath = useLocalePath()
const route = useRoute()
const { localizedField } = useLocalizedField()
const { secret, clearSecret, adminFetch } = useAdminSecret()
const { formatCurrency, formatNumber, formatDate, formatPhone } = useFormatters()

type ClubDetail = {
  id: string
  slug: string
  nameFa: string
  nameEn: string
  city: string
  district: string | null
  addressFa: string
  status: 'PENDING' | 'ACTIVE' | 'SUSPENDED'
  isUnlisted: boolean
  phone: string | null
  openHour: number
  closeHour: number
  priceFrom: number
  priceTo: number | null
  owner: { id: string; email: string; name: string; phone: string | null; disabledAt: string | null } | null
  courts: { id: string; nameFa: string; nameEn: string; sport: { slug: string; nameFa: string } }[]
  staff: { role: string; user: { id: string; email: string; name: string } }[]
  courtCount: number
  mediaCount: number
  bookingCount: number
  paidIpgAmount: number
  paidOnSiteAmount: number
  sheba: string | null
  commission: { clubBps: number | null; defaultBps: number; effectiveBps: number }
  wallet: {
    balance: number
    pendingWithdrawCount: number
    pendingWithdrawAmount: number
    pendingWithdraws: { id: string; amount: number; shebaSnapshot: string; createdAt: string }[]
    transactions: { id: string; amount: number; type: string; note: string | null; createdAt: string }[]
  }
}

const club = ref<ClubDetail | null>(null)
const pending = ref(false)
const loadError = ref('')
const updating = ref(false)
const savingUnlisted = ref(false)
const unlistedError = ref('')

async function load() {
  if (!secret.value) return
  const id = String(route.params.id || '')
  if (!id) return
  pending.value = true
  loadError.value = ''
  try {
    club.value = await adminFetch<ClubDetail>(`/api/admin/clubs/${id}`)
  } catch (err: unknown) {
    const status = (err as { statusCode?: number })?.statusCode
    if (status === 403) {
      loadError.value = t('admin.invalidSecret')
      clearSecret()
    } else if (status === 404) {
      loadError.value = t('admin.clubNotFound')
    } else {
      loadError.value = t('common.error')
    }
  } finally {
    pending.value = false
  }
}

async function saveUnlisted(isUnlisted: boolean) {
  if (!club.value) return
  unlistedError.value = ''
  savingUnlisted.value = true
  try {
    await adminFetch(`/api/admin/clubs/${club.value.id}/unlisted`, {
      method: 'PATCH',
      body: { isUnlisted },
    })
    await load()
  } catch {
    unlistedError.value = t('common.error')
  } finally {
    savingUnlisted.value = false
  }
}

async function setStatus(status: ClubDetail['status']) {
  if (!club.value) return
  updating.value = true
  try {
    await adminFetch(`/api/admin/clubs/${club.value.id}/status`, {
      method: 'PATCH',
      body: { status },
    })
    await load()
  } catch {
    loadError.value = t('common.error')
  } finally {
    updating.value = false
  }
}

const commissionPercent = ref('')
const commissionError = ref('')
const savingCommission = ref(false)

const deleteOpen = ref(false)
const deletePending = ref(false)
const deleteError = ref('')

const deleteConfirmBody = computed(() =>
  club.value ? t('admin.deleteClubConfirmBody', { name: localizedField(club.value, 'nameFa', 'nameEn') }) : '',
)

async function confirmDeleteClub() {
  if (!club.value) return
  deleteError.value = ''
  deletePending.value = true
  try {
    await adminFetch(`/api/admin/clubs/${club.value.id}`, { method: 'DELETE' })
    deleteOpen.value = false
    await navigateTo(localePath('/admin/clubs'))
  } catch (err: unknown) {
    const status = (err as { statusCode?: number; statusMessage?: string })?.statusCode
    const message = (err as { statusMessage?: string })?.statusMessage
    if (status === 409 && message) {
      deleteError.value = message
    } else {
      deleteError.value = t('common.error')
    }
  } finally {
    deletePending.value = false
  }
}

watch(club, (value) => {
  const bps = value?.commission.clubBps
  commissionPercent.value = bps == null ? '' : String(bps / 100)
})

function formatBpsPercent(bps: number) {
  return `${formatNumber(bps / 100)}٪`
}

async function saveCommission(useDefault = false) {
  if (!club.value) return
  commissionError.value = ''
  let commissionBps: number | null = null
  if (!useDefault && commissionPercent.value.trim() !== '') {
    const pct = Number(toAsciiDigits(commissionPercent.value.trim()))
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      commissionError.value = t('admin.commissionInvalid')
      return
    }
    commissionBps = Math.round(pct * 100)
  }
  savingCommission.value = true
  try {
    await adminFetch(`/api/admin/clubs/${club.value.id}/commission`, {
      method: 'PATCH',
      body: { commissionBps },
    })
    await load()
  } catch {
    commissionError.value = t('common.error')
  } finally {
    savingCommission.value = false
  }
}

watch(secret, (value) => {
  if (value) load()
}, { immediate: true })

watch(() => route.params.id, () => {
  if (secret.value) load()
})

function walletTxLabel(type: string) {
  const key = `admin.walletTx.${type}`
  const translated = t(key)
  return translated === key ? type : translated
}
</script>

<template>
  <div class="tail-page-stack">
    <div class="flex flex-wrap items-center gap-3">
      <NuxtLink :to="localePath('/admin/clubs')" class="text-sm font-bold text-brand-navy underline">
        {{ t('admin.backToClubs') }}
      </NuxtLink>
    </div>

    <AppAsyncState :pending="pending" :error="loadError ? new Error(loadError) : null" skeleton-variant="default">
      <div v-if="club" class="space-y-6">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 class="tail-page-title">{{ localizedField(club, 'nameFa', 'nameEn') }}</h1>
            <p class="mt-1 text-sm text-brand-gray-600" dir="ltr">{{ club.slug }}</p>
            <p class="mt-1 text-sm text-brand-gray-600">{{ club.city }}{{ club.district ? ` · ${club.district}` : '' }}</p>
            <div class="mt-2 flex flex-wrap gap-x-4 gap-y-1">
              <NuxtLink
                :to="localePath({ path: '/admin/calendar', query: { clubSlug: club.slug } })"
                class="text-xs font-bold text-brand-primary underline"
              >
                {{ t('admin.calendarLink') }}
              </NuxtLink>
              <NuxtLink
                :to="localePath({ path: '/admin/calendar-sources', query: { clubSlug: club.slug } })"
                class="text-xs font-bold text-brand-primary underline"
              >
                {{ t('admin.calendarSourcesLink') }}
              </NuxtLink>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <span
              class="px-3 py-1 text-xs font-bold"
              style="border-radius: 2px;"
              :class="{
                'bg-green-100 text-green-800': club.status === 'ACTIVE',
                'bg-amber-100 text-amber-800': club.status === 'PENDING',
                'bg-red-100 text-red-800': club.status === 'SUSPENDED',
              }"
            >
              {{ t(`admin.clubStatus.${club.status.toLowerCase()}`) }}
            </span>
            <span
              v-if="club.isUnlisted"
              class="bg-brand-gray-200 px-3 py-1 text-xs font-bold text-brand-navy"
              style="border-radius: 2px;"
            >
              {{ t('admin.clubUnlistedBadge') }}
            </span>
          </div>
        </div>

        <div class="flex flex-wrap gap-2">
          <button
            v-if="club.status !== 'ACTIVE'"
            type="button"
            class="bg-brand-primary px-4 py-2 text-xs font-bold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:bg-brand-gray-300 disabled:text-brand-gray-600"
            style="border-radius: 2px;"
            :disabled="updating"
            @click="setStatus('ACTIVE')"
          >
            {{ t('admin.activate') }}
          </button>
          <button
            v-if="club.status === 'ACTIVE'"
            type="button"
            class="border border-brand-gray-300 bg-white px-4 py-2 text-xs font-bold text-red-700 transition hover:border-red-300 disabled:cursor-not-allowed disabled:opacity-60"
            style="border-radius: 2px;"
            :disabled="updating"
            @click="setStatus('SUSPENDED')"
          >
            {{ t('admin.suspend') }}
          </button>
          <button
            v-if="club.status === 'SUSPENDED'"
            type="button"
            class="border border-brand-gray-300 bg-white px-4 py-2 text-xs font-bold text-brand-navy transition hover:border-brand-primary/40 disabled:cursor-not-allowed disabled:opacity-60"
            style="border-radius: 2px;"
            :disabled="updating"
            @click="setStatus('PENDING')"
          >
            {{ t('admin.markPending') }}
          </button>
        </div>

        <div class="tail-card-grid-3">
          <div class="tail-card">
            <h2 class="tail-section-title mb-3">{{ t('admin.clubDetails') }}</h2>
            <ul class="space-y-2 text-sm">
              <li class="flex justify-between gap-2"><span>{{ t('admin.address') }}</span><span class="text-end">{{ club.addressFa }}</span></li>
              <li v-if="club.phone" class="flex justify-between gap-2"><span>{{ t('admin.phone') }}</span><span dir="ltr">{{ formatPhone(club.phone) }}</span></li>
              <li class="flex justify-between gap-2"><span>{{ t('admin.hours') }}</span><span dir="ltr">{{ formatNumber(club.openHour) }}–{{ formatNumber(club.closeHour) }}</span></li>
              <li class="flex justify-between gap-2"><span>{{ t('admin.priceFrom') }}</span><span dir="ltr">{{ formatCurrency(club.priceFrom) }}</span></li>
            </ul>
          </div>
          <div class="tail-card">
            <h2 class="tail-section-title mb-3">{{ t('admin.owner') }}</h2>
            <template v-if="club.owner">
              <p class="font-bold">{{ club.owner.name }}</p>
              <p class="text-sm text-brand-gray-600" dir="ltr">{{ club.owner.email }}</p>
              <p v-if="club.owner.phone" class="text-sm text-brand-gray-600" dir="ltr">{{ formatPhone(club.owner.phone) }}</p>
              <p v-if="club.owner.disabledAt" class="mt-2 text-xs font-bold text-red-700">{{ t('admin.userDisabled') }}</p>
            </template>
            <p v-else class="text-sm text-brand-gray-500">—</p>
          </div>
          <div class="tail-card">
            <h2 class="tail-section-title mb-3">{{ t('admin.metrics.bookings') }}</h2>
            <ul class="space-y-2 text-sm">
              <li class="flex justify-between gap-2"><span>{{ t('admin.metrics.bookings') }}</span><strong dir="ltr">{{ formatNumber(club.bookingCount) }}</strong></li>
              <li class="flex justify-between gap-2"><span>{{ t('admin.paymentChannelIpg') }}</span><strong dir="ltr">{{ formatCurrency(club.paidIpgAmount) }}</strong></li>
              <li class="flex justify-between gap-2"><span>{{ t('admin.paymentChannelOnSite') }}</span><strong dir="ltr">{{ formatCurrency(club.paidOnSiteAmount) }}</strong></li>
              <li class="flex justify-between gap-2"><span>{{ t('admin.courts') }}</span><strong dir="ltr">{{ formatNumber(club.courtCount) }}</strong></li>
              <li class="flex justify-between gap-2"><span>{{ t('admin.media') }}</span><strong dir="ltr">{{ formatNumber(club.mediaCount) }}</strong></li>
            </ul>
          </div>
        </div>

        <div class="tail-card">
          <h2 class="tail-section-title mb-2">{{ t('admin.clubUnlistedToggle') }}</h2>
          <p class="text-xs text-brand-gray-600">{{ t('admin.clubUnlistedHint') }}</p>
          <label class="mt-3 flex cursor-pointer items-start gap-2 text-sm">
            <input
              type="checkbox"
              class="mt-0.5"
              :checked="club.isUnlisted"
              :disabled="savingUnlisted"
              @change="saveUnlisted(($event.target as HTMLInputElement).checked)"
            >
            <span>{{ t('admin.clubUnlistedToggle') }}</span>
          </label>
          <p v-if="unlistedError" class="mt-2 text-xs font-bold text-red-700">{{ unlistedError }}</p>
        </div>

        <ClubMarketingLinksPanel
          v-if="club"
          mode="admin"
          :club-id="club.id"
          class="tail-card"
        />

        <div class="tail-card">
          <h2 class="tail-section-title mb-2">{{ t('admin.commissionTitle') }}</h2>
          <p class="text-xs text-brand-gray-600">
            {{ t('admin.commissionHint', { rate: formatBpsPercent(club.commission.defaultBps) }) }}
          </p>
          <p class="mt-2 text-sm">
            {{ t('admin.commissionEffective') }}:
            <strong class="tabular-nums">{{ formatBpsPercent(club.commission.effectiveBps) }}</strong>
            <span v-if="club.commission.clubBps == null" class="ms-1 text-xs text-brand-gray-500">({{ t('admin.commissionDefaultTag') }})</span>
          </p>
          <div class="mt-3 flex flex-wrap items-end gap-2">
            <label for="club-commission-percent" class="text-xs font-bold text-brand-gray-600">
              {{ t('admin.commissionPercent') }}
              <input
                id="club-commission-percent"
                v-model="commissionPercent"
                type="text"
                inputmode="decimal"
                dir="ltr"
                class="mt-1 block w-28 border border-brand-gray-300 px-3 py-2 text-sm tabular-nums"
                style="border-radius: 0;"
              >
            </label>
            <button
              type="button"
              class="bg-brand-primary px-4 py-2 text-xs font-bold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
              style="border-radius: 0;"
              :disabled="savingCommission"
              @click="saveCommission()"
            >
              {{ t('admin.commissionSave') }}
            </button>
            <button
              v-if="club.commission.clubBps != null"
              type="button"
              class="border border-brand-gray-300 bg-white px-4 py-2 text-xs font-bold text-brand-navy disabled:cursor-not-allowed disabled:opacity-60"
              style="border-radius: 0;"
              :disabled="savingCommission"
              @click="saveCommission(true)"
            >
              {{ t('admin.commissionUseDefault') }}
            </button>
          </div>
          <p v-if="commissionError" class="mt-2 text-xs font-bold text-red-700">{{ commissionError }}</p>
        </div>

        <div class="tail-card">
          <h2 class="tail-section-title mb-3">{{ t('admin.clubWalletTitle') }}</h2>
          <ul class="space-y-2 text-sm">
            <li class="flex justify-between gap-2">
              <span>{{ t('admin.clubWalletBalance') }}</span>
              <strong dir="ltr">{{ formatCurrency(club.wallet.balance) }}</strong>
            </li>
            <li class="flex justify-between gap-2">
              <span>{{ t('admin.withdrawSheba') }}</span>
              <span class="font-mono text-xs" dir="ltr">{{ club.sheba || '—' }}</span>
            </li>
            <li class="flex justify-between gap-2">
              <NuxtLink :to="localePath('/admin/withdrawals')" class="underline">{{ t('admin.metrics.pendingWithdrawals') }}</NuxtLink>
              <strong dir="ltr">{{ formatNumber(club.wallet.pendingWithdrawCount) }} · {{ formatCurrency(club.wallet.pendingWithdrawAmount) }}</strong>
            </li>
          </ul>
          <ul v-if="club.wallet.pendingWithdraws.length" class="mt-3 divide-y divide-brand-gray-50 text-xs">
            <li v-for="row in club.wallet.pendingWithdraws" :key="row.id" class="flex justify-between gap-2 py-2">
              <span dir="ltr">{{ formatDate(row.createdAt) }}</span>
              <span class="tabular-nums font-bold" dir="ltr">{{ formatCurrency(row.amount) }}</span>
            </li>
          </ul>
          <h3 class="mt-4 text-xs font-bold text-brand-gray-600">{{ t('admin.clubWalletTx') }}</h3>
          <ul v-if="club.wallet.transactions.length" class="mt-1 divide-y divide-brand-gray-50 text-xs">
            <li v-for="tx in club.wallet.transactions" :key="tx.id" class="flex justify-between gap-2 py-2">
              <span>
                {{ walletTxLabel(tx.type) }}
                <span v-if="tx.note" class="text-brand-gray-500"> · {{ tx.note }}</span>
              </span>
              <span class="tabular-nums" dir="ltr">{{ formatCurrency(tx.amount) }}</span>
            </li>
          </ul>
          <p v-else class="mt-1 text-sm text-brand-gray-500">{{ t('common.empty') }}</p>
        </div>

        <div class="tail-card">
          <h2 class="tail-section-title mb-3">{{ t('admin.courts') }}</h2>
          <ul v-if="club.courts.length" class="divide-y divide-brand-gray-50 text-sm">
            <li v-for="court in club.courts" :key="court.id" class="flex justify-between gap-2 py-2">
              <span>{{ localizedField(court, 'nameFa', 'nameEn') }}</span>
              <span class="text-brand-gray-600">{{ court.sport.nameFa }}</span>
            </li>
          </ul>
          <p v-else class="text-sm text-brand-gray-500">{{ t('common.empty') }}</p>
        </div>

        <div class="tail-card">
          <h2 class="tail-section-title mb-3">{{ t('admin.staff') }}</h2>
          <ul v-if="club.staff.length" class="divide-y divide-brand-gray-50 text-sm">
            <li v-for="member in club.staff" :key="member.user.id" class="flex flex-wrap justify-between gap-2 py-2">
              <span>
                <span class="font-bold">{{ member.user.name }}</span>
                <span class="ms-2 text-brand-gray-600" dir="ltr">{{ member.user.email }}</span>
              </span>
              <span class="text-brand-gray-600">{{ member.role }}</span>
            </li>
          </ul>
          <p v-else class="text-sm text-brand-gray-500">{{ t('common.empty') }}</p>
        </div>

        <div class="tail-card border border-red-200">
          <h2 class="tail-section-title mb-2 text-red-800">{{ t('admin.deleteClub') }}</h2>
          <p class="text-xs text-brand-gray-600">{{ t('admin.deleteClubConfirmBody', { name: localizedField(club, 'nameFa', 'nameEn') }) }}</p>
          <button
            type="button"
            class="mt-3 border border-red-300 bg-white px-4 py-2 text-xs font-bold text-red-800 transition hover:border-red-400 disabled:cursor-not-allowed disabled:opacity-60"
            style="border-radius: 0;"
            :disabled="deletePending"
            @click="deleteOpen = true"
          >
            {{ t('admin.deleteClub') }}
          </button>
        </div>
      </div>
    </AppAsyncState>

    <CanvaConfirmSheet
      :open="deleteOpen"
      :title="t('admin.deleteClubConfirmTitle')"
      :body="deleteConfirmBody"
      :confirm-label="t('admin.deleteClub')"
      :dismiss-label="t('common.close')"
      :pending="deletePending"
      danger
      @confirm="confirmDeleteClub"
      @close="deleteOpen = false; deleteError = ''"
    >
      <p v-if="deleteError" class="venus-alert-error text-start text-xs" role="alert">{{ deleteError }}</p>
    </CanvaConfirmSheet>
  </div>
</template>
