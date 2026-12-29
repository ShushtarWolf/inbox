<script setup lang="ts">
import '~/assets/css/home-m3.css'
import { serializeBrandJsonLd } from '#shared/brandJsonLd.ts'
import { pickBookableHomeRailClubs } from '#shared/clubCatalogUi.ts'
import { buildHomeClubDetailQuery } from '#shared/homeClubDetailQuery.ts'
import { normalizeTod, type TimeOfDayPref } from '#shared/timeOfDay.ts'

const { t } = useI18n()
const config = useRuntimeConfig()
const localePath = useLocalePath()
const { localizedField } = useLocalizedField()
const { pilotNoCoach, competitionsEnabled } = usePilotFlags()
const { today } = useLocalDate()

const sport = ref<string>('')
const city = ref<string>('')
const date = ref<string>(today())
const tod = ref<TimeOfDayPref>('')
const heroSlide = ref(0)
const showDatePicker = ref(false)

/** Lazy: do not block first paint / LCP hero on catalog APIs. */
const { data: sports, pending: sportsPending } = await useFetch('/api/sports', { lazy: true })

/** Catalog rails from live /api/clubs only — no seed placeholders. */
const { data: clubs, pending: clubsPending } = await useFetch('/api/clubs', { lazy: true })

/** Home news block. Full list lives on /news. */
const { data: homeNews } = await useFetch('/api/news', { query: { limit: 12 } })
const homeHeadlines = computed(() =>
  (homeNews.value?.items || [])
    .filter((item) => !/آیین[\s\u200c]*نامه|آئین[\s\u200c]*نامه/.test(item.titleFa))
    .slice(0, 5),
)
const featuredNews = computed(() => homeHeadlines.value[0] || null)
const sideNews = computed(() => homeHeadlines.value.slice(1, 5))

const railsPending = computed(() => sportsPending.value || clubsPending.value)
const { formatDayNumber, formatMonth, formatWeekday, formatNumber, formatDate, formatCurrency } = useFormatters()

const cityOptions = computed(() => {
  const set = new Set<string>()
  for (const club of clubs.value || []) {
    if (club.city) set.add(club.city)
  }
  return [...set].sort((a, b) => a.localeCompare(b, 'fa'))
})

const dateFieldLabel = computed(() => {
  if (!date.value) return t('home.heroSearchDateHint')
  return `${formatWeekday(date.value)} ${formatDayNumber(date.value)} ${formatMonth(date.value)}`
})

/** Quick-reserve rails: bookable clubs only (no imported list-only directory rows). */
const homeAvailability = ref<{ date: string; sport: string; counts: Record<string, number> } | null>(null)
let availabilityRequest = 0
async function loadHomeAvailability() {
  const request = ++availabilityRequest
  const selectedDate = date.value || today()
  const selectedSport = sport.value
  try {
    const result = await $fetch<{ date: string; counts: Record<string, number> }>('/api/clubs/availability', {
      query: { date: selectedDate, sport: selectedSport || undefined, tod: normalizeTod(tod.value) || undefined },
    })
    if (request === availabilityRequest) homeAvailability.value = { ...result, sport: selectedSport }
  } catch {
    if (request === availabilityRequest) homeAvailability.value = null
  }
}
onMounted(() => {
  void loadHomeAvailability()
  watch([date, sport, tod], () => {
    homeAvailability.value = null
    void loadHomeAvailability()
  })
})

function homeAvailabilityLabel(id: string) {
  const data = homeAvailability.value
  if (!data || data.date !== (date.value || today()) || data.sport !== sport.value) return ''
  const count = data.counts[id]
  if (count == null) return ''
  return count > 0 ? `${formatNumber(count)} سانس آزاد` : 'سانس آزادی نیست'
}

const suggestedClubs = computed(() => {
  const matching = (clubs.value || []).filter(club => !city.value || club.city === city.value)
  const picked = pickBookableHomeRailClubs(matching, {
    sportSlug: sport.value || undefined,
    limit: Math.max(2, matching.length),
  })
  const data = homeAvailability.value
  if (data) {
    picked.sort((a, b) => Number((data.counts[b.id] || 0) > 0) - Number((data.counts[a.id] || 0) > 0))
  }
  return picked.slice(0, 2)
})
const listedSports = computed(() => {
  const set = new Set<string>()
  for (const club of clubs.value || []) {
    for (const s of club.sports || []) set.add(s)
  }
  return set
})
const sportsForSearch = computed(() =>
  (sports.value || []).filter((item) => listedSports.value.has(item.slug)),
)

