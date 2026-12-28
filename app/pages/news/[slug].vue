<script setup lang="ts">
const { t } = useI18n()
const route = useRoute()
const localePath = useLocalePath()
const { formatDate } = useFormatters()

const slug = computed(() => String(route.params.slug || ''))
const { data: item, error } = await useFetch(() => `/api/news/${slug.value}`)

useSeoMeta({
  title: () => item.value?.titleFa || t('news.title'),
  description: () => item.value?.summaryFa || t('news.seoDescription'),
})

function sportLabel(value: string) {
  if (value === 'padel') return t('news.sportPadel')
  if (value === 'tennis') return t('news.sportTennis')
  if (value === 'table-tennis') return 'تنیس روی میز'
  if (value === 'pickleball') return 'پیکل‌بال'
  return t('news.sportBoth')
}
</script>

<template>
  <div class="tail-page-stack animate-fade-in">
    <CanvaPublicChrome back-to="/news" />
    <p v-if="error" class="text-sm text-brand-gray-600">{{ t('news.missing') }}</p>
    <article v-else-if="item" class="space-y-3 text-start">
      <p class="text-xs font-bold text-brand-primary">{{ sportLabel(item.sport) }}</p>
      <h1 class="text-xl font-bold leading-relaxed text-brand-navy">{{ item.titleFa }}</h1>
      <p class="text-xs text-brand-gray-500">{{ formatDate(item.publishedAt) }}</p>
      <p class="text-sm leading-8 text-brand-gray-700">{{ item.summaryFa }}</p>
      <p class="border-t border-brand-gray-200 pt-3 text-xs leading-relaxed text-brand-gray-500">
        {{ t('news.attribution', { source: item.sourceName }) }}
      </p>
      <NuxtLink :to="localePath('/news')" class="inline-flex text-sm font-bold text-brand-primary">
        {{ t('news.backToList') }}
      </NuxtLink>
    </article>
  </div>
</template>
