<script setup lang="ts">
const { t } = useI18n()
const localePath = useLocalePath()
const { formatDate } = useFormatters()
const sport = ref('')

const { data, pending } = await useFetch('/api/news', {
  query: computed(() => ({ limit: 1000, sport: sport.value || undefined })),
  lazy: true,
})

useSeoMeta({
  title: () => t('news.seoTitle'),
  description: () => t('news.seoDescription'),
})

function sportLabel(value: string) {
  if (value === 'padel') return t('news.sportPadel')
  if (value === 'tennis') return t('news.sportTennis')
  return t('news.sportBoth')
}
</script>

<template>
  <div class="tail-page-stack animate-fade-in">
    <CanvaPublicChrome back-to="/" />
    <header class="space-y-2 text-start">
      <h1 class="text-xl font-bold text-brand-navy">{{ t('news.title') }}</h1>
      <p class="text-sm leading-relaxed text-brand-gray-600">{{ t('news.intro') }}</p>
    </header>

    <div class="flex flex-wrap gap-2">
      <button
        v-for="option in ['', 'padel', 'tennis']"
        :key="option || 'all'"
        type="button"
        class="border border-brand-gray-200 px-3 py-1.5 text-xs font-bold"
        :class="sport === option ? 'bg-brand-primary text-white' : 'bg-white text-brand-navy'"
        @click="sport = option"
      >
        {{ option === 'padel' ? t('news.sportPadel') : option === 'tennis' ? t('news.sportTennis') : t('news.sportAll') }}
      </button>
    </div>

    <AppAsyncState :pending="pending" skeleton-variant="stat-grid">
      <p v-if="!data?.items?.length" class="text-sm text-brand-gray-600">{{ t('news.empty') }}</p>
      <ul v-else class="space-y-3">
        <li v-for="item in data.items" :key="item.slug">
          <NuxtLink :to="localePath(`/news/${item.slug}`)" class="block border border-brand-gray-200 bg-white p-4 text-start">
            <p class="text-xs font-bold text-brand-primary">{{ sportLabel(item.sport) }} · {{ item.sourceName }}</p>
            <h2 class="mt-1 text-base font-bold text-brand-navy">{{ item.titleFa }}</h2>
            <p class="mt-2 text-sm leading-relaxed text-brand-gray-600">{{ item.summaryFa }}</p>
            <p class="mt-2 text-xs text-brand-gray-500">{{ formatDate(item.publishedAt) }}</p>
          </NuxtLink>
        </li>
      </ul>
    </AppAsyncState>
  </div>
</template>