const heroSlides = computed(() => {
  const slides = [
    {
      title: 'Inboxs',
      subtitle: t('home.heroSlideSubtitle'),
      body: t('home.heroBody'),
      image: '/hero/tennis-court.jpg',
    },
    {
      title: t('home.bookCourt'),
      subtitle: '',
      body: t('home.bookCourtHint'),
      image: '/hero/tennis-court.jpg',
    },
  ]
  if (listedSports.value.has('padel')) {
    slides.push({
      title: t('home.padelTitle'),
      subtitle: '',
      body: t('home.clubSectionBody'),
      image: '/hero/padel-court.jpg',
    })
  }
  return slides
})

const activeHero = computed(() => heroSlides.value[heroSlide.value] || heroSlides.value[0])

function bookingLink(path: '/clubs', querySport?: string) {
  const sportQuery = querySport || sport.value || undefined
  const cityQuery = city.value || undefined
  const dateQuery = date.value || undefined
  const todQuery = normalizeTod(tod.value) || undefined
  const query: Record<string, string> = {}
  if (sportQuery) query.sport = sportQuery
  if (cityQuery) query.city = cityQuery
  if (dateQuery) query.date = dateQuery
  if (todQuery) query.tod = todQuery
  return localePath({ path, query })
}

function clubHref(slug: string) {
  const query = buildHomeClubDetailQuery({
    sport: sport.value,
    city: city.value,
    date: date.value,
    tod: tod.value,
  })
  return localePath({ path: `/clubs/${slug}`, query })
}

function openHomeDatePicker() {
  // Defer sheet open so the tap paints first (helps INP on mid-tier phones).
  requestAnimationFrame(() => {
    showDatePicker.value = true
  })
}

function onHomeDatePicked() {
  showDatePicker.value = false
}

function clubMeta(club: { city?: string; rating?: number | null; reviewCount?: number; sports?: string[] }) {
  const labels = (club.sports || []).map(slug => sports.value?.find(item => item.slug === slug))
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .map(item => localizedField(item, 'nameFa', 'nameEn'))
  const label = labels.length ? labels.join('، ') : t('home.sportsLabel')
  const rating = club.reviewCount && club.rating != null
    ? ` | ${formatNumber(Number(club.rating.toFixed(1)))} ★`
    : ''
  return `${club.city || 'تهران'} | ${label}${rating}`
}

function clubImage(club: { image?: string | null; sports?: string[] }) {
  if (club.image) return club.image
  if (club.sports?.includes('padel')) return '/hero/padel-court.jpg'
  if (club.sports?.includes('tennis')) return '/hero/tennis-court.jpg'
  return '/hero/fitness-venue.jpg'
}

function newsSportLabel(value?: string) {
  if (value === 'padel') return t('news.sportPadel')
  if (value === 'tennis') return t('news.sportTennis')
  if (value === 'table-tennis') return 'تنیس روی میز'
  if (value === 'pickleball') return 'پیکل‌بال'
  return t('news.sportBoth')
}

function nextHero() {
  heroSlide.value = (heroSlide.value + 1) % heroSlides.value.length
}

function prevHero() {
  heroSlide.value = (heroSlide.value - 1 + heroSlides.value.length) % heroSlides.value.length
}

const { onPointerDown: onHeroPointerDown, onPointerUp: onHeroPointerUp } = useSwipePager(
  heroSlide,
  () => heroSlides.value.length,
)

const siteBase = computed(() => String(config.public.siteUrl || '').replace(/\/$/, '') || 'https://inboxs.ir')

useSeoMeta({
  title: () => t('home.title'),
  description: () => t('home.seoDescription'),
  ogTitle: () => t('home.title'),
  ogDescription: () => t('home.seoDescription'),
  ogSiteName: () => t('home.ogSiteName'),
  ogUrl: () => `${siteBase.value}/`,
  ogImage: () => `${siteBase.value}/hero/tennis-court.jpg`,
  ogType: 'website',
  twitterCard: 'summary_large_image',
  twitterImage: () => `${siteBase.value}/hero/tennis-court.jpg`,
})

