<script setup lang="ts">
type MarketingLinkRow = {
  id: string
  code: string
  label: string
  url: string
  totals: {
    clicks: number
    uniqueVisitors: number
    bookings: number
    paidBookings: number
    revenue: number
  }
  byDay: { day: string, clicks: number, uniqueVisitors: number }[]
}

const props = defineProps<{
  mode: 'admin' | 'owner'
  clubId?: string
}>()

const { t } = useI18n()
const { formatCurrency, formatNumber } = useFormatters()
const { secret, adminFetch } = useAdminSecret()

const links = ref<MarketingLinkRow[]>([])
const pending = ref(false)
const loadError = ref('')
const newLabel = ref('')
const creating = ref(false)
const createError = ref('')
const copiedCode = ref('')

const i18nRoot = computed(() => (props.mode === 'admin' ? 'admin.marketingLinks' : 'owner.marketingLinks'))

async function load() {
  pending.value = true
  loadError.value = ''
  try {
    if (props.mode === 'admin') {
      if (!secret.value || !props.clubId) {
        links.value = []
        return
      }
      const res = await adminFetch<{ links: MarketingLinkRow[] }>(
        `/api/admin/clubs/${props.clubId}/marketing-links`,
      )
      links.value = res.links
    }
    else {
      const res = await $fetch<{ links: MarketingLinkRow[] }>('/api/owner/marketing-links')
      links.value = res.links
    }
  }
  catch {
    loadError.value = t('common.error')
  }
  finally {
    pending.value = false
  }
}

async function createLink() {
  const label = newLabel.value.trim()
  if (!label) return
  creating.value = true
  createError.value = ''
  try {
    if (props.mode === 'admin') {
      if (!props.clubId) return
      const res = await adminFetch<{ links: MarketingLinkRow[] }>(
        `/api/admin/clubs/${props.clubId}/marketing-links`,
        { method: 'POST', body: { label } },
      )
      links.value = res.links
    }
    else {
      const res = await $fetch<{ links: MarketingLinkRow[] }>('/api/owner/marketing-links', {
        method: 'POST',
        body: { label },
      })
      links.value = res.links
    }
    newLabel.value = ''
  }
  catch {
    createError.value = t('common.error')
  }
  finally {
    creating.value = false
  }
}

async function copyUrl(url: string, code: string) {
  try {
    await navigator.clipboard.writeText(url)
    copiedCode.value = code
    setTimeout(() => {
      if (copiedCode.value === code) copiedCode.value = ''
    }, 2000)
  }
  catch {
    /* ignore */
  }
}

watch(
  () => [props.clubId, secret.value] as const,
  () => { void load() },
  { immediate: true },
)
</script>

<template>
  <div class="space-y-3" :class="mode === 'owner' ? 'canva-panel' : ''">
    <div>
      <h2 class="font-bold text-brand-navy">{{ t(`${i18nRoot}.title`) }}</h2>
      <p class="mt-1 text-xs text-brand-gray-600">{{ t(`${i18nRoot}.hint`) }}</p>
    </div>

    <div class="flex flex-wrap items-end gap-2">
      <label class="block min-w-[12rem] flex-1 text-sm">
        <span class="mb-1 block text-xs text-brand-gray-600">{{ t(`${i18nRoot}.label`) }}</span>
        <input
          v-model="newLabel"
          type="text"
          class="neo-input w-full"
          :placeholder="t(`${i18nRoot}.labelPlaceholder`)"
          autocomplete="off"
        >
      </label>
      <button
        type="button"
        class="btn-primary min-h-[34px] px-4 text-xs"
        :disabled="creating || !newLabel.trim()"
        @click="createLink"
      >
        {{ t(`${i18nRoot}.create`) }}
      </button>
    </div>
    <p v-if="createError" class="text-xs font-bold text-red-700">{{ createError }}</p>
    <p v-if="loadError" class="text-xs font-bold text-red-700">{{ loadError }}</p>

    <div v-if="pending" class="text-sm text-brand-gray-600">{{ t('common.loading') }}</div>
    <p v-else-if="!links.length" class="text-sm text-brand-gray-500">{{ t(`${i18nRoot}.empty`) }}</p>

    <ul v-else class="divide-y divide-brand-gray-100">
      <li v-for="row in links" :key="row.id" class="space-y-2 py-3">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div class="min-w-0 text-start">
            <p class="text-sm font-bold text-brand-navy">{{ row.label }}</p>
            <p class="text-xs text-brand-gray-600" dir="ltr">{{ row.url }}</p>
          </div>
          <button
            type="button"
            class="btn-secondary shrink-0 px-3 py-1.5 text-xs"
            @click="copyUrl(row.url, row.code)"
          >
            {{ copiedCode === row.code ? t(`${i18nRoot}.copied`) : t(`${i18nRoot}.copy`) }}
          </button>
        </div>
        <dl class="grid grid-cols-2 gap-x-3 gap-y-1 text-xs sm:grid-cols-5">
          <div>
            <dt class="text-brand-gray-600">{{ t(`${i18nRoot}.clicks`) }}</dt>
            <dd class="font-bold tabular-nums" dir="ltr">{{ formatNumber(row.totals.clicks) }}</dd>
          </div>
          <div>
            <dt class="text-brand-gray-600">{{ t(`${i18nRoot}.uniqueVisitors`) }}</dt>
            <dd class="font-bold tabular-nums" dir="ltr">{{ formatNumber(row.totals.uniqueVisitors) }}</dd>
          </div>
          <div>
            <dt class="text-brand-gray-600">{{ t(`${i18nRoot}.bookings`) }}</dt>
            <dd class="font-bold tabular-nums" dir="ltr">{{ formatNumber(row.totals.bookings) }}</dd>
          </div>
          <div>
            <dt class="text-brand-gray-600">{{ t(`${i18nRoot}.paidBookings`) }}</dt>
            <dd class="font-bold tabular-nums" dir="ltr">{{ formatNumber(row.totals.paidBookings) }}</dd>
          </div>
          <div>
            <dt class="text-brand-gray-600">{{ t(`${i18nRoot}.revenue`) }}</dt>
            <dd class="font-bold tabular-nums" dir="ltr">{{ formatCurrency(row.totals.revenue) }}</dd>
          </div>
        </dl>
        <details v-if="row.byDay.length" class="text-xs">
          <summary class="cursor-pointer text-brand-gray-600">{{ t(`${i18nRoot}.byDay`) }}</summary>
          <ul class="mt-2 space-y-1">
            <li
              v-for="day in row.byDay"
              :key="`${row.id}-${day.day}`"
              class="flex justify-between gap-2 tabular-nums"
              dir="ltr"
            >
              <span>{{ day.day }}</span>
              <span>{{ formatNumber(day.clicks) }} / {{ formatNumber(day.uniqueVisitors) }}</span>
            </li>
          </ul>
        </details>
      </li>
    </ul>
  </div>
</template>