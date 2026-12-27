<script setup lang="ts">
import { buildClubsItemListJsonLd } from '#shared/clubJsonLd.ts'
import { serializeJsonLd } from '#shared/jsonLd.ts'
import { isBookableClubListing } from '#shared/clubCatalogUi.ts'

const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const config = useRuntimeConfig()
const localePath = useLocalePath()
const { localizedField } = useLocalizedField()
const { formatNumber } = useFormatters()
const { pilotNoCoach } = usePilotFlags()
const { user, fetch: fetchAuth } = useAuth()
const { activeRole, pathForRole } = usePlatformRoles()
const selectedClubId = useCookie<string | null>('owner_club_id', { sameSite: 'lax' })

if (activeRole.value === 'CLUB_ADMIN' && user.value && !user.value.memberships?.length) {
  await fetchAuth()
}

const sportFilter = ref<string>((route.query.sport as string) || '')
const sort = ref((route.query.sort as string) || 'rank')
const heroSlide = ref(0)

const query = computed(() => ({
  sport: sportFilter.value || undefined,
  sort: sort.value,
  city: route.query.city as string | undefined,
}))

const [{ data: clubs, pending, error }, { data: sports }, { data: catalogClubs }] = await Promise.all([
  useFetch('/api/clubs', { query }),
  useFetch('/api/sports'),
  useFetch('/api/clubs', { key: 'clubs-catalog' }),
])

const bookableOnly = computed(() => route.query.bookable === '1')
const bookableClubs = computed(() => (clubs.value || []).filter(isBookableClubListing))
const visibleClubs = computed(() => bookableOnly.value ? bookableClubs.value : (clubs.value || []))
const noBookableClubs = computed(() =>
  !pending.value && !error.value && Array.isArray(clubs.value) && bookableClubs.value.length === 0,
)
const hasOtherBookableClubs = computed(() => (catalogClubs.value || []).some(isBookableClubListing))

watch(() => route.query.sport, (value) => {
  sportFilter.value = typeof value === 'string' ? value : ''
})

async function setBookableOnly(enabled: boolean) {
  await router.replace({
    query: {
      ...route.query,
      bookable: enabled ? '1' : undefined,
    },
  })
}

async function showAllBookableClubs() {
  sportFilter.value = ''
  await router.replace({
    query: {
      ...route.query,
      sport: undefined,
      city: undefined,
      bookable: '1',
    },
  })
}

const listedSports = computed(() => {
  const set = new Set<string>()
  for (const club of catalogClubs.value || []) {
    for (const s of club.sports || []) set.add(s)
  }
  return set
})

const sportChips = computed(() => {
  const chips = [{ value: '', label: t('clubs.sportAll') }]
  if (listedSports.value.has('tennis')) chips.push({ value: 'tennis', label: t('clubs.sportTennis') })
  if (listedSports.value.has('padel')) chips.push({ value: 'padel', label: t('clubs.sportPadel') })
  return chips
})

const listTitle = computed(() => {
  if (sportFilter.value === 'tennis') return t('clubs.tennisCourtsTitle')
  if (sportFilter.value === 'padel') return t('clubs.padelCourtsTitle')
  return t('clubs.title')
})

/* Directory page owns its own H1 (not the home booking slogan). */
const heroSlides = computed(() => {
  const slides = [
    {
      title: t('clubs.directoryHeroTitle'),
      body: t('clubs.directoryHeroBody'),
      image: '/hero/tennis-court.jpg',
    },
    {
      title: t('home.bookCourt'),
      body: t('home.bookCourtHint'),
      image: '/hero/tennis-court.jpg',
    },
  ]
  if (listedSports.value.has('padel')) {
    slides.push({
      title: t('home.padelTitle'),
      body: t('home.clubSectionBody'),
      image: '/hero/padel-court.jpg',
    })
  }
  return slides
})

const activeHero = computed(() => heroSlides.value[heroSlide.value] || heroSlides.value[0])

async function setSport(value: string) {
  sportFilter.value = value
  await router.replace({
    query: {
      ...route.query,
      sport: value || undefined,
      sort: sort.value || undefined,
    },
  })
}

