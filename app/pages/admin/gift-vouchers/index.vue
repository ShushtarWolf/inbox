<script setup lang="ts">
import { toAsciiDigits } from '#shared/digits.ts'

definePageMeta({ layout: 'dashboard-admin', ssr: false })

const { t } = useI18n()
const { secret, clearSecret, adminFetch } = useAdminSecret()
const { formatNumber, formatCurrency, formatDate } = useFormatters()

type CampaignRow = {
  id: string
  nameFa: string
  noteFa: string | null
  budgetCapToman: number
  issuedAmountToman: number
  redeemedAmountToman: number
  codeCount: number
}

type CodeRow = {
  id: string
  code: string
  amountToman: number
  expiresAt: string
  status: 'ACTIVE' | 'REDEEMED' | 'EXPIRED' | 'REVOKED'
  campaign: { id: string; nameFa: string }
  redeemedBy: { phone: string | null; name: string } | null
  redeemedBookingId: string | null
}

const campaigns = ref<CampaignRow[]>([])
const codes = ref<CodeRow[]>([])
const pending = ref(false)
const loadError = ref('')
const issueError = ref('')
const issueOk = ref(false)
const issuing = ref(false)

const campaignName = ref('')
const campaignNote = ref('')
const budgetCap = ref('')
const selectedCampaignId = ref('')
const amountPerCode = ref('')
const expiresAt = ref('')
const issueCount = ref('1')
const customCode = ref('')
const codePrefix = ref('')
const statusFilter = ref('')
const searchQ = ref('')

const issueCountNum = computed(() => Math.max(1, Math.floor(Number(toAsciiDigits(issueCount.value.trim()) || '1'))))

const STATUS_LABEL: Record<CodeRow['status'], string> = {
  ACTIVE: 'admin.giftVouchers.statusActive',
  REDEEMED: 'admin.giftVouchers.statusRedeemed',
  EXPIRED: 'admin.giftVouchers.statusExpired',
  REVOKED: 'admin.giftVouchers.statusRevoked',
}

async function load() {
  if (!secret.value) return
  pending.value = true
  loadError.value = ''
  issueOk.value = false
  try {
    const [cRes, codeRes] = await Promise.all([
      adminFetch<{ campaigns: CampaignRow[] }>('/api/admin/gift-vouchers/campaigns'),
      adminFetch<{ codes: CodeRow[] }>('/api/admin/gift-vouchers/codes', {
        query: {
          ...(selectedCampaignId.value ? { campaignId: selectedCampaignId.value } : {}),
          ...(statusFilter.value ? { status: statusFilter.value } : {}),
          ...(searchQ.value.trim() ? { q: searchQ.value.trim() } : {}),
        },
      }),
    ])
    campaigns.value = cRes.campaigns
    codes.value = codeRes.codes
  }
  catch (err: unknown) {
    const status = (err as { statusCode?: number })?.statusCode
    if (status === 403) {
      loadError.value = t('admin.invalidSecret')
      clearSecret()
    }
    else {
      loadError.value = t('common.error')
    }
  }
  finally {
    pending.value = false
  }
}

async function issueCodes() {
  issueError.value = ''
  issueOk.value = false
  const amount = Math.floor(Number(toAsciiDigits(amountPerCode.value.trim())))
  const count = Math.floor(Number(toAsciiDigits(issueCount.value.trim()) || '1'))
  const cap = Math.floor(Number(toAsciiDigits(budgetCap.value.trim())))
  if (!amount || !expiresAt.value) {
    issueError.value = t('common.error')
    return
  }
  issuing.value = true
  try {
    await adminFetch('/api/admin/gift-vouchers/codes', {
      method: 'POST',
      body: {
        ...(selectedCampaignId.value
          ? { campaignId: selectedCampaignId.value }
          : {
              nameFa: campaignName.value.trim(),
              noteFa: campaignNote.value.trim() || undefined,
              budgetCapToman: cap,
            }),
        amountToman: amount,
        expiresAt: new Date(expiresAt.value).toISOString(),
        count,
        ...(customCode.value.trim() ? { customCode: customCode.value.trim() } : {}),
        ...(codePrefix.value.trim() ? { codePrefix: codePrefix.value.trim() } : {}),
      },
    })
    issueOk.value = true
    await load()
  }
  catch {
    issueError.value = t('common.error')
  }
  finally {
    issuing.value = false
  }
}

