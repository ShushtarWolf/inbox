<script setup lang="ts">
type NewsListItem = {
  slug: string
  sport: string
  titleFa: string
  summaryFa: string
  sourceName: string
  publishedAt: string
  imageUrl?: string | null
}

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

const items = computed(() => (data.value?.items || []) as NewsListItem[])
const featured = computed(() => items.value[0] || null)
const latest = computed(() => items.value.slice(1, 4))
const rest = computed(() => items.value.slice(4))

function sportLabel(value: string) {
  if (value === 'padel') return t('news.sportPadel')
  if (value === 'tennis') return t('news.sportTennis')
  if (value === 'table-tennis') return 'تنیس روی میز'
  if (value === 'pickleball') return 'پیکل‌بال'
  return t('news.sportBoth')
}

function storyTo(slug: string) {
  return localePath(`/news/${slug}`)
}
</script>

<template>
  <div class="tail-page-stack news-list-page animate-fade-in">
    <CanvaPublicChrome back-to="/" />

    <header class="news-list-head">
      <div class="news-list-head__copy text-start">
        <h1 class="news-list-head__title">{{ t('news.title') }}</h1>
        <p class="news-list-head__intro">{{ t('news.intro') }}</p>
      </div>
      <div class="news-list-filters">
        <button
          v-for="option in ['', 'padel', 'tennis']"
          :key="option || 'all'"
          type="button"
          class="news-list-filter"
          :class="sport === option ? 'news-list-filter--active' : ''"
          @click="sport = option"
        >
          {{ option === 'padel' ? t('news.sportPadel') : option === 'tennis' ? t('news.sportTennis') : t('news.sportAll') }}
        </button>
      </div>
    </header>

    <AppAsyncState :pending="pending" skeleton-variant="stat-grid">
      <p v-if="!items.length" class="text-sm text-brand-gray-600">{{ t('news.empty') }}</p>

      <template v-else>
        <section v-if="featured" class="news-list-hero">
          <NuxtLink :to="storyTo(featured.slug)" class="news-list-feature">
            <NewsListPhoto
              class="news-list-feature__photo"
              :src="featured.imageUrl"
              :sport="featured.sport"
              :source-name="featured.sourceName"
              :alt="featured.titleFa"
              eager
            />
            <div class="news-list-feature__shade pointer-events-none" />
            <div class="news-list-feature__copy">
              <div class="news-list-feature__badges">
                <span class="news-list-badge news-list-badge--sport">{{ sportLabel(featured.sport) }}</span>
                <span class="news-list-badge news-list-badge--source">{{ featured.sourceName }}</span>
              </div>
              <h2 class="news-list-feature__title">{{ featured.titleFa }}</h2>
              <p class="news-list-feature__summary">{{ featured.summaryFa }}</p>
              <p class="news-list-feature__date">{{ formatDate(featured.publishedAt) }}</p>
            </div>
          </NuxtLink>

          <aside v-if="latest.length" class="news-list-latest">
            <h2 class="news-list-section-title">{{ t('news.latest') }}</h2>
            <ul class="news-list-latest__list">
              <li v-for="item in latest" :key="item.slug">
                <NuxtLink :to="storyTo(item.slug)" class="news-list-latest__item">
                  <div class="news-list-latest__copy text-start">
                    <p class="news-list-kicker">{{ item.sourceName }}</p>
                    <h3 class="news-list-latest__title">{{ item.titleFa }}</h3>
                    <p class="news-list-latest__date">{{ formatDate(item.publishedAt) }}</p>
                  </div>
                  <NewsListPhoto
                    class="news-list-latest__thumb"
                    :src="item.imageUrl"
                    :sport="item.sport"
                    :source-name="item.sourceName"
                    :alt="item.titleFa"
                  />
                </NuxtLink>
              </li>
            </ul>
          </aside>
        </section>

        <section v-if="rest.length" class="news-list-all">
          <h2 class="news-list-section-title">{{ t('news.allNews') }}</h2>
          <ul class="news-list-grid">
            <li v-for="item in rest" :key="item.slug">
              <NuxtLink :to="storyTo(item.slug)" class="news-list-card">
                <div class="news-list-card__media">
                  <NewsListPhoto
                    class="news-list-card__photo"
                    :src="item.imageUrl"
                    :sport="item.sport"
                    :source-name="item.sourceName"
                    :alt="item.titleFa"
                  />
                  <span class="news-list-badge news-list-badge--sport news-list-card__badge">{{ sportLabel(item.sport) }}</span>
                </div>
                <div class="news-list-card__body text-start">
                  <p class="news-list-kicker">{{ item.sourceName }}</p>
                  <h3 class="news-list-card__title">{{ item.titleFa }}</h3>
                  <p class="news-list-card__summary">{{ item.summaryFa }}</p>
                  <p class="news-list-card__date">{{ formatDate(item.publishedAt) }}</p>
                </div>
              </NuxtLink>
            </li>
          </ul>
        </section>
      </template>
    </AppAsyncState>
  </div>
</template>

