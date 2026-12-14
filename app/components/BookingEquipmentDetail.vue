<script setup lang="ts">
defineProps<{
  items: Array<{ name: string; quantity: number; lineTotal?: number }>
  /** When true, omit the trailing hairline under the block. */
  last?: boolean
}>()

const { t } = useI18n()
const { formatCurrency, formatNumber } = useFormatters()
</script>

<template>
  <div class="canva-detail-row canva-detail-row-stack" :class="{ 'border-b-0': last }">
    <span class="text-brand-gray-500">{{ t('owner.equipmentDetailLabel') }}</span>
    <ul class="canva-detail-equip-list" role="list">
      <li
        v-for="(row, idx) in items"
        :key="`${row.name}-${idx}`"
        class="canva-detail-equip-item"
      >
        <span class="min-w-0 flex-1 text-start font-bold text-brand-navy">{{ row.name }}</span>
        <span class="shrink-0 text-end text-xs font-bold text-brand-gray-600">
          <bdi dir="ltr" class="tabular-nums">{{ formatNumber(row.quantity) }}</bdi>
          {{ t('owner.equipmentQtyUnit') }}
          <template v-if="row.lineTotal && row.lineTotal > 0">
            <span class="px-1 text-brand-gray-400" aria-hidden="true">·</span>
            <span class="tabular-nums text-brand-navy">{{ formatCurrency(row.lineTotal) }}</span>
          </template>
        </span>
      </li>
    </ul>
  </div>
</template>