async function revokeCode(row: CodeRow) {
  if (row.status !== 'ACTIVE') return
  if (!import.meta.client || !window.confirm(t('admin.giftVouchers.revokeConfirm'))) return
  await adminFetch(`/api/admin/gift-vouchers/codes/${row.id}/revoke`, { method: 'POST' })
  await load()
}

watch(secret, (v) => {
  if (v) void load()
}, { immediate: true })

watch([selectedCampaignId, statusFilter], () => {
  if (secret.value) void load()
})
</script>

<template>
  <div v-if="secret" data-testid="admin-gift-vouchers-page" class="tail-page-stack space-y-6 text-start">
    <header>
      <h1 class="text-xl font-bold text-brand-navy">{{ t('admin.giftVouchers.title') }}</h1>
      <p class="mt-1 text-sm text-brand-gray-600">{{ t('admin.giftVouchers.subtitle') }}</p>
    </header>

    <p v-if="loadError" class="text-sm text-brand-primary">{{ loadError }}</p>

    <section class="admin-panel space-y-3 p-4">
      <h2 class="text-sm font-bold text-brand-navy">{{ t('admin.giftVouchers.issueSubmit') }}</h2>
      <div class="grid gap-3 md:grid-cols-2">
        <label class="block text-xs font-bold text-brand-gray-600">
          {{ t('admin.giftVouchers.filterCampaign') }}
          <select v-model="selectedCampaignId" class="admin-input mt-1 w-full">
            <option value="">{{ t('admin.giftVouchers.newCampaignOption') }}</option>
            <option v-for="c in campaigns" :key="c.id" :value="c.id">{{ c.nameFa }}</option>
          </select>
        </label>
        <template v-if="!selectedCampaignId">
          <label class="block text-xs font-bold text-brand-gray-600">
            {{ t('admin.giftVouchers.campaignName') }}
            <input v-model="campaignName" type="text" class="admin-input mt-1 w-full" data-testid="admin-gift-vouchers-campaign-name">
          </label>
          <label class="block text-xs font-bold text-brand-gray-600">
            {{ t('admin.giftVouchers.budgetCap') }}
            <input v-model="budgetCap" type="text" inputmode="numeric" class="admin-input mt-1 w-full" dir="ltr" data-testid="admin-gift-vouchers-budget-cap">
          </label>
          <label class="block text-xs font-bold text-brand-gray-600 md:col-span-2">
            {{ t('admin.giftVouchers.campaignNote') }}
            <input v-model="campaignNote" type="text" class="admin-input mt-1 w-full">
          </label>
        </template>
        <label class="block text-xs font-bold text-brand-gray-600">
          {{ t('admin.giftVouchers.amountPerCode') }}
          <input v-model="amountPerCode" type="text" inputmode="numeric" class="admin-input mt-1 w-full" dir="ltr" data-testid="admin-gift-vouchers-amount">
        </label>
        <label class="block text-xs font-bold text-brand-gray-600">
          {{ t('admin.giftVouchers.expiresAt') }}
          <input v-model="expiresAt" type="datetime-local" class="admin-input mt-1 w-full" dir="ltr" data-testid="admin-gift-vouchers-expires-at">
        </label>
        <label class="block text-xs font-bold text-brand-gray-600">
          {{ t('admin.giftVouchers.issueCount') }}
          <input v-model="issueCount" type="text" inputmode="numeric" class="admin-input mt-1 w-full" dir="ltr" data-testid="admin-gift-vouchers-count">
        </label>
        <label v-if="issueCountNum === 1" class="block text-xs font-bold text-brand-gray-600 md:col-span-2">
          {{ t('admin.giftVouchers.customCode') }}
          <input
            v-model="customCode"
            type="text"
            class="admin-input mt-1 w-full"
            dir="ltr"
            data-testid="admin-gift-vouchers-custom-code"
            :placeholder="t('admin.giftVouchers.customCodePlaceholder')"
          >
          <span class="mt-1 block text-[11px] font-normal text-brand-gray-500">{{ t('admin.giftVouchers.customCodeHint') }}</span>
        </label>
        <label v-else class="block text-xs font-bold text-brand-gray-600 md:col-span-2">
          {{ t('admin.giftVouchers.codePrefix') }}
          <input
            v-model="codePrefix"
            type="text"
            class="admin-input mt-1 w-full"
            dir="ltr"
            data-testid="admin-gift-vouchers-code-prefix"
            :placeholder="t('admin.giftVouchers.codePrefixPlaceholder')"
          >
          <span class="mt-1 block text-[11px] font-normal text-brand-gray-500">{{ t('admin.giftVouchers.codePrefixHint') }}</span>
        </label>
      </div>
      <p v-if="issueError" class="text-xs text-brand-primary">{{ issueError }}</p>
      <p v-if="issueOk" class="text-xs text-brand-green">{{ t('admin.giftVouchers.issueOk') }}</p>
      <button
        type="button"
        class="admin-btn-primary"
        :disabled="issuing || pending"
        data-testid="admin-gift-vouchers-issue"
        @click="issueCodes"
      >
        {{ issuing ? t('common.loading') : t('admin.giftVouchers.issueSubmit') }}
      </button>
    </section>

    <section class="admin-panel space-y-3 p-4">
      <div class="flex flex-wrap items-end gap-3">
        <h2 class="text-sm font-bold text-brand-navy">{{ t('admin.giftVouchers.listTitle') }}</h2>
        <label class="text-xs">
          {{ t('admin.giftVouchers.filterStatus') }}
          <select v-model="statusFilter" class="admin-input ms-2">
            <option value="">{{ t('common.all') }}</option>
            <option value="ACTIVE">{{ t('admin.giftVouchers.statusActive') }}</option>
            <option value="REDEEMED">{{ t('admin.giftVouchers.statusRedeemed') }}</option>
            <option value="EXPIRED">{{ t('admin.giftVouchers.statusExpired') }}</option>
            <option value="REVOKED">{{ t('admin.giftVouchers.statusRevoked') }}</option>
          </select>
        </label>
        <label class="flex-1 text-xs">
          {{ t('admin.giftVouchers.searchCode') }}
          <input
            v-model="searchQ"
            type="search"
            class="admin-input mt-1 w-full max-w-xs"
            dir="ltr"
            @keydown.enter.prevent="load()"
          >
        </label>
        <button type="button" class="admin-btn-secondary" @click="load()">{{ t('common.search') }}</button>
      </div>

      <div class="overflow-x-auto">
        <table class="admin-table w-full min-w-[640px] text-sm">
          <thead>
            <tr>
              <th>{{ t('admin.giftVouchers.colCode') }}</th>
              <th>{{ t('admin.giftVouchers.colAmount') }}</th>
              <th>{{ t('admin.giftVouchers.colExpiry') }}</th>
              <th>{{ t('admin.giftVouchers.colCampaign') }}</th>
              <th>{{ t('admin.giftVouchers.colStatus') }}</th>
              <th>{{ t('admin.giftVouchers.colRedeemedBy') }}</th>
              <th />
            </tr>
          </thead>
          <tbody data-testid="admin-gift-vouchers-table-body">
            <tr v-for="row in codes" :key="row.id">
              <td><bdi dir="ltr">{{ row.code }}</bdi></td>
              <td dir="ltr">{{ formatCurrency(row.amountToman) }}</td>
              <td dir="ltr">{{ formatDate(row.expiresAt) }}</td>
              <td>{{ row.campaign.nameFa }}</td>
              <td>{{ t(STATUS_LABEL[row.status]) }}</td>
              <td>
                <bdi v-if="row.redeemedBy?.phone" dir="ltr">{{ row.redeemedBy.phone }}</bdi>
                <span v-else>—</span>
              </td>
              <td>
                <button
                  v-if="row.status === 'ACTIVE'"
                  type="button"
                  class="text-xs font-bold text-brand-primary"
                  :data-testid="`admin-gift-revoke-${row.id}`"
                  @click="revokeCode(row)"
                >
                  {{ t('admin.giftVouchers.revoke') }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <p v-for="c in campaigns" :key="`bud-${c.id}`" class="text-xs text-brand-gray-600">
        {{ c.nameFa }} — {{ t('admin.giftVouchers.issuedOfBudget') }}:
        <span dir="ltr">{{ formatCurrency(c.issuedAmountToman) }} / {{ formatCurrency(c.budgetCapToman) }}</span>
        · {{ t('admin.giftVouchers.redeemedTotal') }}:
        <span dir="ltr">{{ formatCurrency(c.redeemedAmountToman) }}</span>
      </p>
    </section>
  </div>
</template>