<style scoped>
.news-list-page {
  --news-line: rgba(44, 44, 42, 0.08);
  --news-red: #c41e1e;
  --news-ink: #2c2c2a;
  --news-muted: #6b6b67;
}

.news-list-head {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.news-list-head__title {
  margin: 0;
  color: var(--news-ink);
  font-size: 22px;
  font-weight: 800;
  line-height: 1.4;
}

.news-list-head__intro {
  margin: 6px 0 0;
  color: var(--news-muted);
  font-size: 13px;
  line-height: 1.8;
}

.news-list-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.news-list-filter {
  border: 1px solid #d4d2ce;
  background: #fff;
  color: var(--news-ink);
  padding: 6px 14px;
  font-size: 12px;
  font-weight: 700;
}

.news-list-filter--active {
  border-color: var(--news-red);
  background: var(--news-red);
  color: #fff;
}

.news-list-hero {
  display: grid;
  gap: 16px;
}

.news-list-feature {
  position: relative;
  display: block;
  min-height: 280px;
  overflow: hidden;
  background: #2c2c2a;
  color: #fff;
}

.news-list-feature__photo {
  position: absolute;
  inset: 0;
}

.news-list-feature__photo :deep(.news-list-photo),
.news-list-feature__photo :deep(.news-list-photo__img),
.news-list-feature__photo :deep(.news-list-photo__fallback) {
  height: 100%;
}

.news-list-feature__shade {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(20, 20, 18, 0.08) 20%, rgba(20, 20, 18, 0.82) 100%);
}

.news-list-feature__copy {
  position: relative;
  z-index: 1;
  display: flex;
  min-height: 280px;
  flex-direction: column;
  justify-content: flex-end;
  gap: 8px;
  padding: 16px;
  text-align: start;
}

.news-list-feature__badges {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.news-list-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  font-size: 11px;
  font-weight: 700;
  line-height: 1.6;
}

.news-list-badge--sport {
  background: var(--news-red);
  color: #fff;
}

.news-list-badge--source {
  background: rgba(44, 44, 42, 0.82);
  color: #fff;
}

.news-list-feature__title {
  margin: 0;
  color: #fff;
  font-size: 20px;
  font-weight: 800;
  line-height: 1.55;
}

.news-list-feature__summary {
  display: -webkit-box;
  margin: 0;
  overflow: hidden;
  color: rgba(255, 255, 255, 0.9);
  font-size: 12px;
  line-height: 1.8;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}

.news-list-feature__date,
.news-list-latest__date,
.news-list-card__date {
  margin: 0;
  color: #8f8f8b;
  font-size: 11px;
}

.news-list-feature__date {
  color: rgba(255, 255, 255, 0.78);
}

.news-list-section-title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 12px;
  color: var(--news-ink);
  font-size: 16px;
  font-weight: 800;
}

.news-list-section-title::before {
  content: '';
  width: 4px;
  height: 16px;
  background: var(--news-red);
}

.news-list-latest {
  border: 1px solid var(--news-line);
  background: #fff;
  padding: 14px;
}

.news-list-latest__list {
  display: flex;
  flex-direction: column;
  gap: 14px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.news-list-latest__item {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 84px;
  gap: 10px;
  align-items: start;
}

.news-list-latest__thumb {
  width: 84px;
  height: 64px;
}

.news-list-kicker {
  margin: 0 0 4px;
  color: var(--news-red);
  font-size: 11px;
  font-weight: 700;
}

.news-list-latest__title,
.news-list-card__title {
  display: -webkit-box;
  margin: 0;
  overflow: hidden;
  color: var(--news-ink);
  font-size: 13px;
  font-weight: 800;
  line-height: 1.7;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}

.news-list-card__title {
  font-size: 14px;
}

.news-list-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.news-list-card {
  display: flex;
  height: 100%;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--news-line);
  background: #fff;
}

.news-list-card__media {
  position: relative;
}

.news-list-card__photo {
  height: 118px;
}

.news-list-card__badge {
  position: absolute;
  top: 8px;
  inset-inline-start: 8px;
}

.news-list-card__body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 6px;
  padding: 10px;
}

.news-list-card__summary {
  display: -webkit-box;
  margin: 0;
  overflow: hidden;
  color: var(--news-muted);
  font-size: 12px;
  line-height: 1.7;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}

.news-list-card__date {
  margin-top: auto;
}

@media (min-width: 900px) {
  .news-list-head {
    flex-direction: row;
    align-items: flex-end;
    justify-content: space-between;
    gap: 24px;
  }

  .news-list-head__title {
    font-size: 28px;
  }

  .news-list-hero {
    grid-template-columns: minmax(0, 1.7fr) minmax(280px, 0.9fr);
    align-items: stretch;
  }

  .news-list-feature,
  .news-list-feature__copy {
    min-height: 420px;
  }

  .news-list-feature__title {
    font-size: 28px;
  }

  .news-list-feature__summary {
    font-size: 13px;
  }

  .news-list-latest {
    display: flex;
    flex-direction: column;
  }

  .news-list-latest__thumb {
    width: 92px;
    height: 72px;
  }

  .news-list-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 14px;
  }

  .news-list-card__photo {
    height: 148px;
  }
}
</style>