async function setSort(value: string) {
  sort.value = value
  await router.replace({
    query: {
      ...route.query,
      sport: sportFilter.value || undefined,
      sort: value || undefined,
    },
  })
}

const handoffDate = computed(() =>
  typeof route.query.date === 'string' && route.query.date ? route.query.date : '',
)
const handoffTod = computed(() => {
  const tod = typeof route.query.tod === 'string' ? route.query.tod : ''
  return tod === 'afternoon' || tod === 'evening' ? tod : ''
})
const showSearchHandoffHint = computed(() => Boolean(handoffDate.value || handoffTod.value))

function clubHref(slug: string) {
  if (activeRole.value === 'CLUB_ADMIN') {
    const membership = user.value?.memberships?.find((m) => m.club.slug === slug)
    if (membership) {
      selectedClubId.value = membership.club.id
      return localePath(pathForRole('CLUB_ADMIN'))
    }
  }
  const query: Record<string, string> = {}
  if (handoffDate.value) query.date = handoffDate.value
  if (handoffTod.value) query.tod = handoffTod.value
  return localePath({ path: `/clubs/${slug}`, query })
}

function sportCourtLabel(club: { sports?: string[] }) {
  if (club.sports?.includes('tennis')) return t('clubs.sportCourtTennis')
  if (club.sports?.includes('padel')) return t('clubs.sportCourtPadel')
  const sportSlug = club.sports?.[0]
  const sportName = sports.value?.find((item) => item.slug === sportSlug)
  return sportName ? localizedField(sportName, 'nameFa', 'nameEn') : t('clubs.sportCourtGeneric')
}

function clubMeta(club: { city?: string; listProvince?: string | null; sports?: string[]; listOnly?: boolean }) {
  const place = club.listProvince
    ? `${club.listProvince}، ${club.city || ''}`.replace(/،\s*$/, '')
    : (club.city || 'تهران')
  return `${place} | ${sportCourtLabel(club)}`
}

function clubRating(club: { rating?: number | null; reviewCount?: number }) {
  if (!club.reviewCount) return ''
  return formatNumber(Number((club.rating ?? 0).toFixed(1)))
}

/** Canva: «هزینه هر سانس: ۳۰۰ الی ۴۵۰ هزار تومان» */
function toThousand(value: number) {
  return formatNumber(Math.round(value / 1000))
}

function priceLine(club: { priceFrom?: number | null; priceTo?: number | null }) {
  if (club.priceFrom == null && club.priceTo == null) return ''
  if (club.priceFrom != null && club.priceTo != null && club.priceFrom !== club.priceTo) {
    return t('clubs.sessionPriceRange', {
      from: toThousand(club.priceFrom),
      to: toThousand(club.priceTo),
    })
  }
  return t('clubs.sessionPriceFrom', { price: toThousand(club.priceFrom ?? club.priceTo ?? 0) })
}

function clubImage(club: { image?: string | null; sports?: string[] }) {
  if (club.image) return club.image
  if (club.sports?.includes('padel')) return '/hero/padel-court.jpg'
  if (club.sports?.includes('tennis')) return '/hero/tennis-court.jpg'
  return '/hero/fitness-venue.jpg'
}

function clubImageAlt(club: { nameFa?: string; nameEn?: string }) {
  return t('home.clubImageAlt', { name: localizedField(club, 'nameFa', 'nameEn') })
}

const siteBase = computed(() => String(config.public.siteUrl || '').replace(/\/$/, '') || 'https://inboxs.ir')

useSeoMeta({
  title: () => t('clubs.seoTitle'),
  description: () => t('clubs.indexSeoDescription'),
  ogTitle: () => t('clubs.seoTitle'),
  ogDescription: () => t('clubs.indexSeoDescription'),
  ogUrl: () => `${siteBase.value}/clubs`,
  ogImage: () => `${siteBase.value}/hero/tennis-court.jpg`,
  ogType: 'website',
  twitterCard: 'summary_large_image',
  twitterImage: () => `${siteBase.value}/hero/tennis-court.jpg`,
})

