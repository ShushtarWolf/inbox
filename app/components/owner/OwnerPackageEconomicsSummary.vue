<script setup lang="ts">
import {
  packageClassOperatingCost,
  packageClassProfit,
  packageClubProfitPerSession,
  packageCoachPortionPerSession,
  packageCourtPortionPerSession,
  packageListSeatPrice,
  packageListSeatPricePerSession,
  type PackagePricingFields,
} from '#shared/packageSeatPayment.ts'

const props = defineProps<{
  pricing: PackagePricingFields
  sessionCount: number
  capacity: number
  enrolledRevenue: number
}>()

const { t } = useI18n()
const { formatCurrency, formatNumber } = useFormatters()

const sessions = computed(() => Math.max(0, props.sessionCount))
const listSeat = computed(() => packageListSeatPrice(props.pricing, sessions.value || 1))
const perSession = computed(() => packageListSeatPricePerSession(props.pricing))
const courtPerSession = computed(() => packageCourtPortionPerSession(props.pricing))
const coachPerSession = computed(() => packageCoachPortionPerSession(props.pricing))
const clubProfitPerSession = computed(() => packageClubProfitPerSession(props.pricing))
const operatingCost = computed(() => packageClassOperatingCost(props.pricing, sessions.value))
const enrolledProfit = computed(() =>
  packageClassProfit(props.enrolledRevenue, props.pricing, sessions.value),
)
const fullRevenue = computed(() => listSeat.value * Math.max(0, props.capacity))
const fullProfit = computed(() =>
  packageClassProfit(fullRevenue.value, props.pricing, sessions.value),
)
</script>

<template>
  <div class="venus-widget-card-accent space-y-2 p-3 text-xs">
    <OwnerPackageSectionHeading :title="t('owner.packagesPage.economicsTitle')" />
    <div class="space-y-1.5 text-brand-gray-700">
      <div class="flex items-center justify-between gap-2">
        <span class="text-brand-gray-600">{{ t('owner.packagesPage.courtFeePerSession') }}</span>
        <span class="font-bold text-brand-navy">{{ formatCurrency(courtPerSession) }}</span>
      </div>
      <div class="flex items-center justify-between gap-2">
        <span class="text-brand-gray-600">{{ t('owner.packagesPage.clubProfitPerSession') }}</span>
        <span class="font-bold text-brand-navy">{{ formatCurrency(clubProfitPerSession) }}</span>
      </div>
      <div class="flex items-center justify-between gap-2">
        <span class="text-brand-gray-600">{{ t('owner.packagesPage.coachFeePerSession') }}</span>
        <span class="font-bold text-brand-navy">{{ formatCurrency(coachPerSession) }}</span>
      </div>
      <div class="flex items-center justify-between gap-2">
        <span class="text-brand-gray-600">{{ t('owner.packagesPage.perSessionList') }}</span>
        <span class="font-bold text-brand-navy" data-package-list-per-session>{{ formatCurrency(perSession) }}</span>
      </div>
      <template v-if="sessions > 0">
        <div class="flex items-center justify-between gap-2">
          <span class="text-brand-gray-600">{{ t('owner.packagesPage.sessionCount', { count: formatNumber(sessions) }) }}</span>
          <span class="font-bold text-brand-navy">{{ formatCurrency(listSeat) }}</span>
        </div>
        <div class="border-t border-brand-gray-200 pt-2">
          <div class="flex items-center justify-between gap-2">
            <span class="text-brand-gray-600">{{ t('owner.packagesPage.operatingCost') }}</span>
            <span class="font-bold text-brand-navy">{{ formatCurrency(operatingCost) }}</span>
          </div>
          <div v-if="enrolledRevenue > 0" class="mt-1 flex items-center justify-between gap-2">
            <span class="text-brand-gray-600">{{ t('owner.packagesPage.profitEnrolled') }}</span>
            <span class="font-bold" :class="enrolledProfit >= 0 ? 'text-[#2e7d4f]' : 'text-brand-error'">
              {{ formatCurrency(enrolledProfit) }}
            </span>
          </div>
          <div class="mt-1 flex items-center justify-between gap-2">
            <span class="font-medium text-brand-navy">{{ t('owner.packagesPage.profitAtCapacity') }}</span>
            <span class="font-bold" :class="fullProfit >= 0 ? 'text-[#2e7d4f]' : 'text-brand-error'">
              {{ formatCurrency(fullProfit) }}
            </span>
          </div>
        </div>
      </template>
      <p v-else class="text-brand-gray-600">{{ t('owner.packagesPage.economicsNeedsSessions') }}</p>
    </div>
  </div>
</template>