useHead(() => {
  const base = siteBase.value
  return {
    link: [
      {
        rel: 'preload',
        as: 'image',
        href: '/hero/tennis-court.webp',
        type: 'image/webp',
        imageSrcSet: '/hero/tennis-court.webp 750w, /hero/tennis-court-1125.webp 1125w',
        imageSizes: '(max-width: 430px) 100vw, 1132px',
      },
      ...(base ? [{ rel: 'canonical', href: `${base}/` }] : []),
    ],
    script: [{
      type: 'application/ld+json',
      innerHTML: serializeBrandJsonLd({
        siteUrl: base,
        description: t('home.brandJsonLdDescription'),
        appOfferDescription: t('home.seoTldr'),
      }),
    }],
  }
})

function clubImageAlt(club: { nameFa?: string; nameEn?: string }) {
  return t('home.clubImageAlt', { name: localizedField(club, 'nameFa', 'nameEn') })
}
</script>

<template>
  <div class="tail-page-stack home-m3 animate-fade-in">
    <CanvaPublicChrome />

    <section class="home-m3-book">
      <div
        class="canva-hero canva-hero-home home-m3-hero"
        @pointerdown="onHeroPointerDown"
        @pointerup="onHeroPointerUp"
      >
        <CanvaHeroImg
          :key="activeHero?.image"
          :src="activeHero?.image || '/hero/tennis-court.jpg'"
          :alt="activeHero?.title ? t('home.heroImageAlt', { title: activeHero.title }) : t('home.bookCourt')"
          img-class="canva-hero-media canva-hero-media-bw"
          fetchpriority="high"
        />
        <div class="canva-hero-scrim" aria-hidden="true" />
        <div class="home-m3-in">
          <div :key="heroSlide">
            <h1 class="canva-hero-title">
              {{ activeHero?.title }}
              <span v-if="activeHero?.subtitle" class="canva-hero-subtitle">{{ activeHero.subtitle }}</span>
            </h1>
            <p class="home-m3-hero-body">{{ activeHero?.body }}</p>
          </div>

          <div class="canva-search-row">
            <NuxtLink :to="bookingLink('/clubs')" class="canva-search-cta">
              <AppIcon name="search" size="sm" />
              {{ t('common.search') }}
            </NuxtLink>
            <div class="canva-search-fields">
              <div class="canva-search-field">
                <label class="sr-only" for="home-date-btn">{{ t('home.heroSearchDate') }}</label>
                <button
                  id="home-date-btn"
                  type="button"
                  class="canva-search-placeholder canva-search-date-btn"
                  :class="{ 'canva-search-placeholder-filled': date }"
                  @click="openHomeDatePicker"
                >
                  <span class="min-w-0 truncate">{{ dateFieldLabel }}</span>
                  <AppIcon name="calendar_month" size="sm" />
                </button>
              </div>
              <div class="canva-search-field">
                <label class="sr-only" for="home-city-select">{{ t('home.heroSearchWhere') }}</label>
                <select
                  id="home-city-select"
                  v-model="city"
                  class="canva-search-placeholder"
                  :class="{ 'canva-search-placeholder-filled': city }"
                >
                  <option value="">{{ t('home.heroSearchWhereHint') }}</option>
                  <option v-for="c in cityOptions" :key="c" :value="c">{{ c }}</option>
                </select>
              </div>
              <div class="canva-search-field">
                <label class="sr-only" for="home-sport-select">{{ t('home.sportsTitle') }}</label>
                <select
                  id="home-sport-select"
                  v-model="sport"
                  class="canva-search-placeholder"
                  :class="{ 'canva-search-placeholder-filled': sport }"
                >
                  <option value="">{{ t('home.sportsTitle') }}</option>
                  <option v-for="s in sportsForSearch" :key="s.slug" :value="s.slug">
                    {{ localizedField(s, 'nameFa', 'nameEn') }}
                  </option>
                </select>
              </div>
            </div>
          </div>
        </div>
        <div class="canva-hero-controls">
          <button
            type="button"
            class="canva-hero-arrow"
            :aria-label="t('common.carouselPrev')"
            @click.stop.prevent="prevHero"
          >
            <AppIcon name="chevron_right" size="md" />
          </button>
          <div class="canva-hero-dots">
            <button
              v-for="(_, index) in heroSlides"
              :key="index"
              type="button"
              class="canva-hero-dot"
              :class="index === heroSlide ? 'canva-hero-dot-active' : 'canva-hero-dot-idle'"
              :aria-label="t('common.carouselSlide', { current: formatNumber(index + 1), total: formatNumber(heroSlides.length) })"
              :aria-current="index === heroSlide ? 'true' : undefined"
              @click.stop.prevent="heroSlide = index"
            />
          </div>
          <button
            type="button"
            class="canva-hero-arrow"
            :aria-label="t('common.carouselNext')"
            @click.stop.prevent="nextHero"
          >
            <AppIcon name="chevron_left" size="md" />
          </button>
        </div>
      </div>

      <div class="home-m3-tiles">
        <NuxtLink :to="localePath('/clubs')" class="home-m3-tile">
          <span class="home-m3-tile-icon"><AppIcon name="stadium" size="md" /></span>
          <span>{{ t('home.tileClubs') }}<small>{{ t('home.tileClubsHint') }}</small></span>
        </NuxtLink>
        <NuxtLink v-if="!pilotNoCoach" :to="localePath('/coaches')" class="home-m3-tile">
          <span class="home-m3-tile-icon"><AppIcon name="sports" size="md" /></span>
          <span>{{ t('home.tileCoaches') }}<small>{{ t('home.tileCoachesHint') }}</small></span>
        </NuxtLink>
        <NuxtLink v-if="competitionsEnabled" :to="localePath('/competitions')" class="home-m3-tile">
          <span class="home-m3-tile-icon"><AppIcon name="emoji_events" size="md" /></span>
          <span>{{ t('home.tileCompetitions') }}<small>{{ t('home.tileCompetitionsHint') }}</small></span>
        </NuxtLink>
        <NuxtLink :to="localePath('/skill-assessment')" class="home-m3-tile">
          <span class="home-m3-tile-icon"><AppIcon name="speed" size="md" /></span>
          <span>{{ t('home.tileSkill') }}<small>{{ t('home.tileSkillHint') }}</small></span>
        </NuxtLink>
      </div>
    </section>

    <AppModal
      :open="showDatePicker"
      sheet
      patterned
      :title="t('home.heroSearchDateHint')"
      max-width-class="canva-phone-shell max-w-sm"
      @close="showDatePicker = false"
    >
      <div class="px-4 pb-5 pt-2">
        <AppJalaliCalendar v-model="date" selected-tone="charcoal" @select="onHomeDatePicked" />
      </div>
    </AppModal>

    <AppAsyncState :pending="railsPending" skeleton-variant="stat-grid">
      <section v-if="suggestedClubs.length || city || sport">
        <div class="home-m3-sh">
          <div>
            <h2>{{ t('home.suggestionsTitle') }}</h2>
            <p class="home-m3-sub tabular-nums">{{ t('home.suggestionsBody') }} · {{ dateFieldLabel }}</p>
          </div>
          <NuxtLink :to="bookingLink('/clubs')" class="home-m3-more">
            {{ t('home.seeAll') }}
            <AppIcon name="chevron_left" size="sm" />
          </NuxtLink>
        </div>
        <CanvaEmptyState
          v-if="!suggestedClubs.length"
          title="باشگاهی با رزرو آنلاین برای این انتخاب پیدا نشد"
          body="شهر یا ورزش دیگری را انتخاب کنید یا فهرست باشگاه‌ها را ببینید."
          icon="sports"
        >
          <div class="flex flex-wrap justify-center gap-2">
            <button type="button" class="canva-gate-btn-secondary" @click="city = ''; sport = ''">حذف فیلترها</button>
            <NuxtLink :to="bookingLink('/clubs')" class="canva-gate-btn-primary">مشاهده باشگاه‌ها</NuxtLink>
          </div>
        </CanvaEmptyState>
        <div v-else class="home-m3-clubs">
          <NuxtLink
            v-for="club in suggestedClubs"
            :key="club.id"
            :to="clubHref(club.slug)"
            class="home-m3-club"
          >
            <CanvaHeroImg :src="clubImage(club)" :alt="clubImageAlt(club)" loading="lazy" />
            <div class="home-m3-club-body">
              <p class="home-m3-club-title">{{ localizedField(club, 'nameFa', 'nameEn') }}</p>
              <p class="home-m3-club-meta">{{ clubMeta(club) }}</p>
              <p v-if="club.priceFrom != null" class="home-m3-club-meta font-bold tabular-nums">
                هر سانس از {{ formatCurrency(club.priceFrom) }}
              </p>
              <p v-if="homeAvailabilityLabel(club.id)" class="home-m3-club-meta tabular-nums">
                {{ homeAvailabilityLabel(club.id) }}
              </p>
              <span class="home-m3-club-cta">{{ t('home.bookNow') }}</span>
            </div>
          </NuxtLink>
        </div>
      </section>

      <HomeClubMap
        :clubs="clubs || []"
        :city="city"
        :sport="sport"
      />

      <CoachDiscoveryRail v-if="!pilotNoCoach" />
    </AppAsyncState>

    <section class="home-m3-skill">
      <div>
        <h2>{{ t('home.skillAssessmentTitle') }}</h2>
        <p>{{ t('home.skillAssessmentBody') }}</p>
      </div>
      <NuxtLink :to="localePath('/skill-assessment')" class="home-m3-skill-cta">
        {{ t('home.skillAssessmentCta') }}
        <AppIcon name="chevron_left" size="sm" />
      </NuxtLink>
    </section>

    <section v-if="featuredNews">
      <div class="home-m3-sh">
        <div>
          <h2>{{ t('home.newsTitle') }}</h2>
          <p class="home-m3-sub">{{ t('home.newsBody') }}</p>
        </div>
        <NuxtLink :to="localePath('/news')" class="home-m3-more">
          {{ t('home.seeAll') }}
          <AppIcon name="chevron_left" size="sm" />
        </NuxtLink>
      </div>
      <div class="home-m3-news">
        <NuxtLink :to="localePath(`/news/${featuredNews.slug}`)" class="home-m3-news-feature">
          <NewsListPhoto
            :src="featuredNews.imageUrl"
            :sport="featuredNews.sport"
            :source-name="featuredNews.sourceName"
            :alt="featuredNews.titleFa"
            eager
          />
          <div class="home-m3-news-feature-body">
            <div class="home-m3-news-chips">
              <span class="home-m3-news-chip is-red">{{ t('home.newsFeatured') }}</span>
              <span class="home-m3-news-chip is-ghost">{{ newsSportLabel(featuredNews.sport) }}</span>
            </div>
            <h3>{{ featuredNews.titleFa }}</h3>
            <p>{{ featuredNews.summaryFa }}</p>
            <p>{{ featuredNews.sourceName }} · {{ formatDate(featuredNews.publishedAt) }}</p>
          </div>
        </NuxtLink>
        <NuxtLink
          v-for="item in sideNews"
          :key="item.slug"
          :to="localePath(`/news/${item.slug}`)"
          class="home-m3-news-card"
        >
          <div class="home-m3-news-card-media">
            <NewsListPhoto
              :src="item.imageUrl"
              :sport="item.sport"
              :source-name="item.sourceName"
              :alt="item.titleFa"
            />
            <span class="home-m3-news-tag" :class="{ 'is-padel': item.sport === 'padel' }">
              {{ newsSportLabel(item.sport) }}
            </span>
          </div>
          <div class="home-m3-news-card-body">
            <p class="home-m3-news-kicker">{{ item.sourceName }}</p>
            <h3>{{ item.titleFa }}</h3>
            <p class="home-m3-news-date">{{ formatDate(item.publishedAt) }}</p>
          </div>
        </NuxtLink>
      </div>
    </section>

    <LegalFaq class="max-w-none px-0" faq-key="legal.sitewideFaq" page-url-path="/" with-hub-discovery />
  </div>
</template>