useHead(() => {
  const head: { link: Array<{ rel: string; href: string }>; script?: Array<{ type: string; innerHTML: string }> } = {
    link: [{ rel: 'canonical', href: `${siteBase.value}/clubs` }],
  }
  const listUrl = `${siteBase.value}${localePath('/clubs')}`
  const jsonLd = buildClubsItemListJsonLd(
    (clubs.value || []).map((club: { slug: string; nameFa?: string; nameEn?: string }) => ({
      name: localizedField(club, 'nameFa', 'nameEn'),
      url: `${siteBase.value}${clubHref(club.slug)}`,
    })),
    { name: listTitle.value, url: listUrl },
  )
  if (jsonLd) {
    head.script = [{ type: 'application/ld+json', innerHTML: serializeJsonLd(jsonLd) }]
  }
  return head
})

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
</script>

<template>
  <div class="tail-page-stack canva-clubs-page animate-fade-in">
    <CanvaPublicChrome />

    <section class="canva-hero canva-hero-home" @pointerdown="onHeroPointerDown" @pointerup="onHeroPointerUp">
      <CanvaHeroImg
        :key="activeHero?.image"
        :src="activeHero?.image || '/hero/tennis-court.jpg'"
        :alt="activeHero?.title ? t('home.heroImageAlt', { title: activeHero.title }) : t('home.bookCourt')"
        img-class="canva-hero-media canva-hero-media-bw"
        fetchpriority="high"
      />
      <div class="canva-hero-scrim" aria-hidden="true" />
      <div class="canva-hero-content canva-hero-home-content">
        <div class="space-y-2" :key="heroSlide">
          <h1 class="canva-hero-title">{{ activeHero?.title }}</h1>
          <p class="max-w-sm text-sm text-white/90">{{ activeHero?.body }}</p>
        </div>
      </div>
        <div class="canva-hero-controls">
          <button
            type="button"
            class="canva-hero-arrow"
            :aria-label="t('calendar.prevMonth')"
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
              :aria-label="t('common.carouselSlide', { current: index + 1, total: heroSlides.length })"
              :aria-current="index === heroSlide ? 'true' : undefined"
              @click.stop.prevent="heroSlide = index"
            />
          </div>
          <button
            type="button"
            class="canva-hero-arrow"
            :aria-label="t('calendar.nextMonth')"
            @click.stop.prevent="nextHero"
          >
            <AppIcon name="chevron_left" size="md" />
          </button>
        </div>
    </section>

    <!-- Rectangular short chips, right-grouped (justify-start in RTL) -->
    <div class="canva-clubs-chip-row">
      <button
        v-for="chip in sportChips"
        :key="chip.value || 'all'"
        type="button"
        class="canva-clubs-chip"
        :class="sportFilter === chip.value ? 'canva-clubs-chip-active' : 'canva-clubs-chip-idle'"
        @click="setSport(chip.value)"
      >
        {{ chip.label }}
      </button>
    </div>
    <p v-if="showSearchHandoffHint" class="text-start text-xs text-brand-gray-600">
      {{ t('clubs.searchHandoffHint') }}
    </p>

    <NuxtLink
      v-if="!pilotNoCoach"
      :to="localePath('/coaches')"
      class="canva-clubs-coach-link"
    >
      <span class="canva-clubs-coach-ico">
        <AppIcon name="sports" size="sm" />
      </span>
      <span class="min-w-0 flex-1 text-start">
        <b>{{ t('home.findCoach') }}</b>
        <small>{{ t('home.findCoachHint') }}</small>
      </span>
      <AppIcon name="chevron_left" size="sm" />
    </NuxtLink>

    <section class="space-y-3">
      <!-- Title+subtitle RIGHT, «مرتب سازی» LEFT — not in chip row -->
      <div class="canva-clubs-section-head">
        <div class="canva-clubs-section-copy">
          <h2 class="canva-clubs-section-title">{{ listTitle }}</h2>
          <p class="canva-clubs-section-subtitle">{{ t('home.suggestionsBody') }}</p>
        </div>
        <label class="canva-clubs-sort">
          <span>{{ t('clubs.sortLabel') }}</span>
          <AppIcon name="sort" size="sm" />
          <select
            :value="sort"
            class="canva-clubs-sort-select"
            @change="setSort(($event.target as HTMLSelectElement).value)"
          >
            <option value="rank">{{ t('clubs.sort.rank') }}</option>
            <option value="rating">{{ t('clubs.sort.rating') }}</option>
            <option value="price">{{ t('clubs.sort.price') }}</option>
          </select>
        </label>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-2">
        <label for="clubs-bookable-filter" class="inline-flex min-h-11 cursor-pointer items-center gap-2 text-start text-sm font-semibold text-[#2c2c2a]">
          <input
            type="checkbox"
            class="h-4 w-4 shrink-0 accent-[#C41E1E]"
            :checked="bookableOnly"
            id="clubs-bookable-filter"
            data-testid="clubs-bookable-filter"
            @change="setBookableOnly(($event.target as HTMLInputElement).checked)"
          >
          {{ t('clubs.bookableOnly') }}
        </label>
        <p v-if="!pending && !error && clubs?.length" class="text-start text-xs text-brand-gray-600 tabular-nums" aria-live="polite">
          {{ t('clubs.bookableCount', { bookable: formatNumber(bookableClubs.length), total: formatNumber(clubs.length) }) }}
        </p>
      </div>

      <div
        v-if="noBookableClubs"
        role="status"
        class="border border-[#b68a3b] bg-[#f3e9d3] p-4 text-start text-sm leading-7 text-[#2c2c2a]"
        data-testid="clubs-no-bookable"
      >
        <p class="font-bold">{{ t('clubs.noBookableTitle') }}</p>
        <p v-if="clubs?.length && !bookableOnly">{{ t('clubs.noBookableBody') }}</p>
        <button
          v-if="hasOtherBookableClubs"
          type="button"
          class="mt-2 min-h-11 border border-[#2c2c2a] bg-white px-4 py-2 text-sm font-semibold text-[#2c2c2a]"
          @click="showAllBookableClubs"
        >
          {{ t('clubs.showAllBookable') }}
        </button>
      </div>

      <AppAsyncState v-if="!(noBookableClubs && !visibleClubs.length)" :pending="pending" :error="error" :empty="!visibleClubs.length" skeleton-variant="table">
        <div class="canva-court-card-grid">
          <NuxtLink
            v-for="club in visibleClubs"
            :key="club.id"
            :to="clubHref(club.slug)"
            class="canva-court-card"
          >
            <CanvaHeroImg :src="clubImage(club)" :alt="clubImageAlt(club)" loading="lazy" />
            <div class="canva-court-card-body">
              <!-- RTL: text first → right; CTA second → left -->
              <div class="canva-court-card-copy">
                <p class="canva-court-card-title">{{ localizedField(club, 'nameFa', 'nameEn') }}</p>
                <p class="canva-court-card-meta">
                  {{ clubMeta(club) }}
                  <template v-if="clubRating(club)">
                    <span class="text-white/50">|</span>
                    <span class="canva-court-card-rating !mt-0 inline-flex">
                      {{ clubRating(club) }}
                      <span class="canva-court-card-star" aria-hidden="true">★</span>
                    </span>
                  </template>
                </p>
                <p
                  v-if="localizedField(club, 'descriptionFa', 'descriptionEn')"
                  class="canva-court-card-desc"
                >
                  {{ localizedField(club, 'descriptionFa', 'descriptionEn') }}
                </p>
                <p v-if="club.listOnly" class="canva-court-card-price">{{ t('clubs.listOnlyBadge') }}</p>
                <p v-else-if="priceLine(club)" class="canva-court-card-price">{{ priceLine(club) }}</p>
              </div>
              <span class="canva-court-card-cta">{{ club.listOnly ? t('clubs.listOnlyCta') : t('home.bookNow') }}</span>
            </div>
          </NuxtLink>
        </div>
      </AppAsyncState>
    </section>

    <LegalFaq class="max-w-none px-0" faq-key="legal.sitewideFaq" page-url-path="/clubs" with-hub-discovery />
  </div>
</template